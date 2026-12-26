import { resolvePawaPayConfig } from "@/lib/pawapay-config";
import { parsePawaPayDepositStatus } from "@/lib/payment-failures";

const LOOKUP_TIMEOUT_MS = 8_000;

export type PawaPayCheck =
  | { outcome: "confirmed"; status: string; data: Record<string, unknown> }
  /** PawaPay has no such payment on our account. */
  | { outcome: "unknown" }
  /** No clear answer: PawaPay should send the callback again. */
  | { outcome: "unavailable"; reason: string };

/** The real state of a deposit or payout, read with our own API key. */
export async function confirmPawaPayCallback(
  kind: "deposit" | "payout",
  id: unknown,
): Promise<PawaPayCheck> {
  if (typeof id !== "string" || !/^[0-9a-f-]{8,64}$/i.test(id)) {
    return { outcome: "unknown" };
  }
  try {
    const config = resolvePawaPayConfig();
    const response = await fetch(`${config.url}/v2/${kind}s/${id}`, {
      headers: { Authorization: `Bearer ${config.token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (response.status === 404) return { outcome: "unknown" };
    if (!response.ok) {
      return { outcome: "unavailable", reason: `HTTP ${response.status}` };
    }
    // Deposits and payouts answer with the same { status, data } envelope.
    const result = parsePawaPayDepositStatus(await response.json());
    if (result.status === "NOT_FOUND") return { outcome: "unknown" };
    if (!result.status || !result.deposit) {
      return { outcome: "unavailable", reason: "unreadable answer" };
    }
    return {
      outcome: "confirmed",
      status: result.status,
      data: result.deposit,
    };
  } catch (error) {
    return {
      outcome: "unavailable",
      reason: error instanceof Error ? error.name : "unknown error",
    };
  }
}
