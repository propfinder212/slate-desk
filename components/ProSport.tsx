"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { sportById, type SportId } from "@/lib/sports";

type Payload = {
  locked?: boolean;
  configured?: boolean;
  error?: string | null;
  games?: { id: string; away: string; home: string; start: string | null }[];
};

export function ProSport({ sport, date }: { sport: SportId; date: string }) {
  const meta = sportById(sport);
  const [body, setBody] = useState<Payload | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/licensed?sport=${sport}&date=${date}`, { signal: controller.signal })
      .then(async (response) => {
        const json = await response.json();
        if (!response.ok) throw new Error(json.error || "This sport could not be loaded.");
        setBody(json as Payload);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setFailed(reason instanceof Error ? reason.message : "This sport could not be loaded.");
      });
    return () => controller.abort();
  }, [sport, date]);

  if (body?.locked) {
    return (
      <section className="card">
        <h2>{meta?.label ?? sport} is a Pro sport</h2>
        <p className="note">
          The prop research board is NBA only. {meta?.label ?? "This sport"} is marked coming soon until a licensed feed is connected and a Pro subscription is active. No estimated lines or sample players are shown.
        </p>
        <p><Link href="/pricing">See Pro, $9.99/mo</Link> · <Link href="/account">Account</Link></p>
        <p className="note">
          {body.configured
            ? "A licensed feed is configured, and the schedule opens for an active Pro account."
            : "No licensed feed is configured yet, so there is no schedule to show."}
        </p>
      </section>
    );
  }

  return (
    <section className="card">
      <h2>{meta?.label ?? sport}</h2>
      <p className="note">
        Hit rates, head-to-head, matchups, and injuries are on the NBA board for every market. {meta?.label ?? "This sport"} is not behind the paywall. Prop research for it is not built yet, so no sample players or estimated lines are shown. A schedule appears here when a licensed feed is connected.
      </p>
      {failed ? <p className="banner bad">{failed}</p> : null}
      {body && !body.locked && body.error ? <p className="banner warn">{body.error}</p> : null}
      {body && !body.locked && body.games && body.games.length > 0 ? (
        <>
          <p className="note">Schedule from balldontlie. Prop hit rates are not calculated for this sport.</p>
          <ul className="plain">
            {body.games.map((game) => (
              <li key={game.id}>{game.away} @ {game.home}{game.start ? ` · ${game.start}` : ""}</li>
            ))}
          </ul>
        </>
      ) : null}
      {body && !body.locked && !body.error && body.games?.length === 0 ? <p className="note">The licensed feed returned no games on this date.</p> : null}
    </section>
  );
}
