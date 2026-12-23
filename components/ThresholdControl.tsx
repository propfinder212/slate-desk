"use client";

import { stepLine, thresholdLabel } from "@/lib/benchmark";

export function ThresholdControl({
  line,
  name,
  emptyLabel = "Waiting",
  onChange,
}: {
  line: number | null;
  name: string;
  emptyLabel?: string;
  onChange: (line: number) => void;
}) {
  const current = line ?? 0.5;
  return (
    <div className="threshold">
      <button type="button" aria-label={`Lower ${name} threshold`} disabled={line == null} onClick={() => onChange(stepLine(current, -0.5))}>−</button>
      <div className="threshold-value">
        <b>{line == null ? "—" : thresholdLabel(line)}</b>
        <span>{line == null ? emptyLabel : line}</span>
      </div>
      <button type="button" aria-label={`Raise ${name} threshold`} disabled={line == null} onClick={() => onChange(stepLine(current, 0.5))}>+</button>
    </div>
  );
}
