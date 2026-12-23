"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { BarChart } from "@/components/BarChart";
import { HitCell } from "@/components/HitCell";
import { ThresholdControl } from "@/components/ThresholdControl";
import { UpgradePrompt } from "@/components/UpgradePrompt";
import { defaultLine, thresholdLabel } from "@/lib/benchmark";
import type { LinesResponse, PostedLine } from "@/lib/lines";
import { lineSource } from "@/lib/linesource";
import { injuryClass, parseLineInput, rankTone } from "@/lib/display";
import { chartGames, summarize, type VenueFilter } from "@/lib/hitrates";
import { gameStat, isMarketKey, MARKET_KEYS, MARKET_LABEL, MARKET_SHORT } from "@/lib/markets";
import { etDateString, formatNumber, formatTip, sameTeam } from "@/lib/names";
import { defenseForMarket } from "@/lib/parse";
import type { ClientGame, MarketKey, PlayerResponse } from "@/lib/types";

export function PlayerResearch({ id }: { id: string }) {
  const params = useSearchParams();
  const date = params.get("date") || etDateString();
  const marketParam = params.get("market") ?? "points";
  const market: MarketKey = isMarketKey(marketParam) ? marketParam : "points";
  const [player, setPlayer] = useState<PlayerResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marketKey, setMarketKey] = useState<MarketKey>(market);
  const [lineText, setLineText] = useState(params.get("line") ?? "");
  const [lineTouched, setLineTouched] = useState(Boolean(params.get("line")));
  const [venue, setVenue] = useState<VenueFilter>("all");
  const [chartLimit, setChartLimit] = useState(10);
  const [open, setOpen] = useState(true);
  const [posted, setPosted] = useState<LinesResponse | null>(null);
  const [lineEdited, setLineEdited] = useState(false);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((response) => response.json())
      .then((body: { paywall?: boolean; account?: { pro?: boolean } | null }) => {
        setOpen(body.paywall !== true || Boolean(body.account?.pro));
      })
      .catch(() => setOpen(true));
  }, []);

  const locked = marketKey !== "points" && !open;

  useEffect(() => {
    const controller = new AbortController();
    setPlayer(null);
    setError(null);
    fetch(`/api/player/${id}?date=${date}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Player data is unavailable.");
        setPlayer(body as PlayerResponse);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "Player data is unavailable.");
      });
    return () => controller.abort();
  }, [id, date]);

  useEffect(() => {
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
  }, [date]);

  const postedLine: PostedLine | undefined = posted?.lines?.[id]?.[marketKey];

  useEffect(() => {
    if (lineTouched || !player) return;
    if (postedLine) {
      setLineText(String(postedLine.line));
      return;
    }
    if (posted == null) return;
    const blank = summarize(player.games, marketKey, null, "over", { venue, minMinutes: 0, rest: "all" }, player.season, player.opponentAbbr);
    const next = defaultLine(marketKey, blank.l10.average ?? blank.season.average);
    if (next != null) setLineText(String(next));
  }, [lineTouched, marketKey, player, venue, posted, postedLine]);

  const line = parseLineInput(lineText);
  const summary = useMemo(() => {
    if (!player) return null;
    return summarize(player.games, marketKey, line, "over", { venue, minMinutes: 0, rest: "all" }, player.season, player.opponentAbbr);
  }, [player, marketKey, line, venue]);
  const bars = useMemo(() => {
    if (!player) return [];
    return chartGames(player.games, marketKey, { venue, minMinutes: 0, rest: "all" }, player.season, chartLimit);
  }, [player, marketKey, venue, chartLimit]);
  const defense = defenseForMarket(marketKey);

  function setLine(next: number) {
    setLineText(String(next));
    setLineTouched(true);
    setLineEdited(true);
  }

  const blankAverage = player
    ? summarize(player.games, marketKey, null, "over", { venue, minMinutes: 0, rest: "all" }, player.season, player.opponentAbbr)
    : null;
  const benchmark = blankAverage ? defaultLine(marketKey, blankAverage.l10.average ?? blankAverage.season.average) : null;
  const urlLineDiffers =
    lineTouched && !lineEdited && line != null &&
    !(postedLine && Math.abs(postedLine.line - line) < 1e-9) &&
    !(benchmark != null && Math.abs(benchmark - line) < 1e-9);
  const source = lineSource(postedLine, line, lineEdited || urlLineDiffers);

  return (
    <main className="shell">
      <p><Link href={`/?date=${date}&market=${marketKey}`}>← Slate</Link></p>
      {error ? <p className="banner bad">{error}</p> : null}
      {!player && !error ? <p className="pad">Loading game log…</p> : null}
      {player ? (
        <>
          <header className="player-head">
            <div>
              <h1>{player.name}</h1>
              <p className="note">
                {[player.teamAbbr, player.pos, player.jersey ? `#${player.jersey}` : null].filter(Boolean).join(" · ")}
                {player.opponentAbbr ? ` · ${player.home ? "vs" : "@"} ${player.opponentName} · ${player.tip ? `${formatTip(player.tip)} ET` : ""}` : " · No game on this date. Matchup and H2H need an opponent."}
              </p>
            </div>
          </header>

          <div className="scroller">
            {MARKET_KEYS.map((key) => (
              <button key={key} type="button" className={`pill ${marketKey === key ? "on" : ""}`} onClick={() => { setMarketKey(key); setLineTouched(false); setLineEdited(false); setLineText(""); }}>
                {MARKET_SHORT[key]}{key !== "points" && !open ? " · Pro" : ""}
              </button>
            ))}
          </div>

          {locked ? <UpgradePrompt market={marketKey} /> : <>
            <section className="card threshold-card">
              <h2>{MARKET_LABEL[marketKey]} {line == null ? "" : thresholdLabel(line)}</h2>
              <ThresholdControl line={line} name={player.name} emptyLabel="No games" onChange={setLine} />
              {line != null ? (
                <p className={`line-tag ${source.kind}`} title={postedLine?.note ?? undefined}>
                  {source.kind === "book"
                    ? `${source.label} line${source.detail ? ` · ${source.detail}` : ""}`
                    : source.kind === "custom"
                      ? `Custom line${source.detail ? ` · ${source.detail}` : ""}`
                      : "Estimated benchmark, not a sportsbook line"}
                  {source.kind === "book" && posted?.providerLabel ? ` · via ${posted.providerLabel}` : ""}
                </p>
              ) : null}
              {posted?.error ? <p className="note">{posted.error}</p> : null}
              <p className="note">{line == null ? "No regular-season games yet, so there is no hit rate." : "5+ means 5 or more. A whole number is an over, and an exact match is a push. Tap − or + to try another line."}</p>
            </section>

            {summary ? (
              <div className="tiles">
                <Tile label="L5" window={summary.l5} />
                <Tile label="L10" window={summary.l10} />
                <Tile label="L20" window={summary.l20} />
                <Tile label="Season" window={summary.season} />
                <Tile label="H2H" window={summary.h2h} />
              </div>
            ) : null}

            <section className="card">
              <h2>Recent games</h2>
              {bars.length === 0 ? <p className="note">No played games match this filter.</p> : <BarChart games={bars} market={marketKey} line={line} />}
              <p className="note">Green cleared the threshold. Red fell short.</p>
            </section>

            <div className="scroller" aria-label="Venue">
              {(["all", "home", "away"] as VenueFilter[]).map((item) => (
                <button key={item} type="button" className={`chip ${venue === item ? "on" : ""}`} onClick={() => setVenue(item)}>
                  {item === "all" ? "All games" : item === "home" ? "Home" : "Away"}
                </button>
              ))}
              {[10, 20].map((count) => (
                <button key={count} type="button" className={`chip ${chartLimit === count ? "on" : ""}`} onClick={() => setChartLimit(count)}>
                  Last {count}
                </button>
              ))}
            </div>

            <section className="card">
              <h2>Matchup</h2>
              {player.defense ? (
                <p>
                  <b>{defense.label}:</b> {formatNumber(player.defense.stats[defense.key])}{" "}
                  <span className={`hit ${rankTone(player.defense.ranks[defense.key], player.defense.teamsRanked, "over")}`}>
                    <b>{player.defense.ranks[defense.key] ?? "—"}</b>
                  </span>
                  <span className="note"> rank of {player.defense.teamsRanked}, 1 = fewest. {defense.definition}</span>
                </p>
              ) : <p className="note">Opponent numbers are unavailable{player.opponentAbbr ? "" : " because this player has no game on the selected date"}.</p>}
            </section>

            <div className="grid-2">
              <section className="card">
                <h2>{player.teamAbbr ?? "Team"} injuries</h2>
                <InjuryList items={player.injuries.team} />
              </section>
              <section className="card">
                <h2>{player.opponentAbbr ?? "Opponent"} injuries</h2>
                <InjuryList items={player.injuries.opponent} />
              </section>
            </div>

            <section className="card">
              <h2>Game log</h2>
              <div className="table-wrap">
                <table className="log">
                  <thead><tr><th>Date</th><th>Opp</th><th>Min</th><th>{MARKET_SHORT[marketKey]}</th><th>Over</th></tr></thead>
                  <tbody>
                    {[...player.games]
                      .filter((game) => game.season === player.season && game.seasonType !== "preseason")
                      .sort((a, b) => (a.date < b.date ? 1 : -1))
                      .slice(0, 20)
                      .map((game) => <LogRow key={game.id} game={game} market={marketKey} line={line} />)}
                  </tbody>
                </table>
              </div>
            </section>
          </>}
        </>
      ) : null}
    </main>
  );
}

function Tile({ label, window }: { label: string; window: { hits: number; games: number; pct: number | null; pushes: number; misses: number; average: number | null } }) {
  return (
    <div className="tile">
      <div className="k">{label}</div>
      <HitCell window={window} />
    </div>
  );
}

function InjuryList({ items }: { items: PlayerResponse["injuries"]["team"] }) {
  if (items.length === 0) return <p className="note">No injuries listed.</p>;
  return (
    <ul className="plain">
      {items.map((item) => (
        <li key={`${item.name}-${item.status}`}>
          <b>{item.name}</b> <span className={`badge ${injuryClass(item.status)}`}>{item.status}</span>
          {item.pos ? ` · ${item.pos}` : ""}
        </li>
      ))}
    </ul>
  );
}

function LogRow({ game, market, line }: { game: ClientGame; market: MarketKey; line: number | null }) {
  const value = game.played ? gameStat(game, market) : null;
  const outcome = value == null || line == null ? "" : value > line ? "over" : value < line ? "under" : "push";
  return (
    <tr className={game.played ? outcome : "dnp"}>
      <td>{game.etDate}</td>
      <td>{game.home === false ? "@" : game.home ? "vs" : ""} {game.oppAbbr}</td>
      <td>{game.played && game.min != null ? game.min.toFixed(0) : "DNP"}</td>
      <td className="value">{value ?? "—"}</td>
      <td>{game.played ? (outcome === "over" ? "Hit" : outcome === "under" ? "Miss" : outcome === "push" ? "Push" : "—") : "Excluded"}</td>
    </tr>
  );
}
