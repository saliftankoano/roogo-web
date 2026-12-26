import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Compares a value from a request with a server secret. False when either is
 * missing, so an unset environment variable can never match. Hashing first
 * gives both sides the same length, so timing tells nothing.
 */
export function sameSecret(
  given: unknown,
  secret: string | null | undefined,
): boolean {
  if (typeof given !== "string" || !given || !secret) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(secret));
}

/** Vercel cron requests carry `Authorization: Bearer <CRON_SECRET>`. */
export function isCronRequest(
  req: Request,
  secret: string | null | undefined = process.env.CRON_SECRET,
): boolean {
  if (!secret) return false;
  return sameSecret(req.headers.get("authorization"), `Bearer ${secret}`);
}
