// Fails when coverage is under the threshold or under the recorded baseline.
// Coverage exclusions: test files and generated code (*.gen.go).
import { readFileSync } from 'node:fs';

const THRESHOLD = 80;
const baseline = JSON.parse(readFileSync('coverage-baseline.json', 'utf8'));

const lcovSummary = (path) => JSON.parse(readFileSync(path, 'utf8')).total.lines.pct;

// Statement coverage of a Go profile. Blocks repeat once per tested package.
function goProfile(path) {
  const blocks = new Map();
  for (const line of readFileSync(path, 'utf8').split('\n').slice(1)) {
    const [block, statements, count] = line.split(' ');
    if (!count || block.includes('.gen.go:')) continue;
    const covered = blocks.get(block)?.covered || Number(count) > 0;
    blocks.set(block, { statements: Number(statements), covered });
  }
  let total = 0;
  let hit = 0;
  for (const { statements, covered } of blocks.values()) {
    total += statements;
    if (covered) hit += statements;
  }
  return total === 0 ? 0 : (hit / total) * 100;
}

const measured = {
  'web unit': lcovSummary('apps/web/coverage/coverage-summary.json'),
  'web e2e': lcovSummary('apps/web-e2e/coverage/web/coverage-summary.json'),
  'server unit': goProfile('apps/server/coverage/unit.out'),
  'server e2e': goProfile('apps/web-e2e/coverage/server.out'),
};

let failed = false;
for (const [name, value] of Object.entries(measured)) {
  const rounded = Math.floor(value * 10) / 10;
  const minimum = Math.max(THRESHOLD, baseline[name]);
  const ok = rounded >= minimum;
  failed ||= !ok;
  console.log(`${ok ? '✓' : '✗'} ${name}: ${rounded} % (minimum ${minimum} %)`);
}
process.exit(failed ? 1 : 0);
