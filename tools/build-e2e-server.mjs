// Builds a coverage-instrumented server embedding the instrumented frontend.
// The release embed directory is restored afterwards.
import { execFileSync } from 'node:child_process';
import { cpSync, readdirSync, rmSync } from 'node:fs';

const embed = 'apps/server/internal/web/dist';
const clean = () => {
  for (const entry of readdirSync(embed)) {
    if (entry !== '.keep') rmSync(`${embed}/${entry}`, { recursive: true, force: true });
  }
};

clean();
cpSync('apps/web/dist-e2e', embed, { recursive: true });
try {
  execFileSync(
    'go',
    ['build', '-cover', '-coverpkg=./...', '-o', 'dist/unifiarr-e2e', './cmd/unifiarr'],
    { cwd: 'apps/server', stdio: 'inherit' },
  );
} finally {
  clean();
}
