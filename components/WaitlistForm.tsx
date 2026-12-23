"use client";

import { useState, type FormEvent } from "react";

export function WaitlistForm() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const response = await fetch("/api/waitlist", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(body.error || "The waitlist did not save that email.");
      return;
    }
    setMessage(body.already ? "That email is already on the waitlist." : "You are on the Pro waitlist. Nothing is charged.");
    setEmail("");
  }

  return (
    <form onSubmit={submit} className="stack">
      <label>
        Email for the Pro waitlist
        <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" />
      </label>
      <button type="submit">Join the waitlist</button>
      {error ? <p className="banner bad">{error}</p> : null}
      {message ? <p className="note">{message}</p> : null}
    </form>
  );
}
