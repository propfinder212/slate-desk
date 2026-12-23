import type { PostedLine } from "./lines";
import { formatAmerican } from "./names";

export type LineSource = {
  kind: "book" | "estimated" | "custom";
  label: string;
  detail: string | null;
};

/** Label under a threshold: the sportsbook line, a manual change, or the estimated benchmark. */
export function lineSource(
  posted: PostedLine | undefined,
  currentLine: number | null,
  overridden: boolean,
): LineSource {
  if (overridden) {
    const back = posted ? `${posted.label} ${posted.line}` : null;
    return { kind: "custom", label: "Custom", detail: back ? `line was ${back}` : null };
  }
  if (posted && currentLine != null && Math.abs(posted.line - currentLine) < 1e-9) {
    const price = posted.overPrice == null ? null : `O ${formatAmerican(posted.overPrice)}`;
    const book = posted.fallback && posted.book !== "consensus" ? `${posted.label} (no Fanatics line)` : posted.label;
    return { kind: "book", label: book, detail: price };
  }
  return { kind: "estimated", label: "Est.", detail: "benchmark, not a sportsbook line" };
}
