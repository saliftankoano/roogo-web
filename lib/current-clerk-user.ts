import { cache } from "react";
import { currentUser } from "@clerk/nextjs/server";

/**
 * The signed-in Clerk user, read once per page render.
 *
 * `currentUser()` is a network call to Clerk's API every time it is called,
 * with no built-in sharing. One admin page used to make it up to four times
 * (layout, route guard, page, briefing). React `cache` shares the result
 * within a single server render; a new request always reads Clerk again, so
 * a changed staff level applies on the next page load, as before.
 *
 * In API route handlers there is no render to share within, so this behaves
 * exactly like `currentUser()`.
 */
export const currentClerkUser = cache(() => currentUser());
