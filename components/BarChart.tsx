"use client";

import { thresholdLabel } from "@/lib/benchmark";
import { compareToLine } from "@/lib/hitrates";
import { gameStat } from "@/lib/markets";
import type { ClientGame, MarketKey } from "@/lib/types";

export function BarChart({
  games,
  market,
  line,
}: {
  games: ClientGame[];
  market: MarketKey;
  line: number | null;
}) {
  const width = 720;
  const height = 250;
  const pad = { l: 34, r: 16, t: 20, b: 36 };
  const values = games.map((game) => gameStat(game, market));
  const nums = values.filter((value): value is number => value != null);
  const max = Math.max(1, line ?? 0, ...nums);
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const count = Math.max(games.length, 1);
  const gap = count > 16 ? 3 : 6;
  const barW = Math.max(4, (innerW - gap * (count - 1)) / count);
  const yFor = (value: number) => pad.t + innerH - (value / max) * innerH;
  const ticks = [0, max / 2, max];

  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Recent games against the threshold">
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={pad.l} x2={width - pad.r} y1={yFor(tick)} y2={yFor(tick)} stroke="#2a3346" />
          <text x={pad.l - 6} y={yFor(tick) + 3} textAnchor="end">
            {tick >= 10 ? tick.toFixed(0) : tick.toFixed(1)}
          </text>
        </g>
      ))}
      {line != null ? (
        <>
          <line x1={pad.l} x2={width - pad.r} y1={yFor(line)} y2={yFor(line)} stroke="#f0d48a" strokeWidth="2" strokeDasharray="6 4" />
          <text x={width - pad.r} y={Math.max(12, yFor(line) - 4)} textAnchor="end" fill="#e2c27a">
            {thresholdLabel(line)}
          </text>
        </>
      ) : null}
      {games.map((game, index) => {
        const value = values[index];
        const x = pad.l + index * (barW + gap);
        if (value == null) return null;
        const y = yFor(value);
        const h = Math.max(2, pad.t + innerH - y);
        const outcome = line == null ? "neutral" : compareToLine(value, line);
        const fill = outcome === "over" ? "#3ecf8e" : outcome === "under" ? "#ff6b81" : "#9aa6ba";
        const label = `${game.etDate} ${game.home === false ? "@" : "vs"} ${game.oppAbbr}: ${value}`;
        return (
          <g key={game.id}>
            <rect x={x} y={y} width={barW} height={h} rx={2} fill={fill}>
              <title>{label}</title>
            </rect>
            {count <= 10 ? (
              <text x={x + barW / 2} y={height - 14} textAnchor="middle">{game.oppAbbr.slice(0, 3)}</text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
