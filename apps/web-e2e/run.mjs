// Runs the Playwright suite, then turns the collected coverage into reports.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';

rmSync('coverage', { recursive: true, force: true });
mkdirSync('coverage/go', { recursive: true });

const run = (command, args) => spawnSync(command, args, { stdio: 'inherit', shell: false }).status;

const tests = run('playwright', ['test']);
if (tests !== 0) process.exit(tests ?? 1);

execFileSync(
  'go',
  ['tool', 'covdata', 'textfmt', '-i=../web-e2e/coverage/go', '-o=../web-e2e/coverage/server.out'],
  { cwd: '../server', stdio: 'inherit' },
);

process.exit(
  run('nyc', [
    'report',
    '--cwd=../web',
    '--temp-dir=../web-e2e/coverage/istanbul',
    '--report-dir=../web-e2e/coverage/web',
    '--reporter=text-summary',
    '--reporter=lcov',
    '--reporter=json-summary',
  ]) ?? 1,
);
