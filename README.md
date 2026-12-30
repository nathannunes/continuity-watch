# Continuity
**Find your next frame.** A lightweight movie and TV watch tracker. Its main job: tell you what to watch next in a collection, based on what *you* have already seen.

## Run it
Use Node 24 (no npm installation is required for the offline, guest mode):
```sh
npm start
```
Open **http://localhost:8080** (use this exact origin, including the hostname). Try “Star Wars,” switch between **Release order** and **Story timeline**, and log a couple of titles. Put a title on your watchlist, rate a watched title, then open **My shelf** to see favorites and ratings. **Share watched titles** lets you explicitly choose a few titles and creates a read-only, revocable snapshot link that expires after 30 days. Share links point to the server that generated them; localhost links only work on your device.

A guest profile persists in SQLite. Its cookie is browser-specific: clearing cookies loses access to the guest shelf. Google sign-in is optional for access from other browsers.

## Docker
```sh
cp .env.example .env
docker compose up --build -d
```
For Docker preview, open **http://localhost:8788**. The container is non-root, read-only apart from its named SQLite volume, and bound to the host loopback. No public port is opened by the Compose file. Back up the named volume before moving hosts, and do not use `down -v` unless you mean to remove the database. The demo does not depend on network services after its runtime is installed.
Use the correct `APP_ORIGIN` for the user-facing domain and HTTPS before making an instance public. Follow [Funnel setup](#tailscale-funnel) below. No public deployment, account registration, or external app credentials are included.

## Tailscale Funnel

On the **server running Docker and Tailscale**, get your node’s full `.ts.net` name from `tailscale status`. Check both `tailscale serve status` and `tailscale funnel status` before choosing a port. This recipe uses Tailscale HTTPS port **8443** and Docker loopback port **8788**, leaving existing 443 routes alone. If 8443 is in use, choose another [Funnel-supported HTTPS port](https://tailscale.com/docs/reference/tailscale-cli/funnel) and use it in **both** the URL and the command. Do not reset Funnel or override an existing route.

```sh
git clone https://github.com/nathannunes/continuity-watch.git
cd continuity-watch
umask 077
cp -n .env.example .env
```

Edit `.env`. Use your actual public origin, for example `APP_ORIGIN=https://my-server.example.ts.net:8443` (no path or trailing slash). Leave TMDB/Google blank for a working starter catalog without external APIs. Don't commit `.env`.

```sh
docker compose up -d --build --wait
curl -fsS http://127.0.0.1:8788/healthz
sudo tailscale funnel --bg --https=8443 http://127.0.0.1:8788
tailscale funnel status
```

Open the exact HTTPS URL that Funnel prints. Verify `/healthz` and log a title from a separate browser before sharing the app. With an HTTPS `APP_ORIGIN`, the loopback endpoint is for health checks; save actions must use the exact public HTTPS origin for secure cookies and request validation. Funnel is public to anyone with the link. For tailnet-only access, choose Tailscale Serve instead on an unused port and configure its HTTPS origin. To remove only this Funnel listener, first verify its current target in status, then run `sudo tailscale funnel --https=8443 off`. Do not use `reset`.

For later updates, use `git pull --ff-only && docker compose up -d --build --wait`. Keep the named SQLite volume. If Google sign-in is enabled, its callback must include the public port, e.g. `https://my-server.example.ts.net:8443/auth/google/callback`.

## Enable live sources (optional)
- **TMDB:** Get your own [TMDB API read access token](https://developer.themoviedb.org/docs/getting-started). Set `TMDB_TOKEN` on your server, not in browser JavaScript. TMDB adds broad movie, TV and collection search, posters and synopses, and release order. Where-to-watch offers use the official [watch-provider endpoint](https://developer.themoviedb.org/reference/movie-watch-providers), with JustWatch attribution; results are by country and are not guaranteed. Empty results are described as “no listing returned,” not as unavailability. No playback, pricing guarantees or scraping.
- **Google:** Create a web-type OAuth client and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Register your exact HTTPS origin callback, e.g. `https://your-domain.example/auth/google/callback`. For local-only OAuth the callback is `http://localhost:8080/auth/google/callback`. Install pinned dependencies with `npm ci` when running outside Docker with Google enabled; use Node’s `--env-file=.env server.mjs` to load the configuration locally. The backend uses the JOSE library and Google’s published signing keys for ID-token verification, and validates one-time state, nonce and PKCE. It stores the Google subject, not access or refresh tokens or email. Guest records are moved on sign-in; existing Google-account ratings win conflicts.
- Before commercial use, review [TMDB API terms and attribution](https://developer.themoviedb.org/docs/faq). This project does not include a commercial data license.

## Scope and tradeoffs
- Fictional-story order is editorial, not an inference from release dates. The sample has checked film timelines for Skywalker and Peter Jackson’s Middle-earth, and a two-series Westeros guide. The Matrix starter guide offers release order. There is no verified chronological order for imported collections without a curated guide. TV tracking is show-level, not episode-level.
- Cached API reads are bounded, transient provider errors are shown distinctly, and the frontend does not receive provider secrets. Each account’s writes require a private session and an origin-bound CSRF token. Shared lists are opt-in snapshots, not a public profile directory, and only expose the chosen titles, display name, ratings and favorite marks.
- Ratings are personal, not crowd scores. Favorites are shown first, then ratings and recent updates. No comments, payments, user uploads or automatic public sharing.
- A public multi-user installation needs abuse monitoring, a backup and restore drill, privacy/retention review, and a real OAuth verification run. The sample is intended for a small deployment, not a claim of production scale.

## Tests
```sh
npm test
```
Exercises the HTTP API and database, including watch-order differences, skipping already watched titles, user isolation, write origin checks, snapshot revocation, profile deletion, SQLite restart persistence, and the Google callback with mocked verified identity. TMDB and JustWatch response handling uses test fixtures; live provider accounts are not used in the tests.

Optional browser run (Python Playwright and Chromium required):
```sh
CHROMIUM_PATH=/path/to/chromium python test/browser.py
```
Verified at 320, 390 and 1440 px with isolated browser contexts. The test covers search, timeline toggle, next-unwatched progress, rating/favorite edits, opening a share link in another browser, and revocation.
