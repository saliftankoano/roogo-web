/**
 * What can be bought through the payment routes. Each of these has a price
 * worked out on the server. "boost", "photography", "listing" and "lock" are
 * old types without one, and no app sells them any more. To sell one again,
 * give it a server price first, then add it here.
 */
const SOLD_TRANSACTION_TYPES = new Set([
  "listing_submission",
  "property_lock",
  "rent_payment",
]);

export function isSoldTransactionType(type: string): boolean {
  return SOLD_TRANSACTION_TYPES.has(type);
}
