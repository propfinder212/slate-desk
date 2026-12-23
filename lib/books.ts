import type { BookOffer } from "./types";

export type SelectedLine = {
  line: number;
  book: string;
  bookTitle: string;
  fallback: boolean;
  overPrice: number | null;
  underPrice: number | null;
  overBookTitle: string | null;
  underBookTitle: string | null;
  label: string;
  note: string | null;
};

function preferredTitle(book: string): string {
  if (book === "fanatics") return "Fanatics";
  if (book === "consensus") return "Consensus";
  return book;
}

function chooseConsensusLine(lines: number[]): number {
  const mean = lines.reduce((sum, line) => sum + line, 0) / lines.length;
  const counts = new Map<number, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  let best = lines[0];
  let bestDist = Infinity;
  let bestCount = -1;
  for (const [line, count] of counts) {
    const dist = Math.abs(line - mean);
    const closer = dist < bestDist - 1e-9;
    const tied =
      Math.abs(dist - bestDist) <= 1e-9 &&
      (count > bestCount || (count === bestCount && line < best));
    if (closer || tied) {
      best = line;
      bestDist = dist;
      bestCount = count;
    }
  }
  return best;
}

function bestPrice(offers: BookOffer[], side: "over" | "under"): BookOffer | null {
  let best: BookOffer | null = null;
  for (const offer of offers) {
    const price = side === "over" ? offer.overPrice : offer.underPrice;
    if (price == null) continue;
    const current = best == null ? null : side === "over" ? best.overPrice : best.underPrice;
    if (current == null || price > current) best = offer;
  }
  return best;
}

function fromBook(offer: BookOffer, fallback: boolean, note: string | null): SelectedLine {
  return {
    line: offer.line,
    book: offer.book,
    bookTitle: offer.title,
    fallback,
    overPrice: offer.overPrice,
    underPrice: offer.underPrice,
    overBookTitle: offer.overPrice == null ? null : offer.title,
    underBookTitle: offer.underPrice == null ? null : offer.title,
    label: offer.title,
    note,
  };
}

export function selectLine(offers: BookOffer[], preferred: string): SelectedLine | null {
  const clean = offers.filter((offer) => Number.isFinite(offer.line));
  if (clean.length === 0) return null;
  if (preferred !== "consensus") {
    const direct = clean.find((offer) => offer.book === preferred);
    if (direct) return fromBook(direct, false, null);
  }
  if (clean.length === 1) {
    const only = clean[0];
    const missing =
      preferred === "consensus" || preferred === only.book
        ? null
        : `${preferredTitle(preferred)} did not list this prop. Showing ${only.title}.`;
    return fromBook(only, preferred !== only.book, missing);
  }
  const line = chooseConsensusLine(clean.map((offer) => offer.line));
  const atLine = clean.filter((offer) => Math.abs(offer.line - line) < 1e-9);
  const over = bestPrice(atLine, "over");
  const under = bestPrice(atLine, "under");
  const titles = [...new Map(clean.map((offer) => [offer.book, offer.title])).values()];
  const label = `Consensus of ${clean.length} books`;
  const range = [...new Set(clean.map((offer) => offer.line))].sort((a, b) => a - b);
  const rangeText =
    range.length > 1 ? ` Lines on the slate span ${range[0]} to ${range[range.length - 1]}.` : "";
  const missing =
    preferred === "consensus"
      ? null
      : `${preferredTitle(preferred)} did not list this prop. `;
  return {
    line,
    book: "consensus",
    bookTitle: "Consensus",
    fallback: preferred !== "consensus",
    overPrice: over?.overPrice ?? null,
    underPrice: under?.underPrice ?? null,
    overBookTitle: over?.title ?? null,
    underBookTitle: under?.title ?? null,
    label,
    note: `${missing ?? ""}${label} at ${line}, from ${titles.join(", ")}. The line is an offered number closest to the average, not an average itself. Odds are the best price at ${line}.${rangeText}`,
  };
}
