import Link from "next/link";

export default function TermsPage() {
  return (
    <main className="shell legal">
      <p><Link href="/">← Slate</Link></p>
      <h1>Terms of use</h1>
      <p className="note">Template, last updated 16 Dec 2026. This is not legal advice. Have a lawyer review it before you rely on it.</p>
      <h2>What this site is</h2>
      <p>SharpSlips is a research tool. It shows sports statistics, injuries, and, when configured, sportsbook prices. It is not a sportsbook, it does not take wagers, and it is not betting, financial, or legal advice.</p>
      <h2>Free and Pro</h2>
      <p>NBA research is free and does not require an account. Pro is a $9.99 monthly subscription for other sports. Until Stripe is configured, Pro is a waitlist only and no charge is made. When checkout is open, billing is handled by Stripe. Cancel in the Stripe Customer Portal. Fees already paid are not refunded except where the law requires it.</p>
      <h2>Accounts</h2>
      <p>You are responsible for the email and password on your account. Do not share the password. We may close an account that abuses the service, tries to break it, or uses it to break the law.</p>
      <h2>Data</h2>
      <p>Statistics can be late, incomplete, or wrong. Sportsbook lines can be missing. Estimated lines are averages we calculate, not prices a book posted. Do not treat a missing line, an estimate, or a hit rate as a recommendation.</p>
      <h2>Acceptable use</h2>
      <p>Do not scrape the site in a way that degrades it, do not attempt to access another person’s account, and do not resell the raw data feeds that power the site.</p>
      <h2>Liability</h2>
      <p>The site is provided as is. To the extent the law allows, the operator is not liable for decisions you make from the numbers on the site, including wagers, or for losses from downtime or bad data.</p>
    </main>
  );
}
