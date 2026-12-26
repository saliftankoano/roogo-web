import { userRowCan } from "@/lib/staff-access-server";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { auth } from "@clerk/nextjs/server";

// Use service role to bypass RLS for admin operations
const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

/** Staff who write listings, or an owner (limited to their own properties). */
async function slotEditor(clerkId: string) {
  const { data: user } = await supabaseAdmin
    .from("users")
    .select("*")
    .eq("clerk_id", clerkId)
    .maybeSingle();
  if (!user) return null;
  if (userRowCan(user, "listings.write")) return { id: user.id, staff: true };
  return ["owner", "agent"].includes(user.user_type)
    ? { id: user.id, staff: false }
    : null;
}

async function mayEditProperty(
  editor: { id: string; staff: boolean },
  propertyId: string,
) {
  if (editor.staff) return true;
  const { data: property } = await supabaseAdmin
    .from("properties")
    .select("agent_id")
    .eq("id", propertyId)
    .maybeSingle();
  return !!property && property.agent_id === editor.id;
}

export async function POST(request: NextRequest) {
  try {

    const { userId } = await auth();
    
    
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await slotEditor(userId);
    if (!user) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json();
    const { property_id, date, start_time, end_time, capacity, directions, latitude, longitude } = body;

    if (!property_id || !date || !start_time || !end_time || !capacity || !directions || latitude == null || longitude == null) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    if (!(await mayEditProperty(user, property_id))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data, error } = await supabaseAdmin
      .from("open_house_slots")
      .insert({
        property_id,
        date,
        start_time,
        end_time,
        capacity,
        directions,
        latitude,
        longitude,
      })
      .select()
      .single();

    if (error) {
      console.error("Error creating slot:", error);
      return NextResponse.json({ error: "Failed to save the slot" }, { status: 500 });
    }

    return NextResponse.json(data);
  } catch (error) {
    
    console.error("API error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await slotEditor(userId);
    if (!user) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const slotId = searchParams.get("id");

    if (!slotId) {
      return NextResponse.json({ error: "Missing slot ID" }, { status: 400 });
    }

    const { data: slot } = await supabaseAdmin
      .from("open_house_slots")
      .select("property_id")
      .eq("id", slotId)
      .maybeSingle();
    if (!slot) {
      return NextResponse.json({ error: "Slot not found" }, { status: 404 });
    }
    if (!(await mayEditProperty(user, slot.property_id))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { error } = await supabaseAdmin
      .from("open_house_slots")
      .delete()
      .eq("id", slotId);

    if (error) {
      console.error("Error deleting slot:", error);
      return NextResponse.json({ error: "Failed to save the slot" }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("API error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
