"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { HitCell } from "@/components/HitCell";
import { MatchupXRay } from "@/components/MatchupXRay";
import { NflBoard } from "@/components/NflBoard";
import { ProSport } from "@/components/ProSport";
import { ThresholdControl } from "@/components/ThresholdControl";
import { UpgradePrompt } from "@/components/UpgradePrompt";
import { defaultLine } from "@/lib/benchmark";
import type { LinesResponse, PostedLine } from "@/lib/lines";
import { lineSource } from "@/lib/linesource";
import { injuryClass, rankTone, shiftDate } from "@/lib/display";
import { isOut } from "@/lib/estimate";
import { summarize, type HitSummary, type VenueFilter } from "@/lib/hitrates";
import { isMarketKey, MARKET_KEYS, MARKET_SHORT } from "@/lib/markets";
import { etDateString, formatEtStamp, formatNumber, formatTip, sameTeam } from "@/lib/names";
import { defenseForMarket } from "@/lib/parse";
import { SPORTS, sportById } from "@/lib/sports";
import type { LogBundle, MarketKey, SearchHit, SlatePlayer, SlateResponse } from "@/lib/types";

const SORTS = [
  ["l10", "L10"],
  ["l5", "L5"],
  ["l20", "L20"],
  ["season", "Season"],
  ["h2h", "H2H"],
] as const;

type SortKey = (typeof SORTS)[number][0];

export function Board() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const date = params.get("date") || etDateString();
  const sportParam = params.get("sport");
  const explicitSport = sportParam ? sportById(sportParam) : null;
  const [autoSport, setAutoSport] = useState<"nba" | "nfl" | null>(null);
  const [counts, setCounts] = useState<{ nba: number | null; nfl: number | null } | null>(null);
  const sport = explicitSport ?? sportById(autoSport ?? "nba") ?? sportById("nba")!;
  const marketParam = params.get("market") ?? "points";
  const market: MarketKey = isMarketKey(marketParam) ? marketParam : "points";
  const gameParam = params.get("game") ?? "";
  const viewParam = params.get("view") === "xray" ? "xray" : "board";
  const xraySide: "away" | "home" = params.get("side") === "home" ? "home" : "away";
  const [slate, setSlate] = useState<SlateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<Record<string, LogBundle>>({});
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [venue, setVenue] = useState<VenueFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("l10");
  const [open, setOpen] = useState(true);
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const [posted, setPosted] = useState<LinesResponse | null>(null);
  const logsRef = useRef(logs);
  logsRef.current = logs;
  const orderRef = useRef<{ key: string; ids: string[] }>({ key: "", ids: [] });

  function writeQuery(next: Record<string, string>) {
    const search = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(next)) {
      if (!value) search.delete(key);
      else search.set(key, value);
    }
    router.replace(`${pathname}?${search.toString()}`, { scroll: false });
  }

  useEffect(() => {
    const controller = new AbortController();
    setCounts(null);
    fetch(`/api/counts?date=${date}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { nba?: number | null; nfl?: number | null } | null) => {
        if (controller.signal.aborted || !body) return;
        const next = { nba: body.nba ?? null, nfl: body.nfl ?? null };
        setCounts(next);
        // With no sport chosen, open NFL on days the NFL plays and the NBA does not.
        if (!explicitSport) setAutoSport(next.nba === 0 && (next.nfl ?? 0) > 0 ? "nfl" : "nba");
      })
      .catch(() => undefined);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, explicitSport?.id]);

  useEffect(() => {
    if (sport.id !== "nba") {
      setLoading(false);
      setError(null);
      setSlate(null);
      setLogs({});
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setSlate(null);
    setLogs({});
    fetch(`/api/slate?date=${date}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "The slate could not be loaded.");
        setSlate(body as SlateResponse);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "The slate could not be loaded.");
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [date, sport.id]);

  const locked = market !== "points" && !open;
  const allGames = gameParam === "" || gameParam === "all";
  const selectedGameId = allGames ? "" : gameParam;

  const activePlayers = useMemo(() => {
    if (!slate) return [];
    return slate.players.filter((player) => {
      if (!allGames && player.gameId !== selectedGameId) return false;
      return !isOut(player.injury?.status);
    });
  }, [slate, allGames, selectedGameId]);

  const outCount = useMemo(() => {
    if (!slate) return 0;
    return slate.players.filter((player) => {
      if (!allGames && player.gameId !== selectedGameId) return false;
      return isOut(player.injury?.status);
    }).length;
  }, [slate, allGames, selectedGameId]);

  const visibleKey = activePlayers.map((player) => player.id).join(",");
  useEffect(() => {
    fetch("/api/auth/me")
      .then((response) => response.json())
      .then((body: { paywall?: boolean; account?: { pro?: boolean } | null }) => {
        setOpen(body.paywall !== true || Boolean(body.account?.pro));
      })
      .catch(() => setOpen(true));
  }, []);

  useEffect(() => {
    if (!slate || locked || viewParam === "xray") return;
    const wanted = activePlayers;
    const missing = wanted.filter((player) => !logsRef.current[player.id]);
    if (missing.length === 0) {
      setProgress({ done: wanted.length, total: wanted.length });
      return;
    }
    const controller = new AbortController();
    setProgress({ done: wanted.length - missing.length, total: wanted.length });
    (async () => {
      let done = wanted.length - missing.length;
      for (let index = 0; index < missing.length; index += 12) {
        if (controller.signal.aborted) return;
        const batch = missing.slice(index, index + 12);
        const search = new URLSearchParams({
          ids: batch.map((player) => player.id).join(","),
          opponents: batch.map((player) => player.opponentAbbr || "-").join(","),
          seasons: "both",
          season: String(slate.seasonEndYear),
        });
        let loaded = false;
        for (let attempt = 0; attempt < 3 && !loaded; attempt += 1) {
          try {
            const response = await fetch(`/api/logs?${search}`, { signal: controller.signal });
            if (response.status === 429) {
              await new Promise((resolve) => setTimeout(resolve, 1200));
              continue;
            }
            const body = await response.json();
            if (response.ok && Array.isArray(body.logs)) {
              setLogs((current) => {
                const next = { ...current };
                for (const row of body.logs as LogBundle[]) next[row.id] = row;
                return next;
              });
              loaded = true;
            } else break;
          } catch {
            if (controller.signal.aborted) return;
            break;
          }
        }
        if (loaded) done += batch.length;
        setProgress({ done, total: wanted.length });
      }
    })();
    return () => controller.abort();
    // visibleKey is the stable identity of the player list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slate, visibleKey, locked]);

  useEffect(() => {
    if (sport.id !== "nba") {
      setPosted(null);
      return;
    }
    const controller = new AbortController();
    setPosted(null);
    fetch(`/api/lines?date=${date}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!controller.signal.aborted) setPosted(response.ok ? (body as LinesResponse) : ({ configured: false, lines: {} } as unknown as LinesResponse));
      })
      .catch(() => {
        if (!controller.signal.aborted) setPosted({ configured: false, lines: {} } as unknown as LinesResponse);
      });
    return () => controller.abort();
  }, [date, sport.id]);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setHits([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(text)}`, { signal: controller.signal })
        .then((response) => response.json())
        .then((body: { hits?: SearchHit[] }) => setHits(body.hits ?? []))
        .catch(() => setHits([]));
    }, 200);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query]);

  function averageFor(player: SlatePlayer): number | null {
    const bundle = logs[player.id];
    if (!bundle || bundle.error) return null;
    const blank = summarize(bundle.games, market, null, "over", { venue, minMinutes: 0, rest: "all" }, slate?.season ?? "", player.opponentAbbr);
    return blank.l10.average ?? blank.season.average;
  }

  function postedFor(player: SlatePlayer): PostedLine | undefined {
    return posted?.lines?.[player.id]?.[market];
  }

  function lineFor(player: SlatePlayer): number | null {
    const key = `${player.id}:${market}`;
    if (key in overrides) return overrides[key];
    const real = postedFor(player);
    if (real) return real.line;
    return defaultLine(market, averageFor(player));
  }

  function sourceFor(player: SlatePlayer) {
    const key = `${player.id}:${market}`;
    return lineSource(postedFor(player), lineFor(player), key in overrides);
  }

  function summaryFor(player: SlatePlayer): HitSummary | null {
    const bundle = logs[player.id];
    if (!bundle) return null;
    if (bundle.error) return summarize([], market, null, "over", { venue, minMinutes: 0, rest: "all" }, slate?.season ?? "", player.opponentAbbr);
    return summarize(bundle.games, market, lineFor(player), "over", { venue, minMinutes: 0, rest: "all" }, slate?.season ?? "", player.opponentAbbr);
  }

  const logsReady = progress.total > 0 && progress.done >= progress.total;
  const needle = query.trim().toLowerCase();
  const sorted = activePlayers
    .filter((player) => !needle || player.name.toLowerCase().includes(needle))
    .map((player) => ({ player, summary: summaryFor(player), line: lineFor(player), source: sourceFor(player), average: averageFor(player), loaded: Boolean(logs[player.id]) }))
    .sort((a, b) => {
      if (!logsReady) return a.player.name.localeCompare(b.player.name);
      const aw = a.summary?.[sortKey];
      const bw = b.summary?.[sortKey];
      const minGames = sortKey === "h2h" ? 1 : sortKey === "l5" ? 3 : 5;
      const aReady = aw != null && aw.pct != null && aw.games >= minGames;
      const bReady = bw != null && bw.pct != null && bw.games >= minGames;
      if (aReady !== bReady) return aReady ? -1 : 1;
      const av = aw?.pct;
      const bv = bw?.pct;
      if (av == null && bv == null) return a.player.name.localeCompare(b.player.name);
      if (av == null) return 1;
      if (bv == null) return -1;
      if (bv !== av) return bv - av;
      const ag = aw?.games ?? 0;
      const bg = bw?.games ?? 0;
      if (bg !== ag) return bg - ag;
      return a.player.name.localeCompare(b.player.name);
    });
  const orderKey = `${date}|${market}|${posted?.updatedAt ?? ""}|${sortKey}|${venue}|${selectedGameId}|${needle}|${logsReady}|${visibleKey}`;
  if (logsReady && orderRef.current.key !== orderKey) {
    orderRef.current = { key: orderKey, ids: sorted.map((row) => `${row.player.gameId}:${row.player.id}`) };
  }
  const rows = logsReady && orderRef.current.key === orderKey
    ? [...sorted].sort((a, b) => {
        const ia = orderRef.current.ids.indexOf(`${a.player.gameId}:${a.player.id}`);
        const ib = orderRef.current.ids.indexOf(`${b.player.gameId}:${b.player.id}`);
        return (ia === -1 ? 9999 : ia) - (ib === -1 ? 9999 : ib);
      })
    : sorted;

  return (
    <main className="shell">
      <header className="top">
        <div className="brand">
          <div className="mark" aria-hidden="true"><span /></div>
          <div>
            <h1>SHARPSLIPS</h1>
            <p>Over hit rates from real game logs · times in Eastern</p>
            <p className="sub"><Link href="/pricing">Pricing</Link> · <Link href="/account">Account</Link></p>
          </div>
        </div>
        <div className="tools">
          {sport.id === "nba" ? <div className="search">
            <input
              aria-label="Search players"
              placeholder="Search a player"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query.trim().length >= 2 ? (
              <div className="results">
                {hits.length === 0 ? <div className="pad">No matching NBA players.</div> : null}
                {hits.map((hit) => (
                  <Link key={hit.id} href={`/player/${hit.id}?date=${date}&market=${market}`}>
                    {hit.name}
                    <span className="sub">{[hit.team, hit.pos].filter(Boolean).join(" · ")}</span>
                  </Link>
                ))}
              </div>
            ) : null}
          </div> : null}
          <div className="datebox">
            <button type="button" aria-label="Previous date" onClick={() => writeQuery({ date: shiftDate(date, -1), game: "" })}>‹</button>
            <input type="date" value={date} min="2026-10-20" max="2027-06-30" onChange={(event) => writeQuery({ date: event.target.value, game: "" })} />
            <button type="button" aria-label="Next date" onClick={() => writeQuery({ date: shiftDate(date, 1), game: "" })}>›</button>
          </div>
        </div>
      </header>

      <div className="scroller" aria-label="Sports">
        {SPORTS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`pill ${sport.id === item.id ? "on" : ""}`}
            onClick={() => writeQuery({ sport: item.id, game: "", market: "", view: "", side: "" })}
          >
            {item.label}
            {item.id === "nba" && counts?.nba != null ? <span className="count">{counts.nba}</span> : null}
            {item.id === "nfl" && counts?.nfl != null ? <span className="count">{counts.nfl}</span> : null}
            {item.tier === "pro" && !open ? " · Pro" : ""}
          </button>
        ))}
      </div>
      {sport.id === "nfl" ? (
        <NflBoard date={date} gameParam={gameParam} marketParam={params.get("market") ?? ""} onQuery={writeQuery} open={open} />
      ) : sport.id !== "nba" ? (
        <ProSport sport={sport.id} date={date} />
      ) : null}

      {sport.id === "nba" && loading ? <p className="pad">Loading today’s games…</p> : null}
      {sport.id === "nba" && error ? <p className="banner bad">{error}</p> : null}

      {sport.id === "nba" && slate ? (
        <>
          <div className="scroller xray-mode-bar" aria-label="NBA view">
            <button
              type="button"
              className={`pill ${viewParam === "board" ? "on" : ""}`}
              onClick={() => writeQuery({ view: "", side: "" })}
            >
              Prop Board
            </button>
            <button
              type="button"
              className={`pill xray-tab-pill ${viewParam === "xray" ? "on" : ""}`}
              onClick={() => writeQuery({ view: "xray", game: selectedGameId || slate.games[0]?.id || "" })}
            >
              Matchup X-Ray
            </button>
          </div>
          {viewParam === "xray" ? (
            <MatchupXRay
              date={date}
              games={slate.games}
              selectedGameId={selectedGameId || slate.games[0]?.id || ""}
              side={xraySide}
              onSelectGame={(gameId) => writeQuery({ view: "xray", game: gameId })}
              onSelectSide={(nextSide) => writeQuery({ view: "xray", side: nextSide })}
            />
          ) : (
            <>
          <div className="scroller" aria-label="Games">
            <button type="button" className={`chip ${allGames ? "on" : ""}`} onClick={() => writeQuery({ game: "all" })}>
              All games
            </button>
            {slate.games.map((game) => (
              <button
                key={game.id}
                type="button"
                className={`chip ${!allGames && selectedGameId === game.id ? "on" : ""}`}
                onClick={() => writeQuery({ game: game.id })}
              >
                {game.away.abbr} @ {game.home.abbr}
                <span className="sub">{formatTip(game.tip)} ET</span>
              </button>
            ))}
          </div>
          {slate.games.length === 0 ? <p className="banner">No NBA games on this date.</p> : null}

          <div className="scroller" aria-label="Stats">
            {MARKET_KEYS.map((key) => (
              <button key={key} type="button" className={`pill ${market === key ? "on" : ""}`} onClick={() => writeQuery({ market: key })}>
                {MARKET_SHORT[key]}{key !== "points" && !open ? " · Pro" : ""}
              </button>
            ))}
          </div>

          {locked ? <UpgradePrompt market={market} /> : <>
            <div className="scroller" aria-label="Hit-rate sort">
              {SORTS.map(([key, label]) => (
                <button key={key} type="button" className={`chip ${sortKey === key ? "on" : ""}`} onClick={() => setSortKey(key)}>
                  Top {label}
                </button>
              ))}
              {(["all", "home", "away"] as VenueFilter[]).map((item) => (
                <button key={item} type="button" className={`chip ${venue === item ? "on" : ""}`} onClick={() => setVenue(item)}>
                  {item === "all" ? "Home and away" : item === "home" ? "Home" : "Away"}
                </button>
              ))}
            </div>
            <p className="legend">
              Overs only. 5+ means 5 or more. A whole number is an over, and an exact match is a push.
              {outCount > 0 ? ` ${outCount} Out hidden.` : ""}
              {progress.total > 0 && !logsReady ? ` Logs ${Math.min(progress.done, progress.total)}/${progress.total}.` : ""}
              {logsReady ? ` Top ${SORTS.find(([key]) => key === sortKey)?.[1]}.` : ""}
            </p>

            <div className="rate-cards">
              {rows.length === 0 ? <p className="pad">{emptyRosterMessage(slate, allGames, selectedGameId, activePlayers.length)}</p> : null}
              {rows.map(({ player, summary, line, source, average, loaded }) => (
                <RateCard
                  key={`${player.gameId}-${player.id}`}
                  player={player}
                  summary={summary}
                  line={line}
                  source={source}
                  average={average}
                  loaded={loaded}
                  date={date}
                  market={market}
                  slate={slate}
                  onLine={(next) => setOverrides((current) => ({ ...current, [`${player.id}:${market}`]: next }))}
                />
              ))}
            </div>

            <div className="table-wrap rate-table">
              <table>
                <thead>
                  <tr>
                    <th className="player">Player</th>
                    <th>Opp</th>
                    <th>Threshold</th>
                    <th>Avg</th>
                    <th>L5</th>
                    <th>L10</th>
                    <th>L20</th>
                    <th>Season</th>
                    <th>H2H</th>
                    <th>Opp rk</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td className="player" colSpan={10}>{emptyRosterMessage(slate, allGames, selectedGameId, activePlayers.length)}</td></tr>
                  ) : null}
                  {rows.map(({ player, summary, line, source, average, loaded }) => {
                    const defense = defenseForMarket(market);
                    const team = Object.values(slate.defense).find((row) => sameTeam(row.abbr, player.opponentAbbr));
                    const rank = team?.ranks[defense.key] ?? null;
                    return (
                      <tr key={`${player.gameId}-${player.id}`}>
                        <td className="player">
                          <Link href={playerHref(player, date, market, line)}>{player.name}</Link>
                          {player.injury ? <span className={`badge ${injuryClass(player.injury.status)}`}>{player.injury.status}</span> : null}
                          <span className="sub">{player.teamAbbr} · {player.pos ?? "—"} · {formatTip(player.tip)} ET</span>
                        </td>
                        <td>{player.home ? "vs" : "@"} {player.opponentAbbr}</td>
                        <td>
                          <ThresholdControl
                            line={line}
                            name={player.name}
                            emptyLabel={loaded ? "No games" : "Waiting"}
                            onChange={(next) => setOverrides((current) => ({ ...current, [`${player.id}:${market}`]: next }))}
                          />
                          <LineTag source={source} />
                        </td>
                        <td className="num">{average == null ? (loaded ? "—" : "…") : formatNumber(average)}</td>
                        <td><HitCell window={summary ? summary.l5 : null} /></td>
                        <td><HitCell window={summary ? summary.l10 : null} /></td>
                        <td><HitCell window={summary ? summary.l20 : null} /></td>
                        <td><HitCell window={summary ? summary.season : null} /></td>
                        <td><HitCell window={summary ? summary.h2h : null} /></td>
                        <td>
                          <span className={`hit ${rankTone(rank, team?.teamsRanked ?? 0, "over")}`} title={team ? `${defense.label}: ${formatNumber(team.stats[defense.key])}. Rank ${rank ?? "—"} of ${team.teamsRanked}, 1 = fewest.` : "Opponent total unavailable"}>
                            <b>{rank ?? "—"}</b>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>}
          <Sources slate={slate} posted={posted} />
            </>
          )}
        </>
      ) : null}
    </main>
  );
}

function RateCard({
  player,
  summary,
  line,
  source,
  average,
  loaded,
  date,
  market,
  slate,
  onLine,
}: {
  player: SlatePlayer;
  summary: HitSummary | null;
  line: number | null;
  source: ReturnType<typeof lineSource>;
  average: number | null;
  loaded: boolean;
  date: string;
  market: MarketKey;
  slate: SlateResponse;
  onLine: (line: number) => void;
}) {
  const defense = defenseForMarket(market);
  const team = Object.values(slate.defense).find((row) => sameTeam(row.abbr, player.opponentAbbr));
  const rank = team?.ranks[defense.key] ?? null;
  return (
    <article className="rate-card">
      <Link className="rate-card-open" href={playerHref(player, date, market, line)}>
        <b>{player.name}</b>
        {player.injury ? <span className={`badge ${injuryClass(player.injury.status)}`}>{player.injury.status}</span> : null}
        <span className="sub">{player.teamAbbr} · {player.home ? "vs" : "@"} {player.opponentAbbr} · {formatTip(player.tip)} ET</span>
      </Link>
      <ThresholdControl line={line} name={player.name} emptyLabel={loaded ? "No games" : "Waiting"} onChange={onLine} />
      <LineTag source={source} />
      <div className="rate-primary">
        <span><i>L5</i><HitCell window={summary ? summary.l5 : null} /></span>
        <span><i>L10</i><HitCell window={summary ? summary.l10 : null} /></span>
        <span><i>L20</i><HitCell window={summary ? summary.l20 : null} /></span>
      </div>
      <div className="rate-secondary">
        <span><i>Season</i><HitCell window={summary ? summary.season : null} /></span>
        <span><i>H2H</i><HitCell window={summary ? summary.h2h : null} /></span>
        <span className="note">Avg {average == null ? (loaded ? "—" : "…") : formatNumber(average)} · Opp {rank ?? "—"}</span>
      </div>
    </article>
  );
}

function playerHref(player: SlatePlayer, date: string, market: MarketKey, line: number | null) {
  const search = new URLSearchParams({ date, market });
  if (line != null) search.set("line", String(line));
  return `/player/${player.id}?${search.toString()}`;
}

function emptyRosterMessage(slate: SlateResponse, allGames: boolean, selectedGameId: string, visibleCount: number): string {
  if (visibleCount > 0) return "No players match this search.";
  const game = slate.games.find((item) => item.id === selectedGameId);
  const missing = game
    ? [game.home.abbr, game.away.abbr].filter((abbr) => slate.missingRosters.some((row) => row.toUpperCase() === abbr.toUpperCase()))
    : slate.missingRosters;
  if (missing.length > 0) return `Roster did not load from ESPN for ${missing.join(" and ")}. No players are invented for that team.`;
  if (!allGames && game) return "Every player on this roster is listed Out, so the list is empty.";
  return "No active players on this slate.";
}

function LineTag({ source }: { source: ReturnType<typeof lineSource> }) {
  return (
    <span className={`line-tag ${source.kind}`} title={source.detail ?? undefined}>
      {source.label}{source.detail && source.kind === "book" ? ` · ${source.detail}` : ""}
    </span>
  );
}

function LinesNote({ posted }: { posted: LinesResponse | null }) {
  if (!posted || !posted.configured) {
    return <span>Hit rates use ESPN game logs. Thresholds are estimated benchmarks, not sportsbook prices.</span>;
  }
  if (posted.error) return <span>{posted.error}</span>;
  const books = posted.books.map((book) => book.title).join(", ");
  return (
    <span>
      Hit rates use ESPN game logs. Lines marked with a sportsbook come from {posted.providerLabel}
      {books ? ` (${books})` : ""}, Fanatics first{posted.fanaticsSeen ? "" : "; no Fanatics props were posted"}.
      {" "}Rows marked Est. are estimated benchmarks, not sportsbook prices.
    </span>
  );
}

function Sources({ slate, posted }: { slate: SlateResponse; posted: LinesResponse | null }) {
  return (
    <p className="sources">
      <span>{slate.sources.scoreboard.label}: {formatEtStamp(slate.sources.scoreboard.updatedAt)} ET</span>
      <span>{slate.sources.injuries.label}: {formatEtStamp(slate.sources.injuries.updatedAt)} ET</span>
      <span>{slate.sources.defense.label}: {formatEtStamp(slate.sources.defense.updatedAt)} ET</span>
      <LinesNote posted={posted} />
    </p>
  );
}
