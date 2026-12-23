import Link from "next/link";

export default function PrivacyPage() {
  return (
    <main className="shell legal">
      <p><Link href="/">← Slate</Link></p>
      <h1>Privacy</h1>
      <p className="note">Template, last updated 16 Dec 2026. This is not legal advice. Have a lawyer review it before you rely on it.</p>
      <h2>What we store</h2>
      <p>If you create an account, we store your email and a hash of your password, not the password itself. A sign-in cookie identifies the session. If you join the Pro waitlist, we store that email. If you subscribe, we store the Stripe customer id, subscription id, status, and the period end Stripe sends us. We do not store a card number.</p>
      <h2>What we do not require</h2>
      <p>The free NBA board does not require an account. Looking at a slate does not create a user profile.</p>
      <h2>Who else receives data</h2>
      <p>When you start checkout, Stripe receives your email and processes the payment. Game statistics are requested from ESPN. Sportsbook lines, when a key is configured, are requested from The Odds API. A licensed schedule for a Pro sport, when a key is configured and the account is Pro, is requested from balldontlie. Those requests do not include your password.</p>
      <h2>How long</h2>
      <p>Account and waitlist rows stay until you ask for them to be deleted or the operator removes them. Sessions expire after 30 days. Sign out deletes that session.</p>
      <h2>Requests</h2>
      <p>To ask for a copy or deletion of the email on an account or the waitlist, use the contact method the operator publishes with the live site. This template does not invent a contact address.</p>
    </main>
  );
}