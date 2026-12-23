import assert from "node:assert/strict";
import test from "node:test";
import { selectLine } from "../lib/books.ts";
import { lockDefense, lockGame, marketIsFree, paywallEnabled } from "../lib/entitlement.ts";
import { defaultLine, milestoneFor, thresholdLabel } from "../lib/benchmark.ts";
import { estimateLine, isOut } from "../lib/estimate.ts";
import { oddsBookmakers } from "../lib/odds.ts";
import { compareToLine, rateWindow, restDaysByGame, summarize } from "../lib/hitrates.ts";
import { matchPlayerId, normName } from "../lib/names.ts";
import { parseGameLog, parseTeamDefense } from "../lib/parse.ts";
import type { ClientGame } from "../lib/types.ts";

function game(partial: Partial<ClientGame> & Pick<ClientGame, "id" | "date" | "etDate">): ClientGame {
  return {
    opp: "Opp",
    oppAbbr: "OPP",
    teamAbbr: "DEN",
    home: true,
    min: 32,
    played: true,
    pts: 10,
    reb: 5,
    ast: 4,
    fg3m: 1,
    stl: 1,
    blk: 0,
    tov: 2,
    season: "2026-27",
    seasonType: "regular",
    result: "W",
    ...partial,
  };
}

test("last windows use the most recent played games and skip DNPs", () => {
  const games = [
    game({ id: "5", date: "2026-12-15T02:00:00Z", etDate: "2026-12-14", pts: 30 }),
    game({ id: "4", date: "2026-12-13T02:00:00Z", etDate: "2026-12-12", pts: 10 }),
    game({ id: "dnp", date: "2026-12-11T02:00:00Z", etDate: "2026-12-10", played: false, min: 0, pts: null }),
    game({ id: "3", date: "2026-12-09T02:00:00Z", etDate: "2026-12-08", pts: 28 }),
    game({ id: "2", date: "2026-12-07T02:00:00Z", etDate: "2026-12-06", pts: 11 }),
    game({ id: "1", date: "2026-12-05T02:00:00Z", etDate: "2026-12-04", pts: 40 }),
    game({ id: "old", date: "2026-11-01T02:00:00Z", etDate: "2026-10-31", pts: 50 }),
    game({ id: "pre", date: "2026-10-10T02:00:00Z", etDate: "2026-10-09", pts: 99, seasonType: "preseason" }),
  ];
  const l5 = rateWindow(
    games.filter((row) => row.played && row.seasonType === "regular").sort((a, b) => (a.date < b.date ? 1 : -1)),
    "points",
    24.5,
    "over",
    5,
  );
  assert.equal(l5.games, 5);
  assert.equal(l5.hits, 3);
  assert.equal(l5.misses, 2);
  assert.equal(l5.pushes, 0);
  const summary = summarize(games, "points", 24.5, "over", { venue: "all", minMinutes: 0, rest: "all" }, "2026-27", "OPP");
  assert.equal(summary.l5.hits, 3);
  assert.equal(summary.season.games, 6);
});

test("a missing line still reports the real average and does not invent a hit rate", () => {
  const games = [
    game({ id: "a", date: "2026-12-15T02:00:00Z", etDate: "2026-12-14", pts: 30 }),
    game({ id: "b", date: "2026-12-13T02:00:00Z", etDate: "2026-12-12", pts: 19 }),
    game({ id: "c", date: "2026-12-11T02:00:00Z", etDate: "2026-12-10", pts: 18 }),
    game({ id: "d", date: "2026-12-09T02:00:00Z", etDate: "2026-12-08", pts: 30 }),
    game({ id: "e", date: "2026-12-07T02:00:00Z", etDate: "2026-12-06", pts: 18 }),
  ];
  const window = rateWindow(games, "points", null, "over", 5);
  assert.equal(window.games, 0);
  assert.equal(window.pct, null);
  assert.equal(window.average, (30 + 19 + 18 + 30 + 18) / 5);
});

test("pushes are not hits and combos need every part", () => {
  const games = [
    game({ id: "a", date: "2026-12-02T00:00:00Z", etDate: "2026-12-01", pts: 20, reb: null }),
    game({ id: "b", date: "2026-12-01T00:00:00Z", etDate: "2026-11-30", pts: 10, reb: 10 }),
  ];
  const points = rateWindow(games, "points", 10, "over", null);
  assert.equal(points.pushes, 1);
  assert.equal(points.hits, 1);
  assert.equal(compareToLine(10, 10), "push");
  const combo = rateWindow(games, "pr", 20, "over", null);
  assert.equal(combo.games, 1);
});

test("filters and head to head stay inside the requested season", () => {
  const games = [
    game({ id: "h1", date: "2026-12-15T00:00:00Z", etDate: "2026-12-14", home: true, oppAbbr: "LAL", pts: 30, min: 34 }),
    game({ id: "a1", date: "2026-12-13T00:00:00Z", etDate: "2026-12-12", home: false, oppAbbr: "BOS", pts: 8, min: 18 }),
    game({ id: "h2", date: "2026-12-11T00:00:00Z", etDate: "2026-12-10", home: true, oppAbbr: "LAL", pts: 12, min: 30 }),
    game({ id: "ly", date: "2026-01-15T00:00:00Z", etDate: "2026-01-14", season: "2025-26", oppAbbr: "LAL", pts: 40 }),
    game({ id: "b2b", date: "2026-12-10T00:00:00Z", etDate: "2026-12-09", home: false, min: 10, pts: 22 }),
    game({ id: "prev", date: "2026-12-09T00:00:00Z", etDate: "2026-12-08", home: false, min: 10, pts: 22 }),
  ];
  const home = summarize(games, "points", 20.5, "over", { venue: "home", minMinutes: 24, rest: "all" }, "2026-27", "LAL");
  assert.equal(home.season.games, 2);
  assert.equal(home.season.hits, 1);
  assert.equal(home.h2h.games, 2);
  const last = summarize(games, "points", 20.5, "over", { venue: "all", minMinutes: 0, rest: "all" }, "2026-27", "LAL");
  assert.equal(last.h2hLast.games, 1);
  assert.equal(last.h2hLast.hits, 1);
  const rest = restDaysByGame(games);
  assert.equal(rest.get("b2b"), 0);
  assert.equal(rest.get("prev"), null);
});

test("Fanatics is preferred and consensus uses a posted line", () => {
  const offers = [
    { book: "draftkings", title: "DraftKings", line: 24.5, overPrice: -115, underPrice: -105, updatedAt: null },
    { book: "fanduel", title: "FanDuel", line: 25.5, overPrice: -110, underPrice: -110, updatedAt: null },
    { book: "fanatics", title: "Fanatics", line: 23.5, overPrice: -120, underPrice: 100, updatedAt: null },
  ];
  const fanatics = selectLine(offers, "fanatics");
  assert.equal(fanatics?.line, 23.5);
  assert.equal(fanatics?.fallback, false);
  assert.equal(fanatics?.bookTitle, "Fanatics");
  const without = selectLine(offers.filter((offer) => offer.book !== "fanatics"), "fanatics");
  assert.equal(without?.fallback, true);
  assert.equal(without?.line, 24.5);
  assert.match(without?.note ?? "", /Fanatics did not list this prop/);
  assert.notEqual(without?.line, 25);
});

test("name matching does not guess through collisions", () => {
  assert.equal(normName("Nikola Jokić"), "nikola jokic");
  assert.equal(normName("P.J. Washington"), normName("PJ Washington"));
  const roster = [
    { id: "1", name: "Gary Payton II" },
    { id: "2", name: "Gary Payton" },
  ];
  assert.equal(matchPlayerId("Gary Payton II", roster), "1");
  assert.equal(matchPlayerId("Gary Payton", roster), "2");
  assert.equal(
    matchPlayerId("Smith", [
      { id: "a", name: "Nick Smith" },
      { id: "b", name: "Jalen Smith" },
    ]),
    null,
  );
});

test("opponent points come from the opponent split, not the team's own points", () => {
  const parsed = parseTeamDefense({
    categories: [
      { name: "offensive", names: ["avgPoints", "avgAssists", "avgThreePointFieldGoalsMade", "avgTurnovers", "avgFieldGoalsAttempted", "avgFreeThrowsAttempted", "avgOffensiveRebounds"] },
      { name: "general", names: ["avgRebounds", "gamesPlayed"] },
      { name: "defensive", names: ["avgSteals"] },
    ],
    teams: [
      team("AAA", 110, 100, 45),
      team("BBB", 90, 120, 40),
    ],
  });
  assert.equal(parsed.byAbbr.AAA.stats.pts, 100);
  assert.equal(parsed.byAbbr.BBB.stats.pts, 120);
  assert.equal(parsed.byAbbr.AAA.ranks.pts, 1);
  assert.equal(parsed.byAbbr.BBB.ranks.pts, 2);
  assert.equal(parsed.byAbbr.BBB.ranks.reb, 1);
  assert.ok((parsed.byAbbr.AAA.stats.pace ?? 0) > 0);
  assert.ok((parsed.byAbbr.AAA.stats.drtg ?? 0) > 0);
});

test("game log parser keeps played lines and drops empty minutes", () => {
  const games = parseGameLog(
    {
      names: ["minutes", "points", "totalRebounds", "assists", "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "steals", "blocks", "turnovers"],
      events: {
        "1": { gameDate: "2026-12-16T04:00:00.000Z", atVs: "@", gameResult: "W", opponent: { abbreviation: "POR", displayName: "Portland Trail Blazers" }, team: { abbreviation: "DEN" } },
        "2": { gameDate: "2026-12-14T00:00:00.000Z", atVs: "vs", opponent: { abbreviation: "UTAH", displayName: "Utah Jazz" }, team: { abbreviation: "DEN" } },
      },
      seasonTypes: [
        {
          displayName: "2026-27 Regular Season",
          categories: [{ events: [{ eventId: "1", stats: ["34", "30", "5", "6", "1-3", "1", "0", "2"] }, { eventId: "2", stats: ["--", "--", "--", "--", "--", "--", "--", "--"] }] }],
        },
        { displayName: "2026-27 Preseason", categories: [{ events: [{ eventId: "9", stats: ["20", "15", "4", "3", "2-4", "0", "0", "1"] }] }] },
      ],
    },
    2027,
  );
  assert.equal(games.length, 3);
  const played = games.filter((row) => row.played && row.seasonType === "regular");
  assert.equal(played.length, 1);
  assert.equal(played[0].pts, 30);
  assert.equal(played[0].fg3m, 1);
  assert.equal(played[0].home, false);
  assert.equal(played[0].etDate, "2026-12-15");
});

test("default thresholds are the nearest round milestone", () => {
  assert.equal(milestoneFor("points", 26.4), 25);
  assert.equal(defaultLine("points", 26.4), 24.5);
  assert.equal(thresholdLabel(24.5), "25+");
  assert.equal(milestoneFor("points", 22.5), 20);
  assert.equal(milestoneFor("rebounds", 7.2), 8);
  assert.equal(milestoneFor("assists", 5.1), 6);
  assert.equal(milestoneFor("threes", 2.4), 2);
  assert.equal(thresholdLabel(25), "Over 25");
  assert.equal(milestoneFor("points", null), null);
});

test("estimated lines round to the nearest half and Out is the only hidden status", () => {
  assert.equal(estimateLine(25.4), 25.5);
  assert.equal(estimateLine(25.2), 25);
  assert.equal(estimateLine(null), null);
  assert.equal(isOut("Out"), true);
  assert.equal(isOut("Out For Season"), true);
  assert.equal(isOut("Questionable"), false);
  assert.equal(isOut(null), false);
});

test("the paywall stays off unless PAYWALL_ENABLED is turned on", () => {
  const previous = process.env.PAYWALL_ENABLED;
  delete process.env.PAYWALL_ENABLED;
  assert.equal(paywallEnabled(), false);
  for (const value of ["true", "1", "on", "yes", " TRUE "]) {
    process.env.PAYWALL_ENABLED = value;
    assert.equal(paywallEnabled(), true);
  }
  process.env.PAYWALL_ENABLED = "false";
  assert.equal(paywallEnabled(), false);
  if (previous === undefined) delete process.env.PAYWALL_ENABLED;
  else process.env.PAYWALL_ENABLED = previous;
});

test("free viewers keep points and lose every other counting stat", () => {
  assert.equal(marketIsFree("points"), true);
  assert.equal(marketIsFree("rebounds"), false);
  assert.equal(marketIsFree("pra"), false);
  const locked = lockGame(game({ id: "1", date: "2026-12-15T02:00:00Z", etDate: "2026-12-14", pts: 28, reb: 11, ast: 9 }));
  assert.equal(locked.pts, 28);
  assert.equal(locked.reb, null);
  assert.equal(locked.ast, null);
  assert.equal(locked.fg3m, null);
  assert.equal(locked.stl, null);
  assert.equal(locked.blk, null);
  assert.equal(locked.tov, null);
  const defense = lockDefense({
    abbr: "BOS",
    name: "Boston",
    gp: 20,
    teamsRanked: 30,
    stats: { pts: 110, reb: 44, ast: 25, fg3m: 12, tovForced: 14, oppStl: 7, oppFga: 88, pra: 179, pr: 154, pa: 135, ra: 69, pace: 100, drtg: 112 },
    ranks: { pts: 4, reb: 8, ast: 9, fg3m: 10, tovForced: 11, oppStl: 12, oppFga: 13, pra: 14, pr: 15, pa: 16, ra: 17, pace: 18, drtg: 19 },
  });
  assert.equal(defense.stats.pts, 110);
  assert.equal(defense.ranks.pts, 4);
  assert.equal(defense.stats.reb, null);
  assert.equal(defense.stats.pra, null);
  const summary = summarize([locked], "rebounds", 8.5, "over", { venue: "all", minMinutes: 0, rest: "all" }, "2026-27", "OPP");
  assert.equal(summary.l10.games, 0);
});

test("a free-plan odds request stays on one region of free books", () => {
  const free = oddsBookmakers(false).split(",");
  assert.equal(free.includes("fanatics"), false);
  assert.equal(free.includes("williamhill_us"), false);
  assert.equal(free.includes("draftkings"), true);
  assert.ok(free.length <= 10);
  assert.ok(oddsBookmakers(true).split(",").length <= 10);
  assert.equal(oddsBookmakers(true).startsWith("fanatics"), true);
});

function team(abbr: string, ownPts: number, oppPts: number, oppReb: number) {
  return {
    team: { abbreviation: abbr, displayName: abbr },
    categories: [
      { name: "offensive", displayName: "Own Offensive", values: [ownPts, 25, 12, 14, 85, 22, 10] },
      { name: "offensive", displayName: "Opponent Offensive", values: [oppPts, 20, 11, 15, 88, 20, 9] },
      { name: "general", displayName: "Own General", values: [42, 20] },
      { name: "general", displayName: "Opponent General", values: [oppReb, 20] },
      { name: "defensive", displayName: "Opponent Defensive", values: [7] },
    ],
  };
}
