import { NextResponse } from "next/server";
import { Ratelimit } from "@upstash/ratelimit";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, redis, requestIp } from "@/lib/rate-limit";
import { captureServerEvent } from "@/lib/posthog-server";
import { demandeReference } from "@/lib/demande-options";
import { scoreColumns, scoreRequest } from "@/lib/demande-score";
import {
  firstDemandeIssue,
  publicDemandeSchema,
  toPropertyRequestRow,
} from "@/lib/property-request-public";

// Public: one « demande spécifique » from roogobf.com/demande, no account.
// Order: honeypot, rate limit per IP, validation, rate limit per WhatsApp
// number, insert as status 'new' (« À trier » in Appels à biens). Never logs
// the person's name or numbers.

// Generous per IP: on mobile data in Burkina many people share one carrier IP.
const ipLimiter = redis
  ? new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(30, "1 h"), prefix: "ratelimit:demande-ip" })
  : null;
const phoneLimiter = redis
  ? new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(5, "1 d"), prefix: "ratelimit:demande-phone" })
  : null;

// The columns and the 'new' status come with migration 114. Until it runs,
// the insert fails with one of these codes: answer clearly instead of a 500.
const MISSING_MIGRATION_CODES = new Set(["PGRST204", "42703", "23502", "23514"]);

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return NextResponse.json({ success: false, error: "Données invalides." }, { status: 400 });
    }

    // Honeypot: a hidden field people never fill. Answer like a success.
    if (typeof body.website === "string" && body.website.trim() !== "") {
      return NextResponse.json({ success: true, reference: null });
    }

    const ipLimit = await checkRateLimit(ipLimiter, requestIp(req));
    if (!ipLimit.success) {
      return NextResponse.json(
        { success: false, error: "Trop de demandes depuis cette connexion. Réessayez dans une heure." },
        { status: 429, headers: ipLimit.headers },
      );
    }

    const parsed = publicDemandeSchema.safeParse(body);
    if (!parsed.success) {
      const issue = firstDemandeIssue(parsed.error);
      return NextResponse.json({ success: false, error: issue.message, field: issue.field }, { status: 400 });
    }

    const phoneLimit = await checkRateLimit(phoneLimiter, parsed.data.whatsapp);
    if (!phoneLimit.success) {
      return NextResponse.json(
        {
          success: false,
          error: "Nous avons déjà plusieurs demandes avec ce numéro aujourd'hui. L'équipe vous écrira sur WhatsApp.",
        },
        { status: 429, headers: phoneLimit.headers },
      );
    }

    const row = toPropertyRequestRow(parsed.data);
    // Seriousness score (lib/demande-score.ts), saved with the request.
    const score = scoreRequest(row);
    const scored = { ...row, ...scoreColumns(score) };
    const insert = (values: Record<string, unknown>) =>
      supabaseAdmin.from("property_requests").insert(values).select("id").single();
    let { data, error } = await insert(scored);
    // Until migration 117 runs, the score columns do not exist yet: save the
    // request without them (the staff list computes the score from the row).
    if (error && MISSING_MIGRATION_CODES.has(error.code) && /seriousness_/.test(error.message ?? "")) {
      console.warn("POST /api/demandes: score columns missing (migration 117 not applied), saved without them");
      ({ data, error } = await insert(row));
    }
    // Until migration 116 runs, rent_advance does not exist yet: save the
    // request without it rather than refusing it.
    if (error && MISSING_MIGRATION_CODES.has(error.code) && /rent_advance/.test(error.message ?? "")) {
      console.warn("POST /api/demandes: rent_advance missing (migration 116 not applied), saved without it");
      const { rent_advance: _skipped, ...withoutAdvance } = row;
      void _skipped;
      ({ data, error } = await insert(withoutAdvance));
    }

    if (error) {
      if (MISSING_MIGRATION_CODES.has(error.code)) {
        console.error("POST /api/demandes: migration 114 not applied?", error.code, error.message);
        return NextResponse.json(
          { success: false, error: "Le formulaire ouvre dans quelques instants. Réessayez un peu plus tard." },
          { status: 503 },
        );
      }
      throw new Error(`insert failed: ${error.code} ${error.message}`);
    }
    if (!data) throw new Error("insert returned no row");

    await captureServerEvent(`demande:${data.id}`, "property_request_site_submitted", {
      listing_type: row.listing_type,
      property_type: row.property_type,
      city: row.city,
      searcher_location: row.searcher_location,
      move_in: row.move_in,
      seriousness_score: score.score,
      seriousness_band: score.band,
    }).catch(() => undefined);

    return NextResponse.json({ success: true, reference: demandeReference(data.id) }, { status: 201 });
  } catch (error) {
    console.error("POST /api/demandes:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { success: false, error: "Votre demande n'a pas pu être enregistrée. Réessayez dans un instant." },
      { status: 500 },
    );
  }
}
