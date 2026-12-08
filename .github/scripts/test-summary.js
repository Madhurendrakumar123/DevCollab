#!/usr/bin/env node
// Prints (and, on GitHub Actions, publishes to the job summary) how many tests ran, passed, failed and were SKIPPED,
// from a `jest --json` report. A skipped test is listed by name and fails the step unless ALLOW_SKIPPED=1, so a test that
// silently stops running (e.g. a database-gated suite whose environment variable was dropped) cannot go unnoticed.
const fs = require('fs');

const file = process.argv[2] || 'jest-results.json';
if (!fs.existsSync(file)) { console.error(`::error::${file} not found - jest did not produce a report`); process.exit(1); }
const r = JSON.parse(fs.readFileSync(file, 'utf8'));

const skipped = [];
for (const suite of r.testResults || []) {
  const rel = suite.name.replace(`${process.cwd()}/`, '');
  for (const t of suite.assertionResults || []) if (t.status === 'pending' || t.status === 'skipped') skipped.push(`${rel} :: ${t.fullName}`);
  if (!(suite.assertionResults || []).length && suite.status === 'failed') skipped.push(`${rel} :: (suite failed to run)`);
}
const lines = [
  '### Server tests',
  `| total | passed | failed | skipped | suites |`, `|---|---|---|---|---|`,
  `| ${r.numTotalTests} | ${r.numPassedTests} | ${r.numFailedTests} | ${r.numPendingTests} | ${r.numPassedTestSuites}/${r.numTotalTestSuites} passed |`,
];
if (skipped.length) lines.push('', '**Skipped / not run:**', ...skipped.map((s) => `- ${s}`));
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);

if (skipped.length && process.env.ALLOW_SKIPPED !== '1') {
  console.error(`::error::${skipped.length} test(s) were skipped. Fix the environment so they run, or set ALLOW_SKIPPED=1 for a deliberate skip.`);
  process.exit(1);
}
