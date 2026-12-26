import { NextResponse } from "next/server";
import { cors, errorResponse } from "@/lib/api-helpers";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { checkRateLimit, publicFormLimiter, requestIp } from "@/lib/rate-limit";
import { resolveClerkId } from "@/lib/request-auth";
import { getUserByClerkId } from "@/lib/user-sync";

export async function OPTIONS() {
  return new Response(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
}

export async function POST(req: Request) {
  try {
    const { success: allowed } = await checkRateLimit(
      publicFormLimiter,
      `account-deletion:${requestIp(req)}`,
    );
    if (!allowed) return errorResponse("Too many requests", 429, req);

    const body = await req.json();
    const { name, email, reason, additionalInfo } = body;
    // The form is open to people who cannot sign in. When someone is signed in,
    // the account comes from their session, never from the body.
    const clerkUserId = await resolveClerkId(req).catch(() => null);
    const user = clerkUserId ? await getUserByClerkId(clerkUserId) : null;

    // Validate required fields
    if (!name || !email || !reason) {
      return errorResponse("Missing required fields", 400, req);
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return errorResponse("Invalid email format", 400, req);
    }

    // Store deletion request in database
    const { error: insertError } = await supabaseAdmin
      .from("account_deletion_requests")
      .insert({
        user_id: user?.id ?? null,
        name,
        email,
        reason,
        additional_info: additionalInfo || null,
        status: "pending",
        requested_at: new Date().toISOString(),
      });

    if (insertError) {
      console.error("Error storing deletion request:", insertError);
      // Saying "received" here would lose the request: let the person retry.
      return errorResponse("Failed to process deletion request", 500, req);
    }

    // TODO: Send email notification to admin
    // TODO: Send confirmation email to user

    return cors(
      NextResponse.json({
        success: true,
        message: "Deletion request received",
      }),
      req
    );
  } catch (error) {
    console.error("Error processing deletion request:", error);
    return errorResponse("Failed to process deletion request", 500, req);
  }
}
