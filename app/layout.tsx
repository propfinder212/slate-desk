import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

const sans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "SharpSlips",
  description: "NBA over hit rates from real game logs, injuries, and matchups.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${sans.variable} ${mono.variable}`}>
        {children}
        <footer className="site-footer">
          For research and entertainment, not betting advice. Statistics can be late or wrong. Thresholds are benchmarks from game logs, not sportsbook prices.
          {" "}
          <a href="/pricing">Pricing</a>
          {" · "}
          <a href="/terms">Terms</a>
          {" · "}
          <a href="/privacy">Privacy</a>
        </footer>
      </body>
    </html>
  );
}
