# WRU Results API

A small Node/Express API that calls the WRU's own public API and returns
**only completed match results** for one club — no fixtures, no logos,
no internal IDs, no other organisation data — ready to embed on another
website.

Data source (found via the browser's Network tab, not officially documented):

```
https://api.wru.wales/fixtures-results/organisation-fixtures?organisationId=182&upcoming=false
```

This is the same data that powers https://my.wru.wales/fixtures-results/organisation/182
(MyWRU). It's a public, unauthenticated endpoint — confirmed by calling it directly
with no auth headers and getting the same data back as in the logged-in app.

## Important: this isn't an official/documented API

This endpoint isn't published by the WRU as a public API — it's the internal
endpoint their own MyWRU app calls. It works today and requires no API key,
but:

- It could change or be locked down at any time without notice
- There's no official terms of use for third-party consumption
- Keep request volume low (the built-in 15-minute cache helps) and consider
  reaching out to the WRU if you're building something with real traffic,
  just to be safe

## What "results only" means here

The raw API returns both upcoming fixtures and completed matches mixed
together, with a `status` field per match: `UPCOMING`, `PLAYED`, or
`WALKOVER`. This API filters to only `PLAYED` and `WALKOVER` (both are
completed/final), and drops `UPCOMING` entirely. Walkovers are labelled
"Walkover" rather than shown as a fake "0 - 0" scoreline, since no match
was actually played.

## Setup

```bash
npm install
node server.js
```

Runs on `http://localhost:3000` by default (`PORT` env var to change it).

To point this at a different club, set `ORGANISATION_ID` (find it in the
MyWRU URL: `my.wru.wales/fixtures-results/organisation/<ID>`):

```bash
ORGANISATION_ID=233 node server.js
```

## Endpoints

| Endpoint           | Returns                                                      |
|---------------------|---------------------------------------------------------------|
| `GET /embed-page`    | Full standalone HTML page, just the results table (for iframe)|
| `GET /results`       | Clean HTML fragment — just the results table                  |
| `GET /results.json`  | Same data as structured JSON                                  |
| `GET /embed.js`      | Script your other site includes to auto-inject the widget     |
| `GET /health`        | `{ "status": "ok" }` — for uptime checks                      |
| `GET /public-widget.css` | Minimal stylesheet for the table                          |

Add `?refresh=true` to bypass the 15-minute cache and force a fresh pull.

## Embedding on another website

**Option 0 — iframe (works on ANY website, including WordPress.com Free/Personal plans):**

```html
<iframe
  src="https://your-api-domain.com/embed-page"
  style="width:100%; max-width:640px; height:500px; border:none;"
  loading="lazy">
</iframe>
```

This points at `/embed-page`, which returns a complete, self-contained
HTML page (not just a fragment) styled and sized to sit nicely inside an
iframe. This is the option to use for site builders like Elementor on
WordPress.com's free/personal plans, which block `<script>` tags but
generally allow `<iframe>` via an HTML/embed widget.

**Option A — one script tag (needs a plan/site that allows custom scripts):**

```html
<div id="wru-results-widget"></div>
<link rel="stylesheet" href="https://your-api-domain.com/public-widget.css">
<script src="https://your-api-domain.com/embed.js"></script>
```

Replace `your-api-domain.com` with wherever you deploy this. The script
finds `<div id="wru-results-widget">` and fills it with the results table.

**More control — fetch it yourself:**

```html
<div id="my-results-container"></div>
<script>
  fetch('https://your-api-domain.com/results')
    .then(r => r.text())
    .then(html => {
      document.getElementById('my-results-container').innerHTML = html;
    });
</script>
```

**Server-side include** — if your other site has its own backend, fetch
`/results` or `/results.json` server-side and render it directly into the
page before sending it to the browser. Works even with strict
Content-Security-Policy settings, and avoids a client-side fetch.

## CORS

CORS is open to all origins by default. To restrict to just your site:

```js
app.use(cors({ origin: 'https://your-other-website.com' }));
```

## Known limitation: pagination

The sample response includes `"hasMore": true`, suggesting older results
exist beyond the first page. The exact pagination parameter name wasn't
confirmed (a `pageNumber` query param was tried and had no effect) — this
API currently only pulls the first page returned by the WRU endpoint
(the 5-6 most recent results). If you need full historical results, open
your browser's Network tab while scrolling/paginating on the MyWRU page
itself to find the real parameter name, then it can be added to
`fetchResults()` in `server.js`.

## Files

- `server.js` — the API
- `public-widget.css` — optional styling for the embedded table
- `sample-response.json` — real sample data used for testing
- `test-transform.js` — validates filtering/HTML output against real sample data
- `test-routes.js` — validates the HTTP layer (caching, errors) with a mocked upstream call
