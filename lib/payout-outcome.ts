/**
 * After PawaPay refuses a payout request: is it certain no money left?
 *
 * A timeout or a 5xx can hide a payout that went through, so those stay
 * uncertain unless PawaPay itself says it never heard of the payout. A 4xx is
 * a refusal, except 408 (timeout), 409 (duplicate) and 429 (ask again later).
 */
export function payoutDefinitelyNotSent(
  httpStatus: number,
  lookup: { status?: unknown } | null,
): boolean {
  if (lookup?.status === "NOT_FOUND") return true;
  if (httpStatus === 408 || httpStatus === 409 || httpStatus === 429) return false;
  return httpStatus >= 400 && httpStatus < 500;
}
