import { parseGameLog } from "../lib/parse.ts";
import { canonAbbr } from "../lib/names.ts";
import type { ClientGame } from "../lib/types.ts";

const PLAYERS = [
  { query: "Nikola Jokic", bref: "jokicni01" },
  { query: "Shai Gilgeous-Alexander", bref: "gilgesh01" },
  { query: "Anthony Edwards", bref: "edwaran01" },
  { query: "Jalen Brunson", bref: "brunsja01" },
  { query: "Jayson Tatum", bref: "tatumja01" },
];

type BrefGame = {
  date: string;
  opp: string;
  pts: number;
  reb: number;
  ast: number;
  fg3: number;
  stl: number;
  blk: number;
  tov: number;
  minutes: number | null;
};

async function main() {
  const report: { ok?: boolean }[] = [];
  for (const player of PLAYERS) {
    const row = await checkPlayer(player.query, player.bref);
    report.push(row);
    console.log(JSON.stringify(row, null, 2));
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
  const failed = report.filter((row) => row.ok === false);
  console.log(`\nACCURACY ${report.length - failed.length}/${report.length} players matched on overlapping played games.`);
  if (failed.length) process.exitCode = 1;
}

main();

async function checkPlayer(query: string, bref: string) {
  const search = await fetch(
    `https://site.web.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(query)}&limit=5&type=player`,
    { headers: { "user-agent": "Mozilla/5.0" } },
  ).then((response) => response.json() as Promise<{ items?: { id: string; displayName: string; league?: string }[] }>);
  const hit = (search.items ?? []).find((item) => item.league === "nba");
  if (!hit) return { player: query, ok: false, error: "ESPN search missed this player" };
  const logResponse = await fetch(
    `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${hit.id}/gamelog?season=2027`,
    { headers: { "user-agent": "Mozilla/5.0" } },
  );
  if (!logResponse.ok) return { player: query, ok: false, error: `ESPN gamelog ${logResponse.status}` };
  const espnGames = parseGameLog(await logResponse.json(), 2027).filter(
    (game) => game.played && game.seasonType === "regular",
  );
  const brefResponse = await fetch(`https://www.basketball-reference.com/players/${bref[0]}/${bref}/gamelog/2027`, {
    headers: {
      "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      accept: "text/html",
    },
  });
  if (!brefResponse.ok) return { player: hit.displayName, espnId: hit.id, ok: false, error: `Basketball-Reference ${brefResponse.status}` };
  const brefGames = parseBref(await brefResponse.text());
  const comparisons = compare(espnGames, brefGames);
  return {
    player: hit.displayName,
    espnId: hit.id,
    bref,
    ok: comparisons.mismatches.length === 0 && comparisons.matched === espnGames.length && comparisons.matched === brefGames.length,
    espnPlayed: espnGames.length,
    brefPlayed: brefGames.length,
    ...comparisons,
  };
}

function compare(espnGames: ClientGame[], brefGames: BrefGame[]) {
  const mismatches: string[] = [];
  let matched = 0;
  const used = new Set<number>();
  for (const game of espnGames) {
    const index = brefGames.findIndex((row, rowIndex) => {
      if (used.has(rowIndex)) return false;
      if (canonAbbr(row.opp) !== canonAbbr(game.oppAbbr)) return false;
      return row.date === game.etDate || row.date === game.date.slice(0, 10);
    });
    if (index < 0) {
      mismatches.push(`ESPN ${game.etDate} ${game.oppAbbr} ${game.pts} pts has no Basketball-Reference row`);
      continue;
    }
    used.add(index);
    matched += 1;
    const other = brefGames[index];
    const pairs: [string, number | null, number][] = [
      ["pts", game.pts, other.pts],
      ["reb", game.reb, other.reb],
      ["ast", game.ast, other.ast],
      ["fg3", game.fg3m, other.fg3],
      ["stl", game.stl, other.stl],
      ["blk", game.blk, other.blk],
      ["tov", game.tov, other.tov],
    ];
    for (const [label, left, right] of pairs) {
      if (left !== right) mismatches.push(`${game.etDate} ${game.oppAbbr} ${label} ESPN ${left} vs BRef ${right}`);
    }
  }
  for (const [index, row] of brefGames.entries()) {
    if (!used.has(index)) mismatches.push(`BRef ${row.date} ${row.opp} ${row.pts} pts has no ESPN row`);
  }
  const espnOrder = [...espnGames].sort((a, b) => (a.date < b.date ? 1 : -1));
  const brefOrder = [...brefGames].sort((a, b) => (a.date < b.date ? 1 : -1));
  return {
    matched,
    mismatches: mismatches.slice(0, 12),
    mismatchCount: mismatches.length,
    l5: {
      espn: window(espnOrder.map((game) => game.pts), 5),
      bref: window(brefOrder.map((game) => game.pts), 5),
    },
    l10: {
      espn: window(espnOrder.map((game) => game.pts), 10),
      bref: window(brefOrder.map((game) => game.pts), 10),
    },
    l5Rebounds: {
      espn: window(espnOrder.map((game) => game.reb), 5),
      bref: window(brefOrder.map((game) => game.reb), 5),
    },
    l10Assists: {
      espn: window(espnOrder.map((game) => game.ast), 10),
      bref: window(brefOrder.map((game) => game.ast), 10),
    },
  };
}

function window(values: Array<number | null>, count: number) {
  const nums = values.filter((value): value is number => value != null).slice(0, count);
  const line = 0;
  return {
    values: nums,
    games: nums.length,
    sum: nums.reduce((sum, value) => sum + value, 0),
    overSampleLine: line,
  };
}

function parseBref(html: string): BrefGame[] {
  const table = html.match(/<table[^>]*id="player_game_log_reg"[\s\S]*?<\/table>/i);
  if (!table) return [];
  const games: BrefGame[] = [];
  for (const row of table[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)];
    const stats = new Map<string, { text: string; csk: string }>();
    for (const cell of cells) {
      const stat = cell[1].match(/data-stat="([^"]+)"/);
      if (!stat) continue;
      const csk = cell[1].match(/csk="([^"]*)"/);
      stats.set(stat[1], { text: cell[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), csk: csk?.[1] ?? "" });
    }
    if (stats.size === 0) continue;
    const reason = stats.get("reason")?.text ?? "";
    if (/did not play|inactive|not with team|rest/i.test(reason)) continue;
    const pts = number(stats.get("pts")?.text);
    if (pts == null) continue;
    const date = (stats.get("date")?.csk || stats.get("date")?.text || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    games.push({
      date,
      opp: stats.get("opp_name_abbr")?.text ?? "",
      pts,
      reb: number(stats.get("trb")?.text) ?? -1,
      ast: number(stats.get("ast")?.text) ?? -1,
      fg3: number(stats.get("fg3")?.text) ?? -1,
      stl: number(stats.get("stl")?.text) ?? -1,
      blk: number(stats.get("blk")?.text) ?? -1,
      tov: number(stats.get("tov")?.text) ?? -1,
      minutes: minutes(stats.get("mp")?.text),
    });
  }
  return games;
}

function number(value: string | undefined): number | null {
  if (!value || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function minutes(value: string | undefined): number | null {
  if (!value || !value.includes(":")) return number(value);
  const [mm, ss] = value.split(":");
  const minutesPart = Number(mm);
  const seconds = Number(ss);
  if (!Number.isFinite(minutesPart)) return null;
  return minutesPart + (Number.isFinite(seconds) ? seconds / 60 : 0);
}
