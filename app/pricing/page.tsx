import Link from "next/link";
import { WaitlistForm } from "@/components/WaitlistForm";
import { paywallEnabled } from "@/lib/entitlement";
import { SPORTS } from "@/lib/sports";
import { stripeConfigured } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export default function PricingPage() {
  const checkout = stripeConfigured();
  const open = !paywallEnabled();
  return (
    <main className="shell">
      <p><Link href="/">← Slate</Link></p>
      <h1>Pricing</h1>
      {open ? <p className="banner">The paywall is off. Every NBA market is open, and the other sports are not locked. Set PAYWALL_ENABLED to true to turn the Pro gate back on. Checkout below is unchanged and still takes no charge until Stripe is configured.</p> : null}
      <p className="note">{open ? "The cards below are the paid split for later. They do not lock anything while the paywall is off." : "NBA points stay free: L5, L10, L20, season, H2H, and the points matchup. Pro is $9.99 a month for every other NBA market and the other sports. Those sports stay marked coming soon until a licensed feed is connected. No charge is taken until card checkout is turned on."}</p>
      <div className="grid-2">
        <section className="card">
          <h2>Free</h2>
          <p>$0</p>
          <ul className="plain">
            <li>NBA points only: L5, L10, L20, season, H2H, and the points matchup.</li>
            <li>Estimated points lines when a sportsbook price is missing.</li>
            <li>Sportsbook points lines when an Odds API key is configured.</li>
            <li>No account required.</li>
          </ul>
        </section>
        <section className="card">
          <h2>SharpSlips Pro</h2>
          <p>$9.99 / month</p>
          <ul className="plain">
            <li>NBA rebounds, assists, threes, PRA, P+R, P+A, R+A, steals, blocks, and turnovers.</li>
            {SPORTS.filter((sport) => sport.tier === "pro").map((sport) => (
              <li key={sport.id}>{sport.label}: coming soon. No sample props are shown.</li>
            ))}
          </ul>
          {checkout ? (
            <p className="note">Checkout is open. <Link href="/account">Sign in</Link> and subscribe. Stripe Customer Portal manages the subscription.</p>
          ) : (
            <>
              <p className="note">Checkout is closed until Stripe keys are saved. Joining the waitlist does not create a charge or a subscription.</p>
              <WaitlistForm />
            </>
          )}
        </section>
      </div>
      <section className="card">
        <h2>Where the numbers come from</h2>
        <p className="note">
          The free NBA board uses ESPN’s public site feeds. That is not a paid commercial license. Pro sports use balldontlie only after a key is saved, and only a schedule is shown. Prop research for those sports is not built yet.
          Published balldontlie prices, read 16 Dec 2026 from their plans feed, are $9.99 a month per sport or $299.99 a month for all access. Six Pro sports at the per-sport price are $59.94 a month.
        </p>
        <p className="note">Prices and the license choice are written up on the research note that shipped with this update. This page is a product description, not a quote from those vendors.</p>
      </section>
    </main>
  );
}
