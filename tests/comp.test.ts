import assert from "node:assert/strict";
import test from "node:test";
import { isCompedProEmail } from "../lib/accounts.ts";

test("PRO_COMP_EMAILS grants Pro case-insensitively and ignores whitespace and empty entries", () => {
  const list = "  , Jordan.Owner@Example.com ,,  second@example.com ,";
  assert.equal(isCompedProEmail("jordan.owner@example.com", list), true);
  assert.equal(isCompedProEmail("JORDAN.OWNER@EXAMPLE.COM", list), true);
  assert.equal(isCompedProEmail("  Jordan.Owner@Example.com  ", list), true);
  assert.equal(isCompedProEmail("second@example.com", list), true);
  assert.equal(isCompedProEmail("fan@example.com", list), false);
  assert.equal(isCompedProEmail("", list), false);
  assert.equal(isCompedProEmail("   ", list), false);
  assert.equal(isCompedProEmail(null, list), false);
});

test("an empty or unset PRO_COMP_EMAILS comps nobody", () => {
  const saved = process.env.PRO_COMP_EMAILS;
  delete process.env.PRO_COMP_EMAILS;
  try {
    assert.equal(isCompedProEmail("jordan.owner@example.com"), false);
    assert.equal(isCompedProEmail("jordan.owner@example.com", ""), false);
    assert.equal(isCompedProEmail("jordan.owner@example.com", " , , "), false);
    process.env.PRO_COMP_EMAILS = " JORDAN.OWNER@example.com ";
    assert.equal(isCompedProEmail("jordan.owner@example.com"), true);
  } finally {
    if (saved === undefined) delete process.env.PRO_COMP_EMAILS;
    else process.env.PRO_COMP_EMAILS = saved;
  }
});
