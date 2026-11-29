// The admin navbar is rebuilt on every page change (the route transition in
// AppMotionProvider remounts everything below it), so each badge used to ask
// the server again on every click: three requests per navigation, the task
// count alone taking over a second (measured 2026-11-28).
//
// This keeps the last answer for the life of the tab. A badge shows it at
// once, and only asks again when it is older than a minute. Explicit refresh
// signals (an action in this tab, coming back to the tab, the timer) always
// ask again.

const answers = new Map<string, { at: number; value: unknown }>();

export const BADGE_FRESH_MS = 60_000;

/** The last answer for this badge, however old (for the first paint). */
export function lastBadge<T>(key: string): T | undefined {
  return answers.get(key)?.value as T | undefined;
}

/** True when the last answer is recent enough to skip asking on mount. */
export function badgeIsFresh(key: string, now = Date.now()): boolean {
  const hit = answers.get(key);
  return !!hit && now - hit.at < BADGE_FRESH_MS;
}

export function rememberBadge<T>(key: string, value: T, now = Date.now()): void {
  answers.set(key, { at: now, value });
}
