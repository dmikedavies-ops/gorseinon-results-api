const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors()); // allow your other website's domain to fetch this API

// ---- CONFIG --------------------------------------------------------------
// Change ORGANISATION_ID to switch which club/team this serves.
// Find it in the MyWRU URL: my.wru.wales/fixtures-results/organisation/<ID>
const ORGANISATION_ID = process.env.ORGANISATION_ID || '182';
const WRU_API_URL = 'https://api.wru.wales/fixtures-results/organisation-fixtures';
const CACHE_TTL_SECONDS = 60 * 15; // 15 minutes — results don't change that often
const PORT = process.env.PORT || 3000;
// ---------------------------------------------------------------------------

const cache = new NodeCache({ stdTTL: CACHE_TTL_SECONDS });

// Statuses that count as a completed "result" (as opposed to an upcoming fixture).
// PLAYED = normal completed match with a real scoreline.
// WALKOVER = match awarded without being played out (no real score).
// Anything else (e.g. UPCOMING) is excluded.
const RESULT_STATUSES = new Set(['PLAYED', 'WALKOVER']);

app.get('/public-widget.css', (req, res) => {
  res.set('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.join(__dirname, 'public-widget.css'));
});

/**
 * Calls the real WRU API and returns only completed results for the
 * configured organisation, stripped down to the fields a public results
 * table actually needs (no internal IDs, no logos, no template metadata).
 */
async function fetchResults() {
  const { data } = await axios.get(WRU_API_URL, {
    params: {
      organisationId: ORGANISATION_ID,
      upcoming: false,
    },
    timeout: 15000,
  });

  if (!data || !Array.isArray(data.fixtures)) {
    throw new Error('Unexpected response shape from WRU API.');
  }

  const results = data.fixtures
    .filter((f) => RESULT_STATUSES.has(f.status))
    .map((f) => ({
      fixtureId: f.fixtureId,
      date: f.date,
      competitionName: f.competitionName,
      status: f.status, // 'PLAYED' or 'WALKOVER'
      homeTeam: {
        name: f.homeTeam.organisationName,
        teamType: f.homeTeam.teamTemplateName,
        score: f.homeTeam.score,
        tries: f.homeTeam.tryCount,
      },
      awayTeam: {
        name: f.awayTeam.organisationName,
        teamType: f.awayTeam.teamTemplateName,
        score: f.awayTeam.score,
        tries: f.awayTeam.tryCount,
      },
    }))
    // most recent first
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  return {
    results,
    organisationId: ORGANISATION_ID,
    fetchedAt: new Date().toISOString(),
  };
}

async function getResults({ forceRefresh = false } = {}) {
  const cacheKey = 'results';
  if (!forceRefresh) {
    const cached = cache.get(cacheKey);
    if (cached) return { ...cached, cached: true };
  }
  const fresh = await fetchResults();
  cache.set(cacheKey, fresh);
  return { ...fresh, cached: false };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function buildHtml(results) {
  let html = `<div class="wru-results">\n  <table class="wru-results__table">\n    <thead>\n      <tr>\n        <th>Date</th>\n        <th>Competition</th>\n        <th colspan="3">Result</th>\n      </tr>\n    </thead>\n    <tbody>\n`;

  results.forEach((r) => {
    const scoreOrLabel =
      r.status === 'WALKOVER'
        ? '<span class="wru-results__walkover">Walkover</span>'
        : `<span class="wru-results__score">${r.homeTeam.score} - ${r.awayTeam.score}</span>`;

    html += `      <tr>\n`;
    html += `        <td class="wru-results__date">${escapeHtml(formatDate(r.date))}</td>\n`;
    html += `        <td class="wru-results__competition">${escapeHtml(r.competitionName)}</td>\n`;
    html += `        <td class="wru-results__home">${escapeHtml(r.homeTeam.name)}</td>\n`;
    html += `        <td class="wru-results__score-cell">${scoreOrLabel}</td>\n`;
    html += `        <td class="wru-results__away">${escapeHtml(r.awayTeam.name)}</td>\n`;
    html += `      </tr>\n`;
  });

  html += `    </tbody>\n  </table>\n</div>`;
  return html;
}

// ---- ROUTES ---------------------------------------------------------------

// GET /results -> clean HTML fragment, just the results table
app.get('/results', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === 'true';
    const { results } = await getResults({ forceRefresh });
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', `public, max-age=${CACHE_TTL_SECONDS}`);
    res.send(buildHtml(results));
  } catch (err) {
    console.error(err);
    res.status(502).send('<!-- Could not load results -->');
  }
});

// GET /results.json -> same data as structured JSON
app.get('/results.json', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === 'true';
    const data = await getResults({ forceRefresh });
    res.set('Cache-Control', `public, max-age=${CACHE_TTL_SECONDS}`);
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: 'Could not load results', detail: err.message });
  }
});

// GET /embed.js -> single <script> tag for another website to include
app.get('/embed.js', (req, res) => {
  const apiBase = `${req.protocol}://${req.get('host')}`;
  const js = `
(function () {
  var containerId = 'wru-results-widget';
  var el = document.getElementById(containerId);
  if (!el) {
    console.error('[wru-results] No element with id="' + containerId + '" found on the page.');
    return;
  }
  el.innerHTML = 'Loading results...';
  fetch('${apiBase}/results')
    .then(function (r) { return r.text(); })
    .then(function (html) { el.innerHTML = html; })
    .catch(function (err) {
      el.innerHTML = 'Results are unavailable right now.';
      console.error('[wru-results] failed to load', err);
    });
})();
`.trim();
  res.set('Content-Type', 'application/javascript; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=3600');
  res.send(js);
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

// GET /embed-page -> a complete, self-contained HTML page showing just the
// results table. Designed to be put inside an <iframe> on another website
// (e.g. via Elementor's "HTML" widget or Custom Embed widget, which is
// available even on WordPress.com's free/personal plan, unlike <script> tags).
app.get('/embed-page', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === 'true';
    const { results } = await getResults({ forceRefresh });
    const tableHtml = buildHtml(results);

    const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Gorseinon RFC Results</title>
<style>
  /* Reset so the page sits flush inside an iframe with no odd spacing */
  html, body { margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    padding: 12px;
    background: #ffffff;
  }
  ${require('fs').readFileSync(path.join(__dirname, 'public-widget.css'), 'utf8')}
</style>
</head>
<body>
${tableHtml}
</body>
</html>`;

    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', `public, max-age=${CACHE_TTL_SECONDS}`);
    // Allow this page to be embedded in an iframe on any site (including
    // gorseinonrfc.com). Some hosts set X-Frame-Options: DENY by default;
    // we explicitly do NOT set that header here, so embedding is allowed.
    res.send(page);
  } catch (err) {
    console.error(err);
    res.status(502).send('<!DOCTYPE html><html><body style="font-family:sans-serif;padding:20px;color:#666;">Results are temporarily unavailable. Please try again later.</body></html>');
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`WRU Results API running on http://localhost:${PORT}`);
    console.log(`Try: http://localhost:${PORT}/results`);
  });
}

module.exports = { fetchResults, buildHtml, escapeHtml, formatDate, RESULT_STATUSES };
