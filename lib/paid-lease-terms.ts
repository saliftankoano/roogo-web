type LeaseProperty = {
  price?: unknown;
  caution_mois?: unknown;
  loyer_avance_mois?: unknown;
  period?: unknown;
};

export type PaidLeaseTerms = {
  monthlyRent: number;
  cautionMois: number;
  loyerAvanceMois: number;
  /** Set for daily stays, where the approved request fixed the dates. */
  startDate?: string;
  endDate?: string;
};

function firstNumber(...values: unknown[]): number {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const number = Number(value);
    if (Number.isFinite(number) && number >= 0) return number;
  }
  return 0;
}

const day = (value: unknown) =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)
    ? value.slice(0, 10)
    : undefined;

/**
 * Lease terms for a tenant who paid the move-in amount in the app. The payment
 * route wrote rent and months on the transaction from the listing; older
 * payments without them fall back to the listing itself. A daily stay stores
 * its approved nightly rate instead of a rent.
 */
export function paidLeaseTerms(
  paid: Record<string, unknown> | null,
  property: LeaseProperty,
): PaidLeaseTerms {
  // The listing decides whether this is a stay, never a key on the payment.
  const isStay = property.period === "day";
  return {
    monthlyRent: isStay
      ? firstNumber(paid?.nightlyRate, property.price)
      : firstNumber(paid?.monthlyRent, property.price),
    cautionMois: firstNumber(paid?.cautionMois, property.caution_mois),
    loyerAvanceMois: firstNumber(
      paid?.loyerAvanceMois,
      property.loyer_avance_mois,
      1,
    ),
    startDate: isStay ? day(paid?.startDate) : undefined,
    endDate: isStay ? day(paid?.endDate) : undefined,
  };
}

/** Written on a move-in payment by the server only. */
const SERVER_PAYMENT_KEYS = new Set([
  "monthlyRent",
  "cautionMois",
  "loyerAvanceMois",
  "cautionAmount",
  "advanceRentAmount",
  "totalMoveInAmount",
  "dailyBookingRequestId",
  "startDate",
  "endDate",
  "nights",
  "nightlyRate",
  "stayAmount",
  "originalCautionAmount",
  "cautionCapAmount",
  "renterServiceFeeBps",
  "renterServiceFeeAmount",
  "ownerCommissionBps",
  "ownerCommissionAmount",
  "ownerNetAmount",
  "totalCollectedAmount",
  "payoutPhone",
  "payoutProvider",
  "propertyLockFinalizedAt",
  "propertyLockConflict",
]);

/**
 * What a move-in payment request may note on its transaction. The keys that
 * later become a lease or owner earnings are dropped: the route sets them.
 */
export function clientLockMetadata(
  metadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(metadata ?? {}).filter(
      ([key]) => !SERVER_PAYMENT_KEYS.has(key),
    ),
  );
}

const CLOSED_AGREEMENT_STATUSES = new Set([
  "declined",
  "terminated",
  "cancelled",
  "expired",
]);

/** A refused or ended lease cannot come back to life with a signature. */
export function canSignAgreement(status: string | null | undefined): boolean {
  return !!status && !CLOSED_AGREEMENT_STATUSES.has(status);
}
