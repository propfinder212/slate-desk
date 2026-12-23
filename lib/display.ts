import type { RateWindow, Side } from "./hitrates";

export function formatPct(pct: number | null): string {
  if (pct == null || !Number.isFinite(pct)) return "";
  const rounded = Math.round(pct * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function hitTone(pct: number | null, games: number): string {
  if (games === 0 || pct == null) return "na";
  if (pct >= 70) return "hot";
  if (pct >= 55) return "warm";
  if (pct >= 45) return "neutral";
  if (pct >= 30) return "cool";
  return "cold";
}

export function rankTone(rank: number | null, total: number, side: Side): string {
  if (rank == null || total < 2) return "na";
  const softness = (rank - 1) / (total - 1);
  const support = side === "over" ? softness : 1 - softness;
  if (support >= 0.7) return "hot";
  if (support >= 0.55) return "warm";
  if (support >= 0.45) return "neutral";
  if (support >= 0.3) return "cool";
  return "cold";
}

export function rateParts(window: RateWindow): { count: string; pct: string; title: string } {
  if (window.games === 0) return { count: "—", pct: "", title: "No played games in this window" };
  const pushes = window.pushes ? `, ${window.pushes} push${window.pushes === 1 ? "" : "es"} not counted as hits` : "";
  return {
    count: `${window.hits}/${window.games}`,
    pct: formatPct(window.pct),
    title: `${window.hits} hits, ${window.misses} misses${pushes}. Average ${window.average?.toFixed(1) ?? "—"}.`,
  };
}

export function injuryClass(status: string): string {
  const value = status.toLowerCase();
  if (value === "out") return "out";
  if (value.includes("doubt")) return "doubt";
  if (value.includes("question") || value.includes("day")) return "question";
  return "other";
}

export function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day));
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

export function parseLineInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > 200) return null;
  return value;
}
