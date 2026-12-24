"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { HitCell } from "@/components/HitCell";
import { ThresholdControl } from "@/components/ThresholdControl";
import { injuryClass, rankTone } from "@/lib/display";
import type { RateWindow } from "@/lib/hitrates";
import { formatAmerican, formatEtStamp, formatNumber, formatTip } from "@/lib/names";
import {
  NFL_DEFENSE_FOR_MARKET,
  NFL_MARKET_LABEL,
  NFL_MARKETS,
  isNflMarket,
  nflWindow,
  type NflBoardResponse,
  type NflBoardRow,
  type NflLogGame,
  type NflMarket,
  type NflPostedLine,
  type NflWindow,
} from "@/lib/nfl";

const NFL_SHORT: Record<NflMarket, string> = {
  pass_yds: "Pass yds",
  pass_tds: "Pass TD",
  pass_cmp: "Comp",
  pass_att: "Pass att",
  rush_yds: "Rush yds",
  rush_att: "Rush att",
  rec_yds: "Rec yds",
  receptions: "Rec",
  rush_rec_yds: "Rush+Rec",
  anytime_td: "Anytime TD",
};

const SORTS = [
  ["l10", "L10"],
  ["l5", "L5"],
  ["season", "Season"],
  ["h2h", "H2H"],
] as const;
type SortKey = (typeof SORTS)[number][0];

type Summary = { l5: NflWindow; l10: NflWindow; season: NflWindow; h2h: NflWindow; h2hLast: NflWindow };

function asRate(window: NflWindow | undefined): RateWindow | null {
  if (!window) return null;
  return { hits: window.hits, misses: window.games - window.hits - window.pushes, pushes: window.pushes, games: window.games, pct: window.pct, average: window.average };
}

function regular(row: NflBoardRow, season: number): NflLogGame[] {
  return (row.log.find((l) => l.season === season)?.games ?? []).filter((g) => g.seasonType === "regular");
}

function previousRegular(row: NflBoardRow, season: number): NflLogGame[] {
  return (row.log.find((l) => l.season === season - 1)?.games ?? []).filter((g) => g.seasonType === "regular");
}

function estimate(row: NflBoardRow, market: NflMarket, season: number): number | null {
  const games = regular(row, season);
  const blank = nflWindow(games, market, null, 10);
  const avg = blank.average ?? nflWindow(games, market, null, null).average;
  if (avg == null) return null;
  if (market === "anytime_td") return 0.5;
  return Math.max(0.5, Math.round(avg) - 0.5);
}

export function NflBoard({
  date,
  gameParam,
  marketParam,
  onQuery,
  open,
}: {
  date: string;
  gameParam: string;
  marketParam: string;
  onQuery: (next: Record<string, string>) => void;
  open: boolean;
}) {
  const market: NflMarket = isNflMarket(marketParam) ? marketParam : "rec_yds";
  const [board, setBoard] = useState<NflBoardResponse | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>("l10");
  const [query, setQuery] = useState("");
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const orderRef = useRef<{ key: string; ids: string[] }>({ key: "", ids: [] });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setBoard(null);
    setLocked(false);
    setOverrides({});
    setExpanded(null);
    fetch(`/api/nfl?date=${date}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (body?.locked) {
          setLocked(true);
          return;
        }
        if (!response.ok) throw new Error(body.error || "The NFL board could not be loaded.");
        setBoard(body as NflBoardResponse);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "The NFL board could not be loaded.");
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [date]);

  const allGames = gameParam === "" || gameParam === "all";
  const season = board?.season ?? 2026;

  const computed = useMemo(() => {
    if (!board) return [];
    const needle = query.trim().toLowerCase();
    return board.rows
      .filter((row) => allGames || row.gameId === gameParam)
      .filter((row) => !needle || row.name.toLowerCase().includes(needle))
      .map((row) => {
        const posted: NflPostedLine | undefined = row.lines[market];
        const key = `${row.id}:${market}`;
        const overridden = key in overrides;
        const line = overridden ? overrides[key] : posted ? posted.line : estimate(row, market, season);
        const reg = regular(row, season);
        const summary: Summary = {
          l5: nflWindow(reg, market, line, 5),
          l10: nflWindow(reg, market, line, 10),
          season: nflWindow(reg, market, line, null),
          h2h: nflWindow(reg.filter((g) => g.oppAbbr === row.opponentAbbr), market, line, null),
          h2hLast: nflWindow(previousRegular(row, season).filter((g) => g.oppAbbr === row.opponentAbbr), market, line, null),
        };
        const avg = nflWindow(reg, market, null, 10).average ?? nflWindow(reg, market, null, null).average;
        return { row, posted, line, overridden, summary, avg, reg, played: reg.length };
      })
      // Only players with a posted line in this market, so a market never lists players books did not price.
      .filter((item) => item.posted != null);
  }, [board, allGames, gameParam, market, overrides, query, season]);

  const sorted = [...computed].sort((a, b) => {
    const aw = a.summary[sortKey];
    const bw = b.summary[sortKey];
    const minGames = sortKey === "h2h" ? 1 : sortKey === "l5" ? 3 : 5;
    const aReady = aw.pct != null && aw.games >= minGames;
    const bReady = bw.pct != null && bw.games >= minGames;
    if (aReady !== bReady) return aReady ? -1 : 1;
    if (aw.pct == null && bw.pct == null) return a.row.name.localeCompare(b.row.name);
    if (aw.pct == null) return 1;
    if (bw.pct == null) return -1;
    if (bw.pct !== aw.pct) return bw.pct - aw.pct;
    if (bw.games !== aw.games) return bw.games - aw.games;
    return a.row.name.localeCompare(b.row.name);
  });
  const orderKey = `${date}|${market}|${sortKey}|${gameParam}|${query}|${board?.updatedAt ?? ""}`;
  if (orderRef.current.key !== orderKey) orderRef.current = { key: orderKey, ids: sorted.map((item) => item.row.id) };
  const rows = [...sorted].sort((a, b) => {
    const ia = orderRef.current.ids.indexOf(a.row.id);
    const ib = orderRef.current.ids.indexOf(b.row.id);
    return (ia === -1 ? 9999 : ia) - (ib === -1 ? 9999 : ib);
  });

  const defenseFor = (row: NflBoardRow) => {
    const team = board ? Object.values(board.defense).find((t) => t.abbr === row.opponentAbbr) : undefined;
    const def = NFL_DEFENSE_FOR_MARKET[market];
    const rank = team?.ranks[def.key] ?? null;
    return { team, def, rank };
  };

  if (!open || locked) {
    return (
      <section className="card">
        <h2>NFL is a Pro sport</h2>
        <p className="note">Free includes NBA points only. NFL player props are on Pro, $9.99 a month.</p>
        <p><Link href="/pricing">See Pro</Link> · <Link href="/account">Account</Link></p>
      </section>
    );
  }

  return (
    <>
      {loading ? <p className="pad">Loading NFL games and props…</p> : null}
      {error ? <p className="banner bad">{error}</p> : null}
      {board ? (
        <>
          <div className="scroller" aria-label="NFL games">
            <button type="button" className={`chip ${allGames ? "on" : ""}`} onClick={() => onQuery({ game: "all" })}>
              All games
            </button>
            {board.games.map((game) => (
              <button
                key={game.id}
                type="button"
                className={`chip ${!allGames && gameParam === game.id ? "on" : ""}`}
                onClick={() => onQuery({ game: game.id })}
              >
                {game.away.abbr} @ {game.home.abbr}
                <span className="sub">{game.state === "pre" ? `${formatTip(game.kickoff)} ET` : game.status}</span>
              </button>
            ))}
          </div>
          {board.games.length === 0 ? <p className="banner">No NFL games on this date.</p> : null}
          {board.lines.error ? <p className="banner warn">{board.lines.error}</p> : null}
          {!board.lines.configured ? <p className="banner warn">No odds feed is configured, so thresholds are estimated benchmarks.</p> : null}

          {board.games.length > 0 ? (
            <>
              <div className="scroller" aria-label="NFL stats">
                {NFL_MARKETS.map((key) => (
                  <button key={key} type="button" className={`pill ${market === key ? "on" : ""}`} onClick={() => onQuery({ market: key })}>
                    {NFL_SHORT[key]}
                  </button>
                ))}
              </div>
              <div className="scroller" aria-label="Hit-rate sort">
                {SORTS.map(([key, label]) => (
                  <button key={key} type="button" className={`chip ${sortKey === key ? "on" : ""}`} onClick={() => setSortKey(key)}>
                    Top {label}
                  </button>
                ))}
                <input
                  aria-label="Filter NFL players"
                  placeholder="Filter players"
                  className="nfl-filter"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <p className="legend">
                {market === "anytime_td" ? "Anytime TD is scored as over 0.5 touchdowns (rushing + receiving)." : "Overs only."}
                {" "}L5, L10, and Season use {season} regular-season games. H2H adds last season&apos;s meetings.
                {board.week ? ` Week ${board.week}.` : ""}
                {board.hiddenOut > 0 ? ` ${board.hiddenOut} Out/IR hidden.` : ""}
                {" "}Top {SORTS.find(([key]) => key === sortKey)?.[1]}. Tap a player for the game log.
              </p>

              <div className="rate-cards">
                {rows.length === 0 ? <p className="pad">No posted NFL props for this market and selection.</p> : null}
                {rows.map((item) => {
                  const { row, posted, line, overridden, summary, avg } = item;
                  const { team, def, rank } = defenseFor(row);
                  const isOpen = expanded === row.id;
                  return (
                    <article className="rate-card" key={row.id}>
                      <button type="button" className="rate-card-open nfl-open" onClick={() => setExpanded(isOpen ? null : row.id)}>
                        <b>{row.name}</b>
                        {row.injury ? <span className={`badge ${injuryClass(row.injury.status)}`}>{row.injury.status}</span> : null}
                        <span className="sub">{row.teamAbbr}{row.pos ? ` · ${row.pos}` : ""} · {row.home ? "vs" : "@"} {row.opponentAbbr} · {formatTip(row.kickoff)} ET</span>
                      </button>
                      {market === "anytime_td" ? (
                        <div className="threshold-value nfl-td"><b>Anytime TD</b><span>0.5</span></div>
                      ) : (
                        <ThresholdControl
                          line={line}
                          name={row.name}
                          emptyLabel="No line"
                          onChange={(next) => setOverrides((current) => ({ ...current, [`${row.id}:${market}`]: next }))}
                        />
                      )}
                      <LineTag posted={posted} overridden={overridden} />
                      <div className="rate-primary">
                        <span><i>L5</i><HitCell window={asRate(summary.l5)} /></span>
                        <span><i>L10</i><HitCell window={asRate(summary.l10)} /></span>
                        <span><i>Season</i><HitCell window={asRate(summary.season)} /></span>
                      </div>
                      <div className="rate-secondary">
                        <span><i>H2H {season}</i><HitCell window={asRate(summary.h2h)} /></span>
                        <span><i>H2H {season - 1}</i><HitCell window={asRate(summary.h2hLast)} /></span>
                        <span className="note">Avg {formatNumber(avg)} · Opp {rank ?? "—"}</span>
                      </div>
                      {isOpen ? <GameLog item={item} market={market} defLabel={def.label} defValue={team?.stats[def.key] ?? null} rank={rank} ranked={team?.teamsRanked ?? 0} season={season} /> : null}
                    </article>
                  );
                })}
              </div>

              <div className="table-wrap rate-table">
                <table>
                  <thead>
                    <tr>
                      <th className="player">Player</th>
                      <th>Opp</th>
                      <th>{market === "anytime_td" ? "Prop" : "Threshold"}</th>
                      <th>Avg L10</th>
                      <th>L5</th>
                      <th>L10</th>
                      <th>Season</th>
                      <th>H2H {season}</th>
                      <th>H2H {season - 1}</th>
                      <th>Opp rk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr><td className="player" colSpan={10}>No posted NFL props for this market and selection.</td></tr>
                    ) : null}
                    {rows.map((item) => {
                      const { row, posted, line, overridden, summary, avg } = item;
                      const { team, def, rank } = defenseFor(row);
                      const isOpen = expanded === row.id;
                      return [
                        <tr key={row.id}>
                          <td className="player">
                            <button type="button" className="nfl-link" onClick={() => setExpanded(isOpen ? null : row.id)}>{row.name}</button>
                            {row.injury ? <span className={`badge ${injuryClass(row.injury.status)}`}>{row.injury.status}</span> : null}
                            <span className="sub">{row.teamAbbr}{row.pos ? ` · ${row.pos}` : ""} · {formatTip(row.kickoff)} ET</span>
                          </td>
                          <td>{row.home ? "vs" : "@"} {row.opponentAbbr}</td>
                          <td>
                            {market === "anytime_td" ? (
                              <div className="threshold-value"><b>Anytime TD</b><span>over 0.5</span></div>
                            ) : (
                              <ThresholdControl
                                line={line}
                                name={row.name}
                                emptyLabel="No line"
                                onChange={(next) => setOverrides((current) => ({ ...current, [`${row.id}:${market}`]: next }))}
                              />
                            )}
                            <LineTag posted={posted} overridden={overridden} />
                          </td>
                          <td className="num">{formatNumber(avg)}</td>
                          <td><HitCell window={asRate(summary.l5)} /></td>
                          <td><HitCell window={asRate(summary.l10)} /></td>
                          <td><HitCell window={asRate(summary.season)} /></td>
                          <td><HitCell window={asRate(summary.h2h)} /></td>
                          <td><HitCell window={asRate(summary.h2hLast)} /></td>
                          <td>
                            <span className={`hit ${rankTone(rank, team?.teamsRanked ?? 0, "over")}`} title={team ? `${def.label}: ${formatNumber(team.stats[def.key])}. Rank ${rank ?? "—"} of ${team.teamsRanked}, 1 = fewest.` : "Opponent total unavailable"}>
                              <b>{rank ?? "—"}</b>
                            </span>
                          </td>
                        </tr>,
                        isOpen ? (
                          <tr key={`${row.id}-log`} className="nfl-log-row">
                            <td colSpan={10}>
                              <GameLog item={item} market={market} defLabel={def.label} defValue={team?.stats[def.key] ?? null} rank={rank} ranked={team?.teamsRanked ?? 0} season={season} />
                            </td>
                          </tr>
                        ) : null,
                      ];
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}

          <p className="sources">
            <span>ESPN NFL scoreboard: {formatEtStamp(board.sources.scoreboard)} ET</span>
            <span>ESPN NFL injury report: {formatEtStamp(board.sources.injuries)} ET</span>
            <span>ESPN NFL team opponent splits: {formatEtStamp(board.sources.defense)} ET</span>
            <span>
              {board.lines.configured && !board.lines.error
                ? `Lines from ${board.lines.provider}${board.lines.books.length ? ` (${board.lines.books.join(", ")})` : ""}, Fanatics first${board.lines.fanaticsSeen ? "" : "; no Fanatics NFL props were posted"}. Rows marked Est. are estimated benchmarks.`
                : "Hit rates use ESPN game logs."}
            </span>
            <span>{board.defenseNote}</span>
          </p>
        </>
      ) : null}
    </>
  );
}

function LineTag({ posted, overridden }: { posted: NflPostedLine | undefined; overridden: boolean }) {
  if (overridden) {
    return <span className="line-tag custom" title={posted ? `line was ${posted.label} ${posted.line}` : undefined}>Custom</span>;
  }
  if (posted) {
    const price = posted.overPrice == null ? "" : ` · ${posted.line === 0.5 && posted.overPrice > 0 ? "" : "O "}${formatAmerican(posted.overPrice)}`;
    return <span className={`line-tag book${posted.fallback ? " fallback" : ""}`}>{posted.label}{price}</span>;
  }
  return <span className="line-tag estimated" title="benchmark, not a sportsbook line">Est.</span>;
}

function GameLog({
  item,
  market,
  defLabel,
  defValue,
  rank,
  ranked,
  season,
}: {
  item: { row: NflBoardRow; line: number | null; reg: NflLogGame[] };
  market: NflMarket;
  defLabel: string;
  defValue: number | null;
  rank: number | null;
  ranked: number;
  season: number;
}) {
  const { row, line } = item;
  const prev = previousRegular(row, season);
  const games = [...item.reg, ...prev.filter((g) => g.oppAbbr === row.opponentAbbr)];
  return (
    <div className="nfl-log">
      {row.injury ? <p className="note">{row.name}: {row.injury.status}{row.injury.detail ? ` · ${row.injury.detail}` : ""}</p> : null}
      <p className="note">
        {row.opponentAbbr} defense: {defLabel} {formatNumber(defValue)}, rank {rank ?? "—"} of {ranked || "—"} (1 = fewest allowed).
      </p>
      {row.logError ? <p className="note">{row.logError}</p> : null}
      <div className="nfl-log-scroll">
        <table className="nfl-log-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Wk</th>
              <th>Opp</th>
              <th>{NFL_MARKET_LABEL[market]}</th>
              <th>{line == null ? "Result" : `Over ${line}`}</th>
            </tr>
          </thead>
          <tbody>
            {games.length === 0 ? <tr><td colSpan={5}>No games in the ESPN log.</td></tr> : null}
            {games.map((g) => {
              const v = g.stats[market];
              const hit = v == null || line == null ? null : Math.abs(v - line) < 1e-9 ? "push" : v > line ? "over" : "under";
              return (
                <tr key={`${g.season}-${g.id}`}>
                  <td>{g.etDate.slice(5).replace("-", "/")}{g.season !== season ? `/${String(g.season).slice(2)}` : ""}</td>
                  <td>{g.week ?? "—"}</td>
                  <td>{g.home ? "vs" : "@"} {g.oppAbbr}</td>
                  <td className="num">{market === "anytime_td" ? (v == null ? "—" : v > 0 ? "TD" : "No TD") : formatNumber(v, 0)}</td>
                  <td className={hit === "over" ? "nfl-hit" : hit === "under" ? "nfl-miss" : ""}>{hit === "over" ? "Over" : hit === "under" ? "Under" : hit === "push" ? "Push" : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="note">{season} regular season, newest first. {season - 1} rows are last season&apos;s meetings with {row.opponentAbbr}.</p>
    </div>
  );
}
