import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { sameOriginWrite } from "../lib/guards.ts";
import { hashPassword, normalizeEmail, validPassword, verifyPassword } from "../lib/passwords.ts";
import { SPORTS } from "../lib/sports.ts";
import { verifyStripeSignature } from "../lib/stripe.ts";

test("only NBA is a live research sport", () => {
  assert.equal(SPORTS.find((sport) => sport.id === "nba")?.research, true);
  assert.equal(SPORTS.filter((sport) => sport.tier === "pro" && sport.research).length, 0);
});

test("password hashes do not store the password", async () => {
  assert.equal(normalizeEmail(" Fan@Example.com "), "fan@example.com");
  assert.equal(validPassword("short"), null);
  const hash = await hashPassword("correct horse");
  assert.equal(hash.includes("correct horse"), false);
  assert.equal(await verifyPassword("correct horse", hash), true);
  assert.equal(await verifyPassword("wrong horse", hash), false);
});

test("stripe signatures and cross-site writes are refused", () => {
  const payload = '{"id":"evt_test"}';
  const secret = "whsec_test";
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  assert.equal(verifyStripeSignature(payload, `t=${timestamp},v1=${signature}`, secret), true);
  assert.equal(verifyStripeSignature(payload, `t=${timestamp},v1=deadbeef`, secret), false);
  const same = new Request("https://slate.example/api/waitlist", { method: "POST", headers: { "sec-fetch-site": "same-origin" } });
  const cross = new Request("https://slate.example/api/waitlist", { method: "POST", headers: { "sec-fetch-site": "cross-site" } });
  assert.equal(sameOriginWrite(same), true);
  assert.equal(sameOriginWrite(cross), false);
});
