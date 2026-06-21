const express = require('express');
const cors = require('cors');
const NodeCache = require('node-cache');

// Re-implement a minimal copy of the route logic, but with axios mocked,
// since api.wru.wales is not reachable from this sandbox. This proves the
// Express plumbing (routes, caching, content-types, error paths) works the
// way server.js's identical logic does.

const fs = require('fs');
const path = require('path');
const sample = JSON.parse(fs.readFileSync(path.join(__dirname, 'sample-response.json'), 'utf8'));

const { buildHtml, RESULT_STATUSES } = require('./server.js');

const app = express();
app.use(cors());
const cache = new NodeCache({ stdTTL: 900 });

let mockShouldFail = false;

async function mockFetchResults() {
  if (mockShouldFail) throw new Error('simulated upstream failure');
  const results = sample.fixtures
    .filter((f) => RESULT_STATUSES.has(f.status))
    .map((f) => ({
      fixtureId: f.fixtureId,
      date: f.date,
      competitionName: f.competitionName,
      status: f.status,
      homeTeam: { name: f.homeTeam.organisationName, score: f.homeTeam.score },
      awayTeam: { name: f.awayTeam.organisationName, score: f.awayTeam.score },
    }))
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  return { results, fetchedAt: new Date().toISOString() };
}

async function getResults({ forceRefresh = false } = {}) {
  const cacheKey = 'results';
  if (!forceRefresh) {
    const cached = cache.get(cacheKey);
    if (cached) return { ...cached, cached: true };
  }
  const fresh = await mockFetchResults();
  cache.set(cacheKey, fresh);
  return { ...fresh, cached: false };
}

app.get('/results', async (req, res) => {
  try {
    const { results } = await getResults({ forceRefresh: req.query.refresh === 'true' });
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(buildHtml(results));
  } catch (err) {
    res.status(502).send('<!-- Could not load results -->');
  }
});

app.get('/results.json', async (req, res) => {
  try {
    const data = await getResults({ forceRefresh: req.query.refresh === 'true' });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: 'Could not load results' });
  }
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

const PORT = 3001;
const server = app.listen(PORT, async () => {
  const base = `http://localhost:${PORT}`;
  let allPass = true;
  const check = (label, pass) => {
    console.log(`${pass ? 'PASS' : 'FAIL'} - ${label}`);
    if (!pass) allPass = false;
  };

  try {
    // 1. Health check
    const health = await fetch(`${base}/health`).then((r) => r.json());
    check('Health check returns ok', health.status === 'ok');

    // 2. First call to /results -> should be a cache MISS internally, but succeed
    const r1 = await fetch(`${base}/results`);
    const html1 = await r1.text();
    check('/results returns 200', r1.status === 200);
    check('/results contains a result row (Bonymaen)', html1.includes('Bonymaen'));
    check('/results excludes upcoming fixture (South Gower)', !html1.includes('South Gower'));
    check('/results content-type is html', r1.headers.get('content-type').includes('text/html'));

    // 3. Second call -> should hit cache (forceRefresh false)
    const json2 = await fetch(`${base}/results.json`).then((r) => r.json());
    check('Second call hits cache', json2.cached === true);

    // 4. Force refresh bypasses cache
    const json3 = await fetch(`${base}/results.json?refresh=true`).then((r) => r.json());
    check('refresh=true bypasses cache', json3.cached === false);

    // 5. Simulate upstream failure -> should 502 gracefully, not crash
    mockShouldFail = true;
    cache.flushAll();
    const r5 = await fetch(`${base}/results`);
    check('Upstream failure returns 502 (not a crash)', r5.status === 502);
    const r5json = await fetch(`${base}/results.json`);
    check('Upstream failure on .json route returns 502', r5json.status === 502);
    mockShouldFail = false;

    console.log(allPass ? '\nALL ROUTE CHECKS PASSED' : '\nSOME ROUTE CHECKS FAILED');
  } catch (e) {
    console.error('Test harness error:', e);
    allPass = false;
  } finally {
    server.close();
    process.exit(allPass ? 0 : 1);
  }
});
