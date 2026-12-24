// Regenerates the types of the upstream APIs from their OpenAPI files, at the
// versions below: TypeScript for the whole APIs, Go for what the server reads.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const specs = [
  ['sonarr-v3', 'Sonarr/Sonarr', 'v4.0.20.3012', 'src/Sonarr.Api.V3'],
  ['sonarr-v5', 'Sonarr/Sonarr', 'v5.0.0.3190', 'src/Sonarr.Api.V5'],
  ['radarr-v3', 'Radarr/Radarr', 'v7.1.2.11103', 'src/Radarr.Api.V3'],
  ['prowlarr-v1', 'Prowlarr/Prowlarr', 'v3.2.1.5871', 'src/Prowlarr.Api.V1'],
];
const openapiTypescript = 'openapi-typescript@7.13.0';
const oapiCodegen = 'github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@v2.9.0';

const directory = mkdtempSync(join(tmpdir(), 'openapi-'));
mkdirSync('libs/api-types/src', { recursive: true });
for (const [name, repository, tag, folder] of specs) {
  const url = `https://raw.githubusercontent.com/${repository}/${tag}/${folder}/openapi.json`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const spec = join(directory, `${name}.json`);
  writeFileSync(spec, await response.text());

  const types = resolve(`libs/api-types/src/${name}.d.ts`);
  // Run outside the workspace, which the tool is not a dependency of.
  execFileSync('pnpm', ['dlx', openapiTypescript, spec, '-o', types], {
    cwd: directory,
    stdio: 'inherit',
  });

  const packageName = name.replace('-', '');
  const output = `internal/upstream/${packageName}`;
  mkdirSync(`apps/server/${output}`, { recursive: true });
  const settings = join(directory, `${name}.yaml`);
  writeFileSync(
    settings,
    `package: ${packageName}\noutput: ${output}/types.gen.go\ngenerate:\n  models: true\n` +
      'output-options:\n  include-tags: [Health, System, Series, Movie]\n',
  );
  execFileSync('go', ['run', oapiCodegen, '-config', settings, spec], {
    cwd: 'apps/server',
    stdio: 'inherit',
    env: { ...process.env, GOWORK: 'off' },
  });
}
rmSync(directory, { recursive: true });
