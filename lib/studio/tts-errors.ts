// What a failed Cartesia speech call means for the person in the Studio.
// Pure functions, tested in tts-errors.test.mjs.
//
// Before 2026-12-14 every Cartesia failure showed « La voix n'a pas pu être
// générée. Réessayez. », so an empty credit balance looked like a passing
// glitch and retrying could never help. The reason is now named, and the
// ledger row keeps the status and Cartesia's error code.

export type SpeechFailureReason =
  | "quota"
  | "plan"
  | "key"
  | "busy"
  | "voice"
  | "other";

export type SpeechFailure = {
  reason: SpeechFailureReason;
  /** Status the Studio route answers with. */
  httpStatus: number;
  /** French message shown in the Studio. */
  message: string;
};

// Cartesia's documented error codes (docs.cartesia.ai, « API errors »).
const VOICE_CODES = new Set([
  "voice_not_found",
  "model_not_found",
  "voice_model_mismatch",
  "language_not_supported",
]);

/**
 * Reads Cartesia's error code from an error body. Newer API versions answer
 * JSON with `error_code`; older ones (the TTS call still sends 2025-04-16)
 * can answer plain text, so known codes are also looked for in the text.
 * Returns null when no code is found. The body itself is never kept or
 * logged: it may echo the request.
 */
export function readCartesiaErrorCode(body: string): string | null {
  const text = body.slice(0, 4000);
  try {
    const parsed = JSON.parse(text);
    const code = parsed?.error_code;
    if (typeof code === "string" && /^[a-z_]{1,60}$/.test(code)) return code;
  } catch {
    // Not JSON: fall through to the plain-text check.
  }
  const lower = text.toLowerCase();
  const known = [
    "quota_exceeded",
    "concurrency_limited",
    "plan_upgrade_required",
    ...VOICE_CODES,
  ];
  for (const code of known) {
    if (lower.includes(code)) return code;
  }
  if (/\b(quota|credits?|insufficient balance|out of credit)/.test(lower)) {
    return "quota_exceeded";
  }
  return null;
}

/** Turns a Cartesia status and error code into what the Studio says. */
export function describeSpeechFailure(
  status: number,
  errorCode: string | null,
): SpeechFailure {
  if (errorCode === "quota_exceeded" || status === 402) {
    return {
      reason: "quota",
      httpStatus: 503,
      message:
        "Le service de voix (Cartesia) n'a plus de crédits. Prévenez Salif pour qu'il recharge le compte.",
    };
  }
  if (errorCode === "plan_upgrade_required") {
    return {
      reason: "plan",
      httpStatus: 503,
      message:
        "Le forfait du service de voix ne permet pas cette demande. Prévenez Salif.",
    };
  }
  if (errorCode === "concurrency_limited" || status === 429) {
    return {
      reason: "busy",
      httpStatus: 503,
      message: "Le service de voix est occupé. Réessayez dans une minute.",
    };
  }
  if ((errorCode && VOICE_CODES.has(errorCode)) || status === 404) {
    return {
      reason: "voice",
      httpStatus: 502,
      message:
        "Cette voix ne peut pas parler pour le moment. Choisissez une autre voix ou prévenez Salif.",
    };
  }
  if (status === 401 || status === 403) {
    return {
      reason: "key",
      httpStatus: 503,
      message: "La clé du service de voix est refusée. Prévenez Salif.",
    };
  }
  return {
    reason: "other",
    httpStatus: 502,
    message: "La voix n'a pas pu être générée. Réessayez.",
  };
}

/** Short ledger note for studio_generations.error, e.g. "cartesia 402 quota_exceeded". */
export function speechFailureNote(
  status: number,
  errorCode: string | null,
): string {
  return `cartesia ${status} ${errorCode ?? describeSpeechFailure(status, errorCode).reason}`;
}
