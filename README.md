# SharpSlips

The Pro paywall is off unless `PAYWALL_ENABLED` is `true`, `1`, `on`, or `yes`. While it is off, every NBA market (points, rebounds, assists, threes, PRA, combos, steals, blocks, turnovers) is returned with hit rates, H2H, matchups, and injuries, and the other sports are not blocked. Set the flag to turn the gate back on: free is then NBA points only, and Pro is $9.99 a month for the other NBA markets plus NFL, MLB, NHL, WNBA, NCAA basketball, and NCAA football. Those sports still have no prop board and no sample props; a schedule appears only when `BALLDONTLIE_API_KEY` is set. Checkout is closed until `STRIPE_SECRET_KEY` and `STRIPE_PRICE_ID` are set. The waitlist stores an email and charges nothing.

NBA over hit rates. Every rate is computed from played games in the ESPN game log. The board opens on today’s full slate, sorted by L10 over rate. Each player gets a round threshold near their recent average, such as 25+ points, and − / + changes it immediately. Thresholds are benchmarks, not sportsbook prices. The Odds API routes remain in the app, but the hit-rate board does not wait on them. Nothing is filled in with a sample number.

## Sources

- Games, rosters, game logs, and team opponent averages: ESPN public JSON
- Injuries: ESPN public injury feed
- Lines and prices: [The Odds API](https://the-odds-api.com/) event odds for `basketball_nba`. Fanatics is bookmaker key `fanatics` in region `us`, and that book is on paid plans only. The app also requests DraftKings, FanDuel, BetMGM, Caesars, BetRivers, Bovada, and BetOnline so a missing Fanatics price can fall back to a labeled consensus or another book.

Without `ODDS_API_KEY`, the slate and player pages still load stats and injuries. Type a line to recompute hit rates. Do not put the key in the repo. On the published app, add it from the Secrets card as `ODDS_API_KEY`.

Without a key, each active player still gets an **est. line**: the L10 average for that market, rounded to the nearest .5, or the season average when L10 is empty. Players listed Out are hidden. The table is sorted by minutes.

When a key is set, the app asks The Odds API for one open game and one market at a time, region `us` only, and caches the response for six hours. The event list is free and is cached too. Fanatics and Caesars are requested only until the API says the plan does not include them; a free plan then uses DraftKings, FanDuel, BetMGM, BetRivers, Bovada, and BetOnline. A missing book or market falls back to the est. line. If the monthly quota is used up, the table stays up and says so.

Markets, one per request: `player_points`, `player_rebounds`, `player_assists`, `player_threes`, `player_points_rebounds_assists`, `player_points_rebounds`, `player_points_assists`, `player_rebounds_assists`, `player_steals`, `player_blocks`, `player_turnovers`. There is no `player_pra` key. Alternate lines (`*_alternate`) are not mixed into the main number.

The bookmaker key `fanatics` is documented for US regions on paid plans. This environment has no Odds API key, so live Fanatics coverage for those markets is not confirmed. When the key is set, each line is labeled Fanatics, a named fallback book, or a consensus of posted lines. The app does not scrape Fanatics.

## Real sportsbook lines

`/api/lines?date=YYYY-MM-DD` returns posted player-prop lines matched to ESPN player ids. The board and player page score L5/L10/L20/season/H2H against a posted line when one exists and label it with the book (Fanatics first, then another book or a labeled consensus). A player with no posted line keeps the estimated benchmark, labeled Est. Tapping − / + marks the line Custom.

- `PROPLINE_API_KEY` (preferred): PropLine bulk NBA odds, one request for every game and market, cached 15 minutes. PropLine lists Fanatics NBA points, rebounds, assists, threes, and combos on its free plan, and its terms allow showing prices in an app.
- `ODDS_API_KEY`: The Odds API, one request per game with all markets, cached 60 minutes. Fanatics is on paid plans only.
- Neither key: no request is made and every threshold is an estimated benchmark.

## Accuracy

Checked Dec 16, 2026 against Basketball-Reference regular-season logs. ESPN and Basketball-Reference matched on every played game for Nikola Jokic (24), Shai Gilgeous-Alexander (24), Anthony Edwards (4), and Jalen Brunson (26), including L5 and L10 points, rebounds, and assists. Jayson Tatum matched on 23 games. ESPN's box score for Dec 11, 2026 vs San Antonio (14 points, 18 rebounds) is in the ESPN regular-season log and is not in Basketball-Reference's table, so his L5 and L10 differ by that game. The app follows the ESPN box score.

## Run

```bash
npm install
npm run dev
```

`npm test` checks hit-rate windows, pushes, Fanatics line selection, and that opponent points are read from the opponent split. `npm run accuracy` compares a few players' ESPN logs with Basketball-Reference.

For research and entertainment, not betting advice.
