import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { auth, currentUser, clerkClient } from "@clerk/nextjs/server";
import { checkRateLimit, authLimiter } from "@/lib/rate-limit";
import { safeError } from "@/lib/api-helpers";
import { emailForAccountLink, orderedClerkEmails } from "@/lib/clerk-identity";
import { sameSecret } from "@/lib/same-secret";

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(request: NextRequest) {
  try {
    const { userId } = await auth();

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Rate limiting for auth attempts
    const { success: rateLimitOk, headers: rateLimitHeaders } = await checkRateLimit(
      authLimiter,
      userId
    );

    if (!rateLimitOk) {
      const response = NextResponse.json(
        { error: "Too many attempts. Please try again later." },
        { status: 429 }
      );
      rateLimitHeaders.forEach((value, key) => {
        response.headers.set(key, value);
      });
      return response;
    }

    const { code } = await request.json();

    // Verify the staff code
    const staffSecret = process.env.STAFF_REGISTRATION_SECRET;
    if (!staffSecret) {
      return NextResponse.json(
        { error: "Staff registration not configured" },
        { status: 500 }
      );
    }

    if (!sameSecret(code, staffSecret)) {
      return NextResponse.json(
        { error: "Invalid staff code" },
        { status: 403 }
      );
    }

    // Get current user details from Clerk
    const user = await currentUser();
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const emails = orderedClerkEmails(
      user.emailAddresses,
      user.primaryEmailAddressId,
    );
    const email = emails[0]?.email_address;
    // Only a verified address may attach this login to an existing row.
    const linkEmail = emailForAccountLink(emails);
    const fullName =
      [user.firstName, user.lastName].filter(Boolean).join(" ") ||
      "Staff Member";

    // The shared code is being replaced by invitations (see /admin/acces/niveaux).
    // Until it is switched off, it can only ever create the lowest level, and
    // it must never touch a founder or lower someone who already has a level.
    const currentType = String(user.publicMetadata?.userType ?? "");
    if (currentType === "founder") {
      return NextResponse.json({
        success: true,
        message: "This account is already the founder account",
      });
    }
    if (currentType === "staff") {
      return NextResponse.json({
        success: true,
        message: "This account is already staff",
      });
    }
    const staffLevel = "intern" as const;

    // Update Clerk metadata
    const client = await clerkClient();
    
    await client.users.updateUser(userId, {
      publicMetadata: {
        ...user.publicMetadata,
        userType: "staff",
        staffLevel,
      },
      privateMetadata: {
        userType: "staff",
      },
      unsafeMetadata: {}
    });

    // Check if user already exists in Supabase
    let { data: existingUser } = await supabaseAdmin
      .from("users")
      .select("id, clerk_id, email, user_type")
      .eq("clerk_id", userId)
      .maybeSingle();

    if (!existingUser && linkEmail) {
      const { data: userByEmail } = await supabaseAdmin
        .from("users")
        .select("id, clerk_id, email, user_type")
        .eq("email", linkEmail)
        .maybeSingle();
      
      if (userByEmail) {
        existingUser = userByEmail;
      }
    }

    if (existingUser) {
      const { error: updateError } = await supabaseAdmin
        .from("users")
        .update({ 
          user_type: "staff",
          staff_level: staffLevel,
          clerk_id: userId
        })
        .eq("id", existingUser.id);

      if (updateError) {
        console.error("Failed to update user role:", updateError);
        return NextResponse.json(
          { error: "Failed to update user role" },
          { status: 500 }
        );
      }
    } else {
      const { error: insertError } = await supabaseAdmin.from("users").insert({
        clerk_id: userId,
        email: email,
        full_name: fullName,
        avatar_url: user.imageUrl,
        user_type: "staff",
        staff_level: staffLevel,
      });

      if (insertError) {
        if (insertError.code === '23505' && linkEmail) {
            const { error: finalUpdateError } = await supabaseAdmin
                .from("users")
                .update({ 
                    user_type: "staff",
                    staff_level: staffLevel,
                    clerk_id: userId 
                })
                .match({ email: linkEmail });
            
            if (!finalUpdateError) {
                return NextResponse.json({
                    success: true,
                    message: "Successfully registered as staff (via fallback)",
                });
            }
        }
        console.error("Failed to create staff user:", insertError);
        return NextResponse.json(
          { error: "Failed to create staff user" },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({
      success: true,
      message: "Successfully registered as staff",
    });
  } catch (error) {
    console.error("Staff verification error:", error);
    return NextResponse.json(
      { error: safeError(error, "Internal server error") },
      { status: 500 }
    );
  }
}
