const fs = require('fs');
const path = require('path');

const { buildHtml, RESULT_STATUSES } = require('./server.js');

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'sample-response.json'), 'utf8'));

// Replicate the same transform server.js does, without the network call
const results = raw.fixtures
  .filter((f) => RESULT_STATUSES.has(f.status))
  .map((f) => ({
    fixtureId: f.fixtureId,
    date: f.date,
    competitionName: f.competitionName,
    status: f.status,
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
  .sort((a, b) => new Date(b.date) - new Date(a.date));

const html = buildHtml(results);
console.log(html);

console.log('\n--- VALIDATION ---');
const checks = {
  'Total fixtures in raw sample: 6':            raw.fixtures.length === 6,
  'Filtered results count: 5 (excludes 1 UPCOMING)': results.length === 5,
  'UPCOMING fixture (566280) excluded':         !html.includes('South Gower'),
  'PLAYED result included (Bonymaen)':          html.includes('Bonymaen'),
  'PLAYED result included (Aberystwyth)':       html.includes('Aberystwyth'),
  'WALKOVER result included (Pencoed)':         html.includes('Pencoed'),
  'WALKOVER labeled as "Walkover" not "0 - 0"': html.includes('Walkover') && !html.includes('>0 - 0<'),
  'Real scorelines present (12 - 40)':          html.includes('12') && html.includes('40'),
  'No internal IDs leaked (orgId)':             !html.includes('orgId') && !html.includes('182'),
  'No logo URLs leaked':                        !html.includes('.png'),
  'No raw template metadata leaked':            !html.includes('teamTemplateId'),
  'Sorted most-recent-first (Bonymaen before Aberystwyth)':
    html.indexOf('Bonymaen') < html.indexOf('Aberystwyth'),
  'Competition name shown':                     html.includes('WRU Men') && html.includes('National League'),
};

let allPass = true;
for (const [label, pass] of Object.entries(checks)) {
  console.log(`${pass ? 'PASS' : 'FAIL'} - ${label}`);
  if (!pass) allPass = false;
}
console.log(allPass ? '\nALL CHECKS PASSED' : '\nSOME CHECKS FAILED');
process.exit(allPass ? 0 : 1);
