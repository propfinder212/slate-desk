import type { MarketKey } from "./types";

const MILESTONES: Record<MarketKey, number[]> = {
  points: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50],
  rebounds: [2, 4, 6, 8, 10, 12, 14, 16],
  assists: [2, 4, 6, 8, 10, 12, 14],
  threes: [1, 2, 3, 4, 5, 6],
  pra: [15, 20, 25, 30, 35, 40, 45, 50, 55, 60],
  pr: [10, 15, 20, 25, 30, 35, 40, 45],
  pa: [10, 15, 20, 25, 30, 35, 40, 45],
  ra: [4, 6, 8, 10, 12, 14, 16, 18, 20],
  steals: [1, 2, 3, 4],
  blocks: [1, 2, 3, 4],
  turnovers: [1, 2, 3, 4, 5],
};

/** Closest round milestone to the average. A tie picks the lower milestone. */
export function milestoneFor(market: MarketKey, average: number | null | undefined): number | null {
  if (average == null || !Number.isFinite(average)) return null;
  const list = MILESTONES[market];
  let best = list[0];
  let bestDist = Math.abs(average - best);
  for (const milestone of list) {
    const dist = Math.abs(average - milestone);
    if (dist < bestDist - 1e-9 || (Math.abs(dist - bestDist) < 1e-9 && milestone < best)) {
      best = milestone;
      bestDist = dist;
    }
  }
  return best;
}

/** 25+ is an over on 24.5, so an integer stat of 25 is a hit and never a push. */
export function lineForMilestone(milestone: number): number {
  return milestone - 0.5;
}

export function defaultLine(market: MarketKey, average: number | null | undefined): number | null {
  const milestone = milestoneFor(market, average);
  return milestone == null ? null : lineForMilestone(milestone);
}

export function stepLine(line: number, delta: number): number {
  return Math.max(0, Math.round((line + delta) * 2) / 2);
}

/** 24.5 displays as 25+. An integer line stays "Over 25" because 25 is a push. */
export function thresholdLabel(line: number): string {
  const half = Math.round(line * 2) / 2;
  if (Math.abs(half - Math.floor(half) - 0.5) < 1e-9) return `${Math.floor(half) + 1}+`;
  return `Over ${half}`;
}
