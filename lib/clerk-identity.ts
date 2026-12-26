/**
 * What the server may believe about a Clerk account.
 *
 * Clerk stores three metadata bags. Public and private metadata can only be
 * written with our secret key. Unsafe metadata can be written by anyone from
 * the browser console, so it must never decide an account type or anything
 * else the database trusts.
 */

export type ClerkEmail = {
  email_address: string;
  /** True only when Clerk says the person proved they own the address. */
  verified: boolean;
};

const DATABASE_USER_TYPES = [
  "owner",
  "agent",
  "renter",
  "staff",
  "founder",
  "hotel",
] as const;

export type DatabaseUserType = (typeof DATABASE_USER_TYPES)[number];

type ServerMetadata =
  | { userType?: unknown; role?: unknown }
  | null
  | undefined;

/** The `users.user_type` for an account, from server-written metadata only. */
export function databaseUserType(
  publicMetadata: ServerMetadata,
  privateMetadata: ServerMetadata,
): DatabaseUserType {
  const raw =
    publicMetadata?.userType ||
    publicMetadata?.role ||
    privateMetadata?.userType ||
    "renter";
  let type = String(raw).toLowerCase();
  // Old metadata says "admin" for what is now "staff".
  if (type === "admin") type = "staff";
  return (DATABASE_USER_TYPES as readonly string[]).includes(type)
    ? (type as DatabaseUserType)
    : "renter";
}

function readEmail(entry: unknown): (ClerkEmail & { id?: string }) | null {
  if (!entry || typeof entry !== "object") return null;
  const value = entry as Record<string, unknown>;
  // Webhook payloads are snake_case, the Clerk SDK is camelCase.
  const address = value.email_address ?? value.emailAddress;
  if (typeof address !== "string" || !address) return null;
  const verification = value.verification as { status?: unknown } | null;
  return {
    id: typeof value.id === "string" ? value.id : undefined,
    email_address: address,
    verified: value.verified === true || verification?.status === "verified",
  };
}

/** Clerk's email list with the primary address first. */
export function orderedClerkEmails(
  emails: readonly unknown[] | null | undefined,
  primaryId?: unknown,
): ClerkEmail[] {
  const parsed = (emails ?? []).flatMap((entry) => readEmail(entry) ?? []);
  const primary = parsed.filter((entry) => !!entry.id && entry.id === primaryId);
  const rest = parsed.filter((entry) => !primary.includes(entry));
  return [...primary, ...rest].map(({ email_address, verified }) => ({
    email_address,
    verified,
  }));
}

/**
 * The address that may attach this account to a `users` row created under
 * another Clerk id. Matching on an unproven address would hand that row, its
 * wallet and its listings to whoever typed it, so the primary address has to
 * be verified. Otherwise null: the caller creates a new row instead.
 */
export function emailForAccountLink(
  emails: readonly ClerkEmail[] | null | undefined,
): string | null {
  const primary = emails?.[0];
  return primary?.verified === true ? primary.email_address : null;
}
