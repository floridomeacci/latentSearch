# LatentSearch

[LatentSearch](https://latentsearch.net) is a search-engine experiment where the results are generated at request time instead of retrieved from a crawled index. It can produce text results, image results, and a generated preview for a selected result.

[![LatentSearch preview](assets/preview.png)](https://latentsearch.net)

## How it works

The browser sends a query to the Python API, which keeps provider credentials on the server and moderates the query. Results are streamed to the browser as they are written, while images are generated in parallel. Queries pass word rules and an AI check, finished images are checked before they are shown, and repeat offenders are locked out for a day. Everything generated is saved, so repeat searches are instant and cost nothing.

Generated sites open at their own address, such as `latentsearch.net/tin-toys.com/history`, which can be shared and refreshed. Only addresses that appeared in a search result, or in the menu of such a site, exist. Menu pages are written when someone first opens them; brand, menu and design are the same on every page of a site. Keep the address patterns in `cloudflare/worker.mjs`, `_SITE_PATH` in `server.py` and the Vercel fallback in `vercel.json` aligned.

The interface follows how images are generated: things appear out of noise. `js/points.js` draws thousands of floating points with WebGL. They form the name and typed words on the homepage (`js/home.js`), and pictures, results and whole websites while those load (`js/denoise.js`). A website's design follows from its address, so its real headline and layout can form before its text is written. All of it respects the reduced-motion setting.

## Tech stack

| Area | Technology |
|---|---|
| Interface | Vanilla HTML, CSS, and JavaScript |
| API | Python 3 standard library and SQLite |
| Text, page previews, moderation | DeepSeek Flash |
| Image generation | FLUX.2 klein 4B through Replicate |
| Hosting | Cloudflare Workers and Vercel frontend deployments, API on a Hetzner server |
| Touch feedback | web-haptics |

[![Tech stack: Python, JavaScript, HTML, and CSS](https://skillicons.dev/icons?i=py,js,html,css)](https://skillicons.dev)

## Run locally

The server has no third-party Python dependencies.

```bash
git clone https://github.com/floridomeacci/latentSearch.git
cd latentSearch
cp .env.example .env
python3 server.py
```

Add your `DEEPSEEK_API_KEY` and `REPLICATE_API_TOKEN` to `.env`, then open <http://localhost:8180>. Do not commit `.env` or `queries.db`.

Run the tests with `python3 -m unittest discover tests` and `node --test tests/*.test.js`. They make no provider calls.

## Configuration

| Variable | Purpose | Default |
|---|---|---|
| `DEEPSEEK_API_KEY` | Required for text and moderation | None |
| `REPLICATE_API_TOKEN` | Required for images | None |
| `CEREBRAS_API_KEY` | Optional: writes results and pages much faster, with DeepSeek as backup | None |
| `CEREBRAS_MODEL` | Model used with that key | `gpt-oss-120b` |
| `DEEPSEEK_MODEL` | Text model | `deepseek-flash` |
| `ADMIN_TOKEN` | Password of the stats page (`/stats` on the API host) and the records behind it | Disabled when empty |
| `TURNSTILE_SECRET` | Cloudflare Turnstile: only people may have new things made (`js/human.js`). The matching site key is in `js/config.js` | Nobody is checked when empty |
| `PORT` | HTTP port | `8180` |
| `HOST` | Address to listen on | `127.0.0.1` |
| `PURGE_RAW_IPS` | `off` keeps IPs stored by older versions | `on` |
| `DAILY_SEARCH_LIMIT` | New searches per day | `500` |
| `DAILY_PAGE_LIMIT` | New page previews per day | `200` |
| `DAILY_IMAGE_LIMIT` | New images per day, counted individually | `400` |
| `QUERY_DB_FILE` | Query history, cache and usage counts | `queries.db` |
| `MEDIA_DIR` | Generated images | `media` |
| `MEDIA_MAX_MB` | Image storage cap; the oldest are removed first | `1024` |

The application also applies a per-IP request limit and response security headers. These controls supplement, but do not replace, protection at the hosting layer.

## Project structure

```text
server.py      API: generation, moderation, limits, cache; also serves the site locally
tests/         Server tests
index.html     Search home page
search.html    Text-results page
images.html    Image search home page
privacy.html   Privacy notice
js/            Browser behavior and API client code
js/sitewheel.js  Designs each generated website from its address
css/           Site styles
```

## Cloudflare deployment

Run `node cloudflare/build.mjs` to stage public files in `.cloudflare-public/`. Run `npx wrangler@4 deploy` to build and publish the frontend. The Worker serves the search shell at generated addresses and redirects the apex to `www.latentsearch.net`.

Both hostnames reach the Worker through routes, which only work while the `www` and apex DNS records are proxied (orange cloud) in Cloudflare. Setting them back to DNS only sends visitors to the Vercel copy again. Keep the `api` record DNS only: the API needs the visitor's own address. A push to GitHub updates Vercel only; Cloudflare needs the deploy command above.

`server.py` runs separately behind nginx, which must set `X-Real-IP` and turn off response buffering.

## Support

[![Buy Me A Coffee](https://img.shields.io/badge/Buy_Me_A_Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/floridomeacci)

## API server and limits

The API runs on the Hetzner server as the `latentsearch` systemd service, under its own account:

- Code: `/opt/latentsearch/server.py`. Deploy with `scp server.py root@SERVER:/opt/latentsearch/ && ssh root@SERVER systemctl restart latentsearch`.
- Settings and keys: `/etc/latentsearch.env`. Replace a key with `ssh -t root@SERVER latentsearch-key deepseek` (or `replicate`, `cerebras`); it is typed hidden and tested before it is saved.
- Data: `/var/lib/latentsearch/` (`queries.db` and `media/`).

One visitor may have 30 searches, 40 pages, 90 pictures and 120 safety checks made per hour, and everyone together 500, 200, 400 and 3,000 per day. Saved things don't count. Change this with `VISITOR_…_LIMIT` and `DAILY_…_LIMIT` in the settings. nginx adds a ceiling of 10 requests per second per address.

The API needs the visitor's own address. If `api.latentsearch.net` ever goes behind Cloudflare's proxy, set nginx's `real_ip_header` for that host first, or all visitors will share a few limits. The browser security headers are in `cloudflare/worker.mjs` and `vercel.json`; a test keeps them equal.
