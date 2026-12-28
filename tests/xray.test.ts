import assert from "node:assert/strict";
import test from "node:test";
import { loadTeamDvp } from "../lib/dvp";
import { formatAmericanOdds, formatEtTipLabel } from "../lib/xray";

test("loadTeamDvp resolves canonical and aliased NBA team abbreviations", () => {
  const tor = loadTeamDvp("TOR");
  assert.ok(tor, "TOR DvP should load");
  assert.equal(tor.positions.length, 5);
  assert.deepEqual(
    tor.positions.map((p) => p.pos),
    ["PG", "SG", "SF", "PF", "C"],
  );
  assert.ok(tor.ranks.pts.rkHigh >= 1 && tor.ranks.pts.rkHigh <= 30);
  assert.equal(tor.ranks.pts.rkHigh + tor.ranks.pts.rkLow, 31);

  // Aliased ESPN/NBA abbreviations
  const nop = loadTeamDvp("NOP");
  const no = loadTeamDvp("NO");
  assert.ok(nop && no);
  assert.equal(nop.ranks.pts.val, no.ranks.pts.val);

  const utah = loadTeamDvp("UTAH");
  const wsh = loadTeamDvp("WSH");
  assert.ok(utah, "UTAH alias -> UTA should resolve");
  assert.ok(wsh, "WSH alias -> WAS should resolve");
});

test("formatAmericanOdds and formatEtTipLabel format values cleanly", () => {
  assert.equal(formatAmericanOdds(110), "+110");
  assert.equal(formatAmericanOdds(-105), "-105");
  assert.equal(formatAmericanOdds(null), "Est.");

  const tip = formatEtTipLabel("2026-12-29T00:30:00Z");
  assert.match(tip, /^MON 7:30 PM ET$/);
});
