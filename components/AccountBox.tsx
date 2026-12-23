"use client";

import { useEffect, useState, type FormEvent } from "react";

type Me = {
  account: { email: string; pro: boolean } | null;
  stripe: boolean;
  paywall?: boolean;
};

export function AccountBox() {
  const [me, setMe] = useState<Me | null>(null);
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function refresh() {
    fetch("/api/auth/me")
      .then((response) => response.json())
      .then((body: Me) => setMe(body))
      .catch(() => setError("Account status could not be loaded."));
  }

  useEffect(() => {
    refresh();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const response = await fetch(mode === "signup" ? "/api/auth/signup" : "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(body.error || "That did not work.");
      return;
    }
    setPassword("");
    setMessage(mode === "signup" ? "Account created. NBA stays free. Pro checkout opens when Stripe is configured." : "Signed in.");
    refresh();
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setMessage("Signed out.");
    refresh();
  }

  async function checkout() {
    setError(null);
    const response = await fetch("/api/billing/checkout", { method: "POST" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || typeof body.url !== "string") {
      setError(body.error || "Checkout is not available.");
      return;
    }
    window.location.href = body.url;
  }

  async function portal() {
    setError(null);
    const response = await fetch("/api/billing/checkout", { method: "PUT" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || typeof body.url !== "string") {
      setError(body.error || "The billing portal is not available.");
      return;
    }
    window.location.href = body.url;
  }

  if (!me) return <p className="pad">Loading account…</p>;

  if (me.account) {
    return (
      <section className="card">
        <h2>{me.account.email}</h2>
        <p className="note">{me.paywall === false ? "The paywall is off, so every NBA market is open. Pro billing below is unchanged for when paid tiers are turned back on." : me.account.pro ? "Pro is active." : "This account is on the free plan. NBA points stay open."}</p>
        {me.stripe ? (
          <div className="stepper">
            {me.account.pro ? (
              <button type="button" onClick={portal}>Manage billing</button>
            ) : (
              <button type="button" onClick={checkout}>Subscribe to Pro, $9.99/mo</button>
            )}
            <button type="button" onClick={logout}>Sign out</button>
          </div>
        ) : (
          <>
            <p className="note">Stripe is not configured, so checkout and the billing portal stay closed. Join the waitlist on the pricing page. Signing out does not remove the account.</p>
            <button type="button" onClick={logout}>Sign out</button>
          </>
        )}
        {error ? <p className="banner bad">{error}</p> : null}
        {message ? <p className="note">{message}</p> : null}
      </section>
    );
  }

  return (
    <section className="card">
      <h2>{mode === "signup" ? "Create an account" : "Sign in"}</h2>
      <p className="note">An account is only for Pro. The NBA board does not require one.</p>
      <form onSubmit={submit} className="stack">
        <label>
          Email
          <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
        </label>
        <label>
          Password
          <input type="password" required minLength={10} maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "signup" ? "new-password" : "current-password"} />
        </label>
        <div className="stepper">
          <button type="submit">{mode === "signup" ? "Create account" : "Sign in"}</button>
          <button type="button" onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setError(null); }}>
            {mode === "signup" ? "I already have an account" : "Create an account"}
          </button>
        </div>
      </form>
      {error ? <p className="banner bad">{error}</p> : null}
      {message ? <p className="note">{message}</p> : null}
    </section>
  );
}
