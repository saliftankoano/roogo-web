import { NextRequest, NextResponse } from "next/server";
import { processPropertyStorageCleanupQueue } from "@/lib/property-storage";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { normalizeKuulaVirtualTourUrl } from "@/lib/virtual-tour";
import { requireListingFieldsByType } from "@/lib/validations";
import {
  checkPublicSalePriceChange,
  deleteSalePriceApproval,
  recordSalePriceApproval,
} from "@/lib/sale-mandate";
import { captureServerEvent } from "@/lib/posthog-server";
import {
  getAuthenticatedUser,
  isOwnerAgentStaffOrFounder,
  isStaffOrFounder,
  userCan,
} from "@/lib/api-auth";
import {
  buildStalePropertyTranslationUpdate,
  getPropertyTranslationSourceHash,
} from "@/lib/property-translations";

interface PropertyPatchUpdates {
  description?: string;
  price?: string | number;
  /** Sale price below +10%: confirmations ticked in the price-change UI. */
  priceConfirmations?: { discussed_with_salif?: boolean; owner_agreed?: boolean };
  address?: string;
  city?: string;
  quartier?: string;
  bedrooms?: number;
  bathrooms?: number;
  area?: string | number;
  parking?: number;
  propertyType?: string;
  period?: string;
  amenities?: string[];
  virtualTourUrl?: string | null;
}

interface AmenityRow {
  id: string;
  name: string;
}

interface PropertyUpdateRow {
  id: string;
  virtual_tour_url: string | null;
}

interface PropertySourceTextRow {
  description: string | null;
  dos_and_donts: string[] | null;
  translation_source_locale: string | null;
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: propertyId } = await params;

    if (!isOwnerAgentStaffOrFounder(user)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Only a founder or director deletes any listing. A staff member with
    // another level, like an owner, can delete only a listing they own.
    const canDeleteAny = isStaffOrFounder(user) && userCan(user, "listings.delete");

    // For everyone else, verify they own this property before doing anything
    if (!canDeleteAny) {
      const { data: prop } = await supabaseAdmin
        .from("properties")
        .select("id")
        .eq("id", propertyId)
        .eq("agent_id", user.id)
        .maybeSingle();

      if (!prop) {
        return NextResponse.json(
          { error: "Not found or not authorized" },
          { status: 404 },
        );
      }
    }

    // --- Delete DB row (cascades to all related tables via migration 010) ---
    const { data: deletedRows, error } = await supabaseAdmin
      .from("properties")
      .delete()
      .eq("id", propertyId)
      .select("id");

    if (error) {
      console.error("Error deleting property:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!deletedRows || deletedRows.length === 0) {
      return NextResponse.json(
        { error: "Not found or not authorized" },
        { status: 404 },
      );
    }

    // Only delete files after a committed DB delete. The durable queue retries failures.
    const queuedCleanup = await processPropertyStorageCleanupQueue({
      propertyId,
      limit: 10,
    }).catch((error) => {
      console.error("Property deleted; storage cleanup remains queued:", error);
      return { deletedPathCount: 0, failedCount: 1 };
    });

    if (queuedCleanup.failedCount > 0) {
      console.warn("Queued property storage cleanup still pending:", {
        propertyId,
        failedCount: queuedCleanup.failedCount,
      });
    }

    return NextResponse.json({
      success: true,
      storageCleanup: {
        deletedPathCount: queuedCleanup.deletedPathCount,
        pendingFailures: queuedCleanup.failedCount,
      },
    });
  } catch (error) {
    console.error("API error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: propertyId } = await params;
    const updates = (await request.json()) as PropertyPatchUpdates;

    // Verify user has required privileges
    if (!isStaffOrFounder(user) || !userCan(user, "listings.write")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    let existingSourceText: PropertySourceTextRow | null = null;
    if (updates.description !== undefined) {
      const { data, error } = await supabaseAdmin
        .from("properties")
        .select("description, dos_and_donts, translation_source_locale")
        .eq("id", propertyId)
        .maybeSingle();

      if (error) {
        console.error("Error fetching property before edit:", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      if (!data) {
        return NextResponse.json({ error: "Property not found" }, { status: 404 });
      }

      existingSourceText = data as PropertySourceTextRow;
    }

    // Map frontend fields to database columns if necessary
    const dbUpdates: Record<string, unknown> = {};
    if (updates.description !== undefined)
      dbUpdates.description = updates.description;
    // An approval of a sale price below +10% (migration 097). Written just before
    // the price is saved (after every other validation) and removed again if
    // the save fails, so no approval exists without its price change.
    let pendingApproval: Omit<
      Parameters<typeof recordSalePriceApproval>[0],
      "propertyId" | "approverId"
    > | null = null;
    let priceApprovalId: string | null = null;
    if (updates.price !== undefined) {
      const newPrice = Number(updates.price);
      // Sale listings only (rentals keep their price as set). Rule of
      // 2026-10-17: the team decides from +10% above the owner's price; below
      // +10% founder or Directeur with the required confirmations.
      const check = await checkPublicSalePriceChange({
        propertyId,
        newPrice,
        user,
        confirmations: {
          discussed_with_salif: updates.priceConfirmations?.discussed_with_salif === true,
          owner_agreed: updates.priceConfirmations?.owner_agreed === true,
        },
      });
      if (!check.ok) {
        return NextResponse.json(
          { error: check.error, code: check.code, required: check.required },
          { status: check.status },
        );
      }
      if (check.approval && check.context) {
        pendingApproval = {
          newPrice,
          approval: check.approval,
          context: check.context,
        };
      }
      dbUpdates.price = newPrice;
    }
    if (updates.address !== undefined) dbUpdates.address = updates.address;
    if (updates.city !== undefined) dbUpdates.city = updates.city;
    if (updates.quartier !== undefined) dbUpdates.quartier = updates.quartier;
    if (updates.bedrooms !== undefined) dbUpdates.bedrooms = updates.bedrooms;
    if (updates.bathrooms !== undefined)
      dbUpdates.bathrooms = updates.bathrooms;
    if (updates.area !== undefined) dbUpdates.area = Number(updates.area);
    if (updates.parking !== undefined)
      dbUpdates.parking_spaces = updates.parking;
    if (updates.propertyType !== undefined)
      dbUpdates.property_type = updates.propertyType;
    if (updates.period !== undefined)
      dbUpdates.period = updates.period === "Mois" ? "month" : updates.period;
    if (updates.virtualTourUrl !== undefined) {
      try {
        dbUpdates.virtual_tour_url = normalizeKuulaVirtualTourUrl(
          updates.virtualTourUrl,
        );
      } catch (error) {
        return NextResponse.json(
          {
            error:
              error instanceof Error
                ? error.message
                : "Lien de visite virtuelle invalide",
          },
          { status: 400 },
        );
      }
    }

    // Guard edits against states the create route would reject: run the
    // per-type field rule on the merged post-edit state whenever rooms, area,
    // or the type change, and never write a rental period onto a sale.
    const touchesTypeRuleFields =
      updates.bedrooms !== undefined ||
      updates.bathrooms !== undefined ||
      updates.area !== undefined ||
      updates.propertyType !== undefined;
    if (touchesTypeRuleFields || updates.period !== undefined) {
      const { data: current, error: currentError } = await supabaseAdmin
        .from("properties")
        .select("listing_type, property_type, bedrooms, bathrooms, area")
        .eq("id", propertyId)
        .maybeSingle();

      if (currentError || !current) {
        return NextResponse.json(
          { error: currentError?.message ?? "Property not found" },
          { status: currentError ? 500 : 404 },
        );
      }

      if (current.listing_type === "vendre") {
        // A sale has no rental period; older clients send one unconditionally.
        delete dbUpdates.period;
      }

      if (touchesTypeRuleFields) {
        const merged = {
          type: (updates.propertyType ?? current.property_type) as string,
          chambres: Number(updates.bedrooms ?? current.bedrooms ?? 0),
          sdb: Number(updates.bathrooms ?? current.bathrooms ?? 0),
          superficie:
            updates.area !== undefined
              ? Number(updates.area)
              : (current.area as number | null),
        };
        const typeIssue = requireListingFieldsByType(merged);
        if (typeIssue) {
          return NextResponse.json(
            { error: "Données invalides: " + typeIssue.message },
            { status: 400 },
          );
        }
      }
    }

    if (existingSourceText && updates.description !== undefined) {
      const previousSourceHash = getPropertyTranslationSourceHash({
        sourceLocale: existingSourceText.translation_source_locale,
        description: existingSourceText.description,
        dosAndDonts: Array.isArray(existingSourceText.dos_and_donts)
          ? existingSourceText.dos_and_donts
          : [],
      });
      const nextSourceHash = getPropertyTranslationSourceHash({
        sourceLocale: existingSourceText.translation_source_locale,
        description: updates.description,
        dosAndDonts: Array.isArray(existingSourceText.dos_and_donts)
          ? existingSourceText.dos_and_donts
          : [],
      });

      if (previousSourceHash !== nextSourceHash) {
        Object.assign(dbUpdates, buildStalePropertyTranslationUpdate());
      }
    }

    if (pendingApproval) {
      try {
        priceApprovalId = await recordSalePriceApproval({
          propertyId,
          approverId: user.id,
          ...pendingApproval,
        });
      } catch (error) {
        console.error("Sale price approval not recorded, change refused:", error);
        return NextResponse.json(
          {
            error:
              "Impossible d'enregistrer l'accord pour ce prix. Le prix n'a pas été modifié.",
          },
          { status: 500 },
        );
      }
      // The owner's private price stays in sale_price_approvals only.
      await captureServerEvent(user.id, "sale_price_founder_approved_below_team_floor", {
        property_id: propertyId,
        approver_level: pendingApproval.approval.approverLevel,
        below_owner_price: pendingApproval.approval.belowOwnerPrice,
        discussed_with_salif: pendingApproval.approval.discussedWithSalif,
        owner_agreed: pendingApproval.approval.ownerAgreed,
      }).catch((error) =>
        console.error("Could not send the price approval event:", error),
      );
    }

    let updatedProperty: PropertyUpdateRow | null = null;
    if (Object.keys(dbUpdates).length > 0) {
      const { data, error } = await supabaseAdmin
        .from("properties")
        .update(dbUpdates)
        .eq("id", propertyId)
        .select("id, virtual_tour_url")
        .maybeSingle();

      if (error || !data) {
        if (priceApprovalId) await deleteSalePriceApproval(priceApprovalId);
      }
      if (error) {
        console.error("Error updating property:", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      updatedProperty = data;
    } else {
      const { data, error } = await supabaseAdmin
        .from("properties")
        .select("id, virtual_tour_url")
        .eq("id", propertyId)
        .maybeSingle();

      if (error) {
        console.error("Error fetching property before update:", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      updatedProperty = data;
    }

    if (!updatedProperty) {
      return NextResponse.json({ error: "Property not found" }, { status: 404 });
    }

    // Handle amenities separately if provided
    if (updates.amenities !== undefined && Array.isArray(updates.amenities)) {
      // 1. Delete existing amenities
      await supabaseAdmin
        .from("property_amenities")
        .delete()
        .eq("property_id", propertyId);

      // 2. Add new amenities
      if (updates.amenities.length > 0) {
        const { data: amenitiesData } = await supabaseAdmin
          .from("amenities")
          .select("id, name")
          .in("name", updates.amenities);

        if (amenitiesData && amenitiesData.length > 0) {
          const propertyAmenities = amenitiesData.map(
            (amenity: AmenityRow) => ({
              property_id: propertyId,
              amenity_id: amenity.id,
            }),
          );

          await supabaseAdmin
            .from("property_amenities")
            .insert(propertyAmenities);
        }
      }
    }

    return NextResponse.json({
      success: true,
      property: {
        id: updatedProperty.id,
        virtualTourUrl: updatedProperty.virtual_tour_url || undefined,
      },
    });
  } catch (error) {
    console.error("API error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
