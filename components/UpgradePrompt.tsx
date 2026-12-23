import Link from "next/link";
import { MARKET_LABEL, isMarketKey } from "@/lib/markets";

export function UpgradePrompt({ market }: { market: string }) {
  const label = isMarketKey(market) ? MARKET_LABEL[market] : "This market";
  return (
    <section className="card">
      <h2>{label} is a Pro market</h2>
      <p className="note">
        Free includes NBA points: L5, L10, L20, season, H2H, and the points matchup. Rebounds, assists, threes, PRA, the other combos, and every other sport are $9.99 a month.
      </p>
      <p><Link href="/pricing">Upgrade to Pro</Link></p>
    </section>
  );
}
