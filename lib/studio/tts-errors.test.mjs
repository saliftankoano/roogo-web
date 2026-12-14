import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  describeSpeechFailure,
  readCartesiaErrorCode,
  speechFailureNote,
} from "./tts-errors.ts";

describe("readCartesiaErrorCode", () => {
  it("reads error_code from a JSON body", () => {
    const body = JSON.stringify({
      error_code: "quota_exceeded",
      title: "Quota exceeded",
      message: "Your account is over quota.",
      request_id: "00000000-0000-0000-0000-000000000000",
    });
    assert.equal(readCartesiaErrorCode(body), "quota_exceeded");
  });

  it("finds a known code in a plain-text body (older API versions)", () => {
    assert.equal(
      readCartesiaErrorCode("Not Found: voice_not_found"),
      "voice_not_found",
    );
  });

  it("treats words about credits or quota as quota_exceeded", () => {
    assert.equal(
      readCartesiaErrorCode("Payment Required: You have run out of credits"),
      "quota_exceeded",
    );
  });

  it("returns null when nothing is recognised", () => {
    assert.equal(readCartesiaErrorCode(""), null);
    assert.equal(readCartesiaErrorCode("Internal Server Error"), null);
    assert.equal(readCartesiaErrorCode('{"error_code": null}'), null);
  });

  it("ignores an error_code that is not a plain code", () => {
    assert.equal(
      readCartesiaErrorCode(JSON.stringify({ error_code: "<b>x</b>" })),
      null,
    );
  });
});

describe("describeSpeechFailure", () => {
  it("names empty credits, by code or by status 402", () => {
    assert.equal(describeSpeechFailure(403, "quota_exceeded").reason, "quota");
    assert.equal(describeSpeechFailure(402, null).reason, "quota");
    assert.match(describeSpeechFailure(402, null).message, /crédits/);
  });

  it("names a refused key", () => {
    assert.equal(describeSpeechFailure(401, null).reason, "key");
    assert.equal(describeSpeechFailure(403, null).reason, "key");
  });

  it("names a busy service", () => {
    assert.equal(describeSpeechFailure(429, null).reason, "busy");
    assert.equal(
      describeSpeechFailure(400, "concurrency_limited").reason,
      "busy",
    );
  });

  it("names a voice or model the provider no longer has", () => {
    assert.equal(describeSpeechFailure(404, null).reason, "voice");
    assert.equal(describeSpeechFailure(400, "model_not_found").reason, "voice");
    assert.equal(
      describeSpeechFailure(400, "voice_model_mismatch").reason,
      "voice",
    );
  });

  it("names a plan limit", () => {
    assert.equal(
      describeSpeechFailure(403, "plan_upgrade_required").reason,
      "plan",
    );
  });

  it("keeps the generic retry message for server errors", () => {
    const failure = describeSpeechFailure(500, null);
    assert.equal(failure.reason, "other");
    assert.equal(failure.httpStatus, 502);
    assert.match(failure.message, /Réessayez/);
  });

  it("never uses an em dash in a message (copy rule)", () => {
    for (const [status, code] of [
      [402, null],
      [401, null],
      [429, null],
      [404, null],
      [403, "plan_upgrade_required"],
      [500, null],
    ]) {
      assert.ok(!describeSpeechFailure(status, code).message.includes("—"));
    }
  });
});

describe("speechFailureNote", () => {
  it("keeps the status and the code for the ledger", () => {
    assert.equal(
      speechFailureNote(402, "quota_exceeded"),
      "cartesia 402 quota_exceeded",
    );
    assert.equal(speechFailureNote(401, null), "cartesia 401 key");
  });
});
