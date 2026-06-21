const fs = require('fs');
const path = require('path');
const { buildHtml, RESULT_STATUSES } = require('./server.js');

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'sample-response.json'), 'utf8'));

const results = raw.fixtures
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

const tableHtml = buildHtml(results);
const css = fs.readFileSync(path.join(__dirname, 'public-widget.css'), 'utf8');

const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Gorseinon RFC Results</title>
<style>
  html, body { margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; padding: 12px; background: #ffffff; }
  ${css}
</style>
</head>
<body>
${tableHtml}
</body>
</html>`;

fs.writeFileSync(path.join(__dirname, 'preview.html'), page);

console.log('--- VALIDATION ---');
const checks = {
  'Valid DOCTYPE present':            page.startsWith('<!DOCTYPE html>'),
  'Has viewport meta (mobile-friendly)': page.includes('viewport'),
  'No margin/padding on html/body (sits flush in iframe)': page.includes('margin: 0; padding: 0;'),
  'Results table present':            page.includes('wru-results__table'),
  'Real result shown (Bonymaen)':     page.includes('Bonymaen'),
  'Upcoming fixture excluded (South Gower)': !page.includes('South Gower'),
  'CSS embedded inline (no external request needed)': page.includes('.wru-results__score'),
};
let allPass = true;
for (const [label, pass] of Object.entries(checks)) {
  console.log(`${pass ? 'PASS' : 'FAIL'} - ${label}`);
  if (!pass) allPass = false;
}
console.log(allPass ? '\nALL CHECKS PASSED - preview.html written' : '\nSOME CHECKS FAILED');
process.exit(allPass ? 0 : 1);
