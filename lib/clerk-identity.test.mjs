import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  databaseUserType,
  emailForAccountLink,
  orderedClerkEmails,
} from "./clerk-identity.ts";

test("the account type comes from server-written metadata only", () => {
  assert.equal(databaseUserType({ userType: "owner" }, {}), "owner");
  assert.equal(databaseUserType({}, { userType: "agent" }), "agent");
  assert.equal(databaseUserType({ role: "admin" }, {}), "staff");
  assert.equal(databaseUserType({ userType: "superuser" }, {}), "renter");
  assert.equal(databaseUserType(null, undefined), "renter");
});

test("nothing in the user sync reads browser-writable metadata", () => {
  const source = readFileSync(new URL("./user-sync.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /unsafe_?metadata/i);
});

test("the primary address comes first, for webhooks and for the SDK", () => {
  const webhook = [
    { id: "e2", email_address: "added@x.bf", verification: { status: "unverified" } },
    { id: "e1", email_address: "main@x.bf", verification: { status: "verified" } },
  ];
  assert.deepEqual(orderedClerkEmails(webhook, "e1"), [
    { email_address: "main@x.bf", verified: true },
    { email_address: "added@x.bf", verified: false },
  ]);
  const sdk = [{ id: "e1", emailAddress: "main@x.bf", verification: { status: "verified" } }];
  assert.deepEqual(orderedClerkEmails(sdk, "e1"), [
    { email_address: "main@x.bf", verified: true },
  ]);
  assert.deepEqual(orderedClerkEmails(undefined), []);
});

test("an unverified address never takes over an existing account", () => {
  assert.equal(emailForAccountLink([{ email_address: "victim@x.bf", verified: false }]), null);
  assert.equal(
    emailForAccountLink([
      { email_address: "victim@x.bf", verified: false },
      { email_address: "mine@x.bf", verified: true },
    ]),
    null,
  );
  assert.equal(emailForAccountLink([{ email_address: "me@x.bf", verified: true }]), "me@x.bf");
  assert.equal(emailForAccountLink([]), null);
});
