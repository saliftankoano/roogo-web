const PUBLIC_LISTING_PREFIX = "/storage/v1/object/public/listing/";

/**
 * The storage path of a listing photo, or null when the address is not a file
 * of our public `listing` bucket. With `propertyId`, the file must also sit in
 * that property's own folder.
 */
export function listingObjectPath(
  url: unknown,
  options: { supabaseUrl: string | null | undefined; propertyId?: string },
): string | null {
  if (typeof url !== "string" || !options.supabaseUrl) return null;
  try {
    const parsed = new URL(url);
    if (parsed.origin !== new URL(options.supabaseUrl).origin) return null;
    if (!parsed.pathname.startsWith(PUBLIC_LISTING_PREFIX)) return null;
    const path = decodeURIComponent(
      parsed.pathname.slice(PUBLIC_LISTING_PREFIX.length),
    );
    if (!path || path.split("/").some((part) => !part || part === "." || part === "..")) {
      return null;
    }
    if (options.propertyId && !path.startsWith(`${options.propertyId}/`)) {
      return null;
    }
    return path;
  } catch {
    return null;
  }
}
