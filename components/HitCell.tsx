"use client";

import { hitTone, rateParts } from "@/lib/display";
import type { RateWindow } from "@/lib/hitrates";

export function HitCell({ window }: { window: RateWindow | null }) {
  if (!window) return <span className="hit na">…</span>;
  const tone = hitTone(window.pct, window.games);
  const parts = rateParts(window);
  return (
    <span className={`hit ${tone}`} title={parts.title}>
      <b>{parts.count}</b>
      {parts.pct ? <span>{parts.pct}</span> : null}
    </span>
  );
}
