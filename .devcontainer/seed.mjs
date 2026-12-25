// Seeds the disposable test instances. Safe to run again.
const apiKey = process.env.SEED_API_KEY;

async function api(base, path, body) {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${base}${path}: ${response.status} ${await response.text()}`);
  }
  return response.json();
}

const libraries = [
  { app: 'Sonarr', url: 'http://sonarr:8989' },
  { app: 'Sonarr', url: 'http://sonarr-v5:8989', name: 'Sonarr v5' },
  { app: 'Radarr', url: 'http://radarr:7878', name: 'Radarr' },
  { app: 'Radarr', url: 'http://radarr-4k:7878', name: 'Radarr 4K' },
];

for (const { url } of libraries) {
  const folders = await api(url, '/api/v3/rootfolder');
  if (folders.length === 0) await api(url, '/api/v3/rootfolder', { path: '/media' });
  console.log(`✓ root folder on ${url}`);
}

// A few titles so that there is something to read. Looking them up asks the
// online metadata services. The same ones on two instances are grouped.
const titles = {
  Sonarr: { resource: 'series', id: 'tvdbId', terms: ['tvdb:73587'] },
  Radarr: { resource: 'movie', id: 'tmdbId', terms: ['tmdb:10331', 'tmdb:653'] },
};

for (const { app, url } of libraries) {
  const { resource, id, terms } = titles[app];
  const present = await api(url, `/api/v3/${resource}`);
  const [profile] = await api(url, '/api/v3/qualityprofile');
  for (const term of terms) {
    const [found] = await api(url, `/api/v3/${resource}/lookup?term=${encodeURIComponent(term)}`);
    if (!found) throw new Error(`${url}: nothing found for ${term}`);
    if (present.some((existing) => existing[id] === found[id])) continue;
    // Unmonitored and not searched: the instances have nothing to download.
    await api(url, `/api/v3/${resource}`, {
      ...found,
      qualityProfileId: profile.id,
      rootFolderPath: '/media',
      monitored: false,
      addOptions: { searchForMissingEpisodes: false, searchForMovie: false },
    });
    console.log(`✓ ${found.title} added to ${url}`);
  }
}

const prowlarr = 'http://prowlarr:9696';
const existing = await api(prowlarr, '/api/v1/applications');
const schemas = await api(prowlarr, '/api/v1/applications/schema');

for (const { app, url, name = app } of libraries) {
  if (existing.some((application) => application.name === name)) continue;
  const schema = schemas.find((candidate) => candidate.implementation === app);
  const values = { prowlarrUrl: prowlarr, baseUrl: url, apiKey };
  await api(prowlarr, '/api/v1/applications', {
    ...schema,
    name,
    syncLevel: 'fullSync',
    fields: schema.fields.map((field) =>
      field.name in values ? { ...field, value: values[field.name] } : field,
    ),
  });
  console.log(`✓ ${name} connected to Prowlarr`);
}

// The fictional indexer and a blackhole download client, so that releases can
// be searched and grabbed. The folders belong to the disposable volumes.
const providers = {
  indexer: {
    implementation: 'Newznab',
    name: 'Fictional indexer',
    values: { baseUrl: 'http://indexer:8080', apiKey: 'not-a-real-indexer-key' },
  },
  downloadclient: {
    implementation: 'UsenetBlackhole',
    name: 'Blackhole',
    values: { nzbFolder: '/media/blackhole/nzb', watchFolder: '/media/blackhole/watch' },
  },
};

for (const { url } of libraries) {
  // Radarr 4K keeps none, to show a search that finds nothing.
  if (url.includes('4k')) continue;
  for (const [resource, { implementation, name, values }] of Object.entries(providers)) {
    const present = await api(url, `/api/v3/${resource}`);
    if (present.some((provider) => provider.name === name)) continue;
    const schemas = await api(url, `/api/v3/${resource}/schema`);
    const schema = schemas.find((candidate) => candidate.implementation === implementation);
    await api(url, `/api/v3/${resource}`, {
      ...schema,
      name,
      enable: true,
      enableRss: true,
      enableAutomaticSearch: false,
      enableInteractiveSearch: true,
      fields: schema.fields.map((field) =>
        field.name in values ? { ...field, value: values[field.name] } : field,
      ),
    });
    console.log(`✓ ${name} added to ${url}`);
  }
}
