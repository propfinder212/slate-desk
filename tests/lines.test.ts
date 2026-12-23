import assert from "node:assert/strict";
import test from "node:test";
import { lineSource } from "../lib/linesource.ts";
import { linesProvider } from "../lib/lines.ts";
import { parseEventOdds } from "../lib/odds.ts";
import { selectLine } from "../lib/books.ts";

// Shaped like the PropLine / The Odds API event-odds response documented by both providers.
const fixture = {
  id: "evt1",
  home_team: "Atlanta Hawks",
  away_team: "Detroit Pistons",
  commence_time: "2026-12-24T00:00:00Z",
  bookmakers: [
    {
      key: "draftkings",
      title: "DraftKings",
      markets: [
        {
          key: "player_points",
          last_update: "2026-12-23T20:00:00Z",
          outcomes: [
            { name: "Over", description: "Cade Cunningham", price: -112, point: 25.5 },
            { name: "Under", description: "Cade Cunningham", price: -108, point: 25.5 },
            { name: "Over", description: "Jalen Duren", price: -115, point: 12.5 },
            { name: "Under", description: "Jalen Duren", price: -105, point: 12.5 },
          ],
        },
        {
          key: "player_points_alternate",
          outcomes: [{ name: "Over", description: "Cade Cunningham", price: 250, point: 34.5 }],
        },
      ],
    },
    {
      key: "fanatics",
      title: "Fanatics",
      markets: [
        {
          key: "player_points",
          last_update: "2026-12-23T20:01:00Z",
          outcomes: [
            { name: "Over", description: "Cade Cunningham", price: -120, point: 26.5 },
            { name: "Under", description: "Cade Cunningham", price: -110, point: 26.5 },
          ],
        },
      ],
    },
  ],
};

test("posted lines prefer Fanatics, fall back to another book, and ignore alternate ladders", () => {
  const parsed = parseEventOdds(fixture);
  assert.ok(parsed);
  const points = parsed.offers.filter((offer) => offer.market === "points");
  assert.equal(parsed.offers.some((offer) => offer.line === 34.5), false);
  const cade = selectLine(points.filter((offer) => offer.playerName === "Cade Cunningham"), "fanatics");
  assert.equal(cade?.line, 26.5);
  assert.equal(cade?.book, "fanatics");
  assert.equal(cade?.overPrice, -120);
  const duren = selectLine(points.filter((offer) => offer.playerName === "Jalen Duren"), "fanatics");
  assert.equal(duren?.line, 12.5);
  assert.equal(duren?.book, "draftkings");
  assert.equal(duren?.fallback, true);
});

test("line labels say which book posted the line, or that it is estimated", () => {
  const fanatics = { line: 26.5, book: "fanatics", bookTitle: "Fanatics", label: "Fanatics", overPrice: -120, fallback: false, note: null };
  assert.deepEqual(lineSource(fanatics, 26.5, false), { kind: "book", label: "Fanatics", detail: "O −120" });
  const dk = { ...fanatics, book: "draftkings", bookTitle: "DraftKings", label: "DraftKings", fallback: true };
  assert.equal(lineSource(dk, 26.5, false).label, "DraftKings (no Fanatics line)");
  assert.equal(lineSource(undefined, 24.5, false).kind, "estimated");
  assert.equal(lineSource(undefined, 24.5, false).label, "Est.");
  assert.equal(lineSource(fanatics, 27.5, true).kind, "custom");
});

test("no odds key means no provider, so the board stays on estimated benchmarks", () => {
  const savedProp = process.env.PROPLINE_API_KEY;
  const savedOdds = process.env.ODDS_API_KEY;
  delete process.env.PROPLINE_API_KEY;
  delete process.env.ODDS_API_KEY;
  assert.equal(linesProvider(), null);
  process.env.ODDS_API_KEY = "x";
  assert.equal(linesProvider(), "oddsapi");
  process.env.PROPLINE_API_KEY = "y";
  assert.equal(linesProvider(), "propline");
  if (savedProp == null) delete process.env.PROPLINE_API_KEY; else process.env.PROPLINE_API_KEY = savedProp;
  if (savedOdds == null) delete process.env.ODDS_API_KEY; else process.env.ODDS_API_KEY = savedOdds;
});

test("sportsbook names with a team tag or a known alias still match the roster", async () => {
  const { matchPlayerId } = await import("../lib/names.ts");
  const roster = [
    { id: "1", name: "Brandon Miller" },
    { id: "2", name: "Christian Anderson" },
    { id: "3", name: "Ace Bailey" },
    { id: "4", name: "Alex Sarr" },
  ];
  assert.equal(matchPlayerId("Brandon Miller (CHA)", roster), "1");
  assert.equal(matchPlayerId("Christian Anderson\u00a0(CHA)", roster), "2");
  assert.equal(matchPlayerId("Airious Bailey", roster), "3");
  assert.equal(matchPlayerId("Alexandre Sarr", roster), "4");
  assert.equal(matchPlayerId("Nobody Here (CHA)", roster), null);
});
