"use client";

import { useEffect, useState } from "react";
import type { PositionDvp } from "@/lib/dvp";
import type { SlateGame } from "@/lib/types";
import type { XRayApiResponse, XRayCardData, XRayPropRow } from "@/lib/xray";
import { renderXRayToPngBlob } from "@/lib/xrayCanvas";

type Props = {
  date: string;
  games: SlateGame[];
  selectedGameId: string;
  side: "away" | "home";
  onSelectGame: (gameId: string) => void;
  onSelectSide: (side: "away" | "home") => void;
};

function formatTipShort(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "TBD";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).format(dt);
}

function formatPrice(price: number | null): string {
  if (price == null) return "Est.";
  return price > 0 ? `+${price}` : String(price);
}

function dvpTone(rank: number): "soft" | "tough" | "mid" {
  if (rank >= 21) return "soft";
  if (rank <= 10) return "tough";
  return "mid";
}

function Sparkline({ vals, line }: { vals: number[]; line: number }) {
  const w = 132;
  const h = 30;
  const padTop = 3;
  const padBot = 2;
  const plotH = h - padTop - padBot;
  const maxV = Math.max(...vals, line * 1.35, 1);
  const barW = 9;
  const gap = 3;
  const totalW = vals.length * barW + Math.max(vals.length - 1, 0) * gap;
  const x0 = (w - totalW) / 2;
  const ly = Math.max(padTop + 1, Math.min(h - padBot - 1, padTop + (plotH - (line / maxV) * plotH)));

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="xray-spark" aria-hidden="true">
      {vals.map((v, i) => {
        const x = x0 + i * (barW + gap);
        const bh = v > 0 ? Math.max(2.5, (v / maxV) * plotH) : 2;
        const y = padTop + (plotH - bh);
        const hit = v > line;
        return (
          <rect
            key={i}
            x={x}
            y={y}
            width={barW}
            height={bh}
            rx={2}
            fill={hit ? "#34d399" : "#334155"}
          />
        );
      })}
      <line
        x1={2}
        y1={ly}
        x2={w - 2}
        y2={ly}
        stroke="#cbd5e1"
        strokeOpacity={0.78}
        strokeWidth={1.2}
        strokeDasharray="3,2.5"
      />
    </svg>
  );
}

function PropRow({ row }: { row: XRayPropRow }) {
  const isHot = row.l10N > 0 && row.l10Hits / row.l10N >= 0.6;
  const isPlus = row.price != null && row.price > 0;
  const showMinPill = Math.abs(row.minDelta) >= 2.5;
  const minDown = row.minDelta <= -2.5;

  return (
    <div className="xray-prop">
      <div className="xray-prop-left">
        <div className="xray-avatar">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={row.headshot} alt={row.name} loading="lazy" />
        </div>
        <div className="xray-prop-copy">
          <div className="xray-pname">{row.name}</div>
          <div className="xray-pmeta">
            <span>{row.propLabel} · Szn {row.sznAvg.toFixed(1)}</span>
            {showMinPill ? (
              <span className={`xray-min-pill ${minDown ? "down" : "up"}`}>
                MIN {minDown ? "↓" : "↑"} {row.mpgL10.toFixed(1)}m
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="xray-prop-right">
        <Sparkline vals={row.l10Chrono} line={row.line} />
        <div className="xray-hits">
          <div className={`xray-hit-main ${isHot ? "hot" : ""}`}>{row.l10Hits}/{row.l10N}</div>
          <div className="xray-hit-sub">L5: {row.l5Hits}/{row.l5N}</div>
        </div>
        <div className={`xray-odds ${isPlus ? "plus" : ""}`}>{formatPrice(row.price)}</div>
      </div>
    </div>
  );
}

function FullDvpDrawer({ positions, defAbbr }: { positions: PositionDvp[]; defAbbr: string }) {
  if (positions.length === 0) return null;
  return (
    <div className="xray-dvp-drawer">
      <div className="xray-dvp-caption">
        Full 5-Position DvP vs {defAbbr} · #1 toughest · #30 softest
      </div>
      <div className="xray-dvp-table-wrap">
        <table className="xray-dvp-table">
          <thead>
            <tr>
              <th>Pos</th>
              <th>PTS</th>
              <th>REB</th>
              <th>AST</th>
              <th>3PM</th>
            </tr>
          </thead>
          <tbody>
            {positions.map((r) => (
              <tr key={r.pos}>
                <td className="pos">{r.pos}</td>
                <td>
                  <span className={`xray-dvp-cell ${dvpTone(r.ptsPr)}`}>
                    {r.pts.toFixed(1)} <small>#{r.ptsPr}</small>
                  </span>
                </td>
                <td>
                  <span className={`xray-dvp-cell ${dvpTone(r.rebPr)}`}>
                    {r.reb.toFixed(1)} <small>#{r.rebPr}</small>
                  </span>
                </td>
                <td>
                  <span className={`xray-dvp-cell ${dvpTone(r.astPr)}`}>
                    {r.ast.toFixed(1)} <small>#{r.astPr}</small>
                  </span>
                </td>
                <td>
                  <span className={`xray-dvp-cell ${dvpTone(r.fg3mPr)}`}>
                    {r.fg3m.toFixed(1)} <small>#{r.fg3mPr}</small>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MatchupXRay({
  date,
  games,
  selectedGameId,
  side,
  onSelectGame,
  onSelectSide,
}: Props) {
  const [card, setCard] = useState<XRayCardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showDvp, setShowDvp] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const activeGame = games.find((g) => g.id === selectedGameId) ?? games[0] ?? null;
  const activeGameId = activeGame?.id ?? "";

  useEffect(() => {
    setShowDvp(false);
    setExportError(null);
    if (!activeGameId) {
      setCard(null);
      setLoading(false);
      setError("No NBA games on this date.");
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const qs = new URLSearchParams({
      date,
      gameId: activeGameId,
      side,
    });
    fetch(`/api/xray?${qs.toString()}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((body: XRayApiResponse) => {
        if (controller.signal.aborted) return;
        setCard(body.card);
        setError(body.error);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setCard(null);
        setError(err instanceof Error ? err.message : "Failed to load Matchup X-Ray.");
        setLoading(false);
      });

    return () => controller.abort();
  }, [date, activeGameId, side]);

  async function handleDownload() {
    if (!card || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const blob = await renderXRayToPngBlob(card);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `sharpslips-xray-${card.date}-${card.awayTeam.abbr}-at-${card.homeTeam.abbr}-${card.side}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "PNG export failed.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="xray-wrap" aria-label="Matchup X-Ray">
      {games.length > 0 ? (
        <div className="xray-controls">
          <div className="scroller" aria-label="X-Ray Games">
            {games.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`chip ${activeGameId === g.id ? "on" : ""}`}
                onClick={() => onSelectGame(g.id)}
              >
                {g.away.abbr} @ {g.home.abbr}
                <span className="sub">{formatTipShort(g.tip)} ET</span>
              </button>
            ))}
          </div>

          {activeGame ? (
            <div className="xray-toolbar">
              <div className="xray-side-toggle" role="group" aria-label="Offense side">
                <button
                  type="button"
                  className={`xray-side-btn ${side === "away" ? "on" : ""}`}
                  onClick={() => onSelectSide("away")}
                >
                  Away · {activeGame.away.abbr} Offense
                </button>
                <button
                  type="button"
                  className={`xray-side-btn ${side === "home" ? "on" : ""}`}
                  onClick={() => onSelectSide("home")}
                >
                  Home · {activeGame.home.abbr} Offense
                </button>
              </div>

              <button
                type="button"
                className="xray-download-btn"
                disabled={!card || loading || exporting}
                onClick={handleDownload}
              >
                {exporting ? "Rendering PNG…" : "Download PNG"}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {exportError ? <p className="banner bad">{exportError}</p> : null}
      {loading ? <p className="pad">Building Matchup X-Ray…</p> : null}
      {!loading && error ? <p className="banner bad">{error}</p> : null}

      {!loading && card ? (
        <>
          {card.linesSource.note ? <p className="banner warn">{card.linesSource.note}</p> : null}
          <article className="xray-card">
            {/* 1. Header */}
            <div className="xray-topbar">
              <div className="xray-brand">
                <span className="xray-mark" aria-hidden="true">⚡</span>
                <span className="xray-brand-name">SHARPSLIPS</span>
                <span className="xray-brand-sub">· MATCHUP X-RAY</span>
              </div>
              <div className="xray-tip">{card.tipLabel}</div>
            </div>

            {/* 2. Hero */}
            <div className="xray-matchup-pill">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={card.offTeam.logo} alt="" />
              <span>{card.offTeam.shortName} Offense</span>
              <span className="xray-vs">vs</span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={card.defTeam.logo} alt="" />
              <span>{card.defTeam.shortName} Defense</span>
            </div>

            <div className="xray-hero">
              <div className="xray-hero-copy">
                <h2 className="xray-h1">
                  <span>{card.headlineLines[0]}</span>
                  {card.headlineLines[1] ? <span>{card.headlineLines[1]}</span> : null}
                </h2>
                <div className="xray-hero-badges">
                  <span className="xray-badge-hit">
                    <strong>{card.hero.l10Hits} OF {card.hero.l10N}</strong>
                    <small>L10</small>
                  </span>
                  <span className="xray-badge-price">
                    <strong>{formatPrice(card.hero.price)}</strong>
                    <small>{card.hero.isEstimated ? "EST." : card.hero.bookTitle.toUpperCase()}</small>
                  </span>
                </div>
              </div>

              <div className="xray-hero-art" aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="xray-watermark" src={card.offTeam.logo} alt="" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="xray-cutout" src={card.hero.headshot} alt={card.hero.name} />
              </div>
            </div>

            {/* 3 Decision KPIs */}
            <div className="xray-kpis">
              <div className="xray-kpi green">
                <div className="xray-kpi-val">{card.heroKpis.formMain}</div>
                <div className="xray-kpi-sub">
                  L5 form
                  <br />
                  {card.heroKpis.formSub}
                </div>
              </div>
              <div className={`xray-kpi ${card.heroKpis.minTone}`}>
                <div className="xray-kpi-val">{card.heroKpis.minMain}</div>
                <div className="xray-kpi-sub">
                  {card.heroKpis.minSub1}
                  <br />
                  {card.heroKpis.minSub2}
                </div>
              </div>
              <div className={`xray-kpi ${card.heroKpis.edgeTone}`}>
                <div className="xray-kpi-val">{card.heroKpis.edgeMain}</div>
                <div className="xray-kpi-sub">
                  {card.heroKpis.edgeSub1}
                  <br />
                  {card.heroKpis.edgeSub2}
                </div>
              </div>
            </div>

            {/* 3. Top 5 Fanatics Overs */}
            <div className="xray-sec-head">
              <h3>{card.linesSource.live ? "TOP FANATICS OVERS" : "TOP PROJECTED OVERS"}</h3>
              <span>Last 10 games · dashed line = prop</span>
            </div>
            <div className="xray-props">
              {card.props.map((row) => (
                <PropRow key={`${row.playerId}-${row.market}`} row={row} />
              ))}
            </div>

            {/* 4. Key Matchup Edges + Tap-to-Expand Full DvP */}
            {card.edges.length > 0 ? (
              <>
                <div className="xray-sec-head">
                  <h3>KEY MATCHUP EDGES</h3>
                  <span>{card.defTeam.abbr} defense · #1 toughest · #30 softest</span>
                </div>
                <div className="xray-edges">
                  {card.edges.map((e, i) => (
                    <div key={`${e.pos}-${e.stat}-${i}`} className={`xray-edge ${e.kind}`}>
                      <div className="xray-edge-top">
                        <span className="xray-edge-tag">{e.kind === "soft" ? "SOFT SPOT" : "TRAP"}</span>
                        <span className="xray-edge-rank">#{e.rank}</span>
                      </div>
                      <div className="xray-edge-title">{e.title}</div>
                      <div className="xray-edge-val">
                        {e.val.toFixed(1)}{e.unit} {e.verb}
                      </div>
                      <div className="xray-edge-who">{e.who}</div>
                    </div>
                  ))}
                </div>
              </>
            ) : null}

            {card.fullDvp.length > 0 ? (
              <div className="xray-dvp-toggle-wrap">
                <button
                  type="button"
                  className="xray-dvp-toggle"
                  aria-expanded={showDvp}
                  onClick={() => setShowDvp((v) => !v)}
                >
                  {showDvp ? "Hide full DvP matrix ▲" : "View full 5-position DvP ▼"}
                </button>
                {showDvp ? <FullDvpDrawer positions={card.fullDvp} defAbbr={card.defTeam.abbr} /> : null}
              </div>
            ) : null}

            {/* 5. Injury Impact */}
            <div className="xray-sec-head">
              <h3>INJURY IMPACT</h3>
              <div className="xray-healthy-row">
                {card.injuries
                  .filter((t) => t.healthy)
                  .map((t) => (
                    <span key={t.team.abbr} className="xray-healthy-pill">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={t.team.logo} alt="" />
                      <strong>{t.team.shortName}:</strong> Healthy
                    </span>
                  ))}
              </div>
            </div>

            {card.injuries.some((t) => !t.healthy) ? (
              <div className="xray-inj-box">
                {card.injuries
                  .filter((t) => !t.healthy)
                  .map((t) => (
                    <div key={t.team.abbr} className="xray-inj-team">
                      <div className="xray-inj-team-head">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={t.team.logo} alt="" />
                        <span>{t.team.shortName}</span>
                      </div>
                      <div className="xray-inj-grid">
                        {t.chips.map((c, idx) => (
                          <div key={`${c.name}-${idx}`} className="xray-inj-chip">
                            <span className={`xray-inj-badge ${c.badge === "OUT" || c.badge === "SUSP" ? "out" : "quest"}`}>
                              {c.badge}
                            </span>
                            <span className="xray-inj-name">{c.name}</span>
                            <span className="xray-inj-tag">· {c.tag}</span>
                          </div>
                        ))}
                        {t.moreCount > 0 ? <div className="xray-inj-more">+{t.moreCount} more listed</div> : null}
                      </div>
                    </div>
                  ))}
              </div>
            ) : null}

            {/* 6. Bottom Line */}
            <div className="xray-bottom">
              <div className="xray-bottom-label">BOTTOM LINE</div>
              <p>
                Lead with <strong>{card.bottomLine.lead}</strong>
                {card.bottomLine.backup ? (
                  <>
                    {" "}and back it with <strong>{card.bottomLine.backup}</strong>
                  </>
                ) : null}
                , but {card.bottomLine.caveat}.
              </p>
            </div>

            <div className="xray-footer">
              SHARPSLIPS · sharpslips.onrender.com
            </div>
          </article>
        </>
      ) : null}
    </section>
  );
}
