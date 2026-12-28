// Seeds the disposable test instances. Safe to run again.
import { chownSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const apiKey = process.env.SEED_API_KEY;

async function api(base, path, body, method = body ? 'POST' : 'GET') {
  const response = await fetch(base + path, {
    method,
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
  Radarr: { resource: 'movie', id: 'tmdbId', terms: ['tmdb:10331', 'tmdb:653', 'tmdb:19'] },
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

// A tiny video for one episode and one movie, so that files can be corrected,
// renamed and deleted. The applications refuse a file without an audio track.
function video() {
  const u32 = (...values) => {
    const buffer = Buffer.alloc(values.length * 4);
    values.forEach((value, index) => buffer.writeUInt32LE(value, index * 4));
    return buffer;
  };
  const u16 = (...values) => {
    const buffer = Buffer.alloc(values.length * 2);
    values.forEach((value, index) => buffer.writeUInt16LE(value, index * 2));
    return buffer;
  };
  const text = (value) => Buffer.from(value, 'latin1');
  const chunk = (id, data) =>
    Buffer.concat([text(id), u32(data.length), data, Buffer.alloc(data.length % 2)]);
  const list = (type, ...parts) => chunk('LIST', Buffer.concat([text(type), ...parts]));
  // An AVI of 25 minutes: one 16x16 picture and a second of silence, per second.
  const [seconds, width, rate] = [1500, 16, 1000];
  const frame = width * width * 3;
  const stream = (type, codec, scale, perSecond, length, size, sample, format) =>
    list(
      'strl',
      chunk(
        'strh',
        Buffer.concat([
          text(type),
          text(codec),
          u32(0, 0, 0, scale, perSecond, 0, length, size, 0, sample),
          u16(0, 0, 0, 0),
        ]),
      ),
      chunk('strf', format),
    );
  const header = list(
    'hdrl',
    chunk(
      'avih',
      u32(1_000_000, frame + rate, 0, 0, seconds, 0, 2, frame, width, width, 0, 0, 0, 0),
    ),
    stream(
      'vids',
      'DIB ',
      1,
      1,
      seconds,
      frame,
      0,
      Buffer.concat([u32(40, width, width), u16(1, 24), u32(0, frame, 0, 0, 0, 0)]),
    ),
    stream(
      'auds',
      '\0\0\0\0',
      1,
      rate,
      seconds * rate,
      rate,
      1,
      Buffer.concat([u16(1, 1), u32(rate, rate), u16(1, 8)]),
    ),
  );
  const second = Buffer.concat([
    chunk('00db', Buffer.alloc(frame)),
    chunk('01wb', Buffer.alloc(rate, 128)),
  ]);
  const movie = list('movi', ...Array(seconds).fill(second));
  return chunk('RIFF', Buffer.concat([text('AVI '), header, movie]));
}

const files = [
  {
    url: 'http://sonarr:8989',
    volume: '/media-sonarr',
    name: 'Season 1/the.twilight.zone.s01e01.hdtv-720p.mkv',
  },
  {
    url: 'http://sonarr-v5:8989',
    volume: '/media-sonarr-v5',
    name: 'Season 1/the.twilight.zone.s01e01.hdtv-720p.mkv',
  },
  { url: 'http://radarr:7878', volume: '/media-radarr', name: 'metropolis.1927.bluray-1080p.mkv' },
];

for (const { url, volume, name } of files) {
  const sonarr = url.includes('sonarr');
  const [resource, key, external, id] = sonarr
    ? ['series', 'seriesId', 'tvdbId', 73587]
    : ['movie', 'movieId', 'tmdbId', 19];
  // Renaming has to be on for the applications to propose new names.
  const naming = await api(url, '/api/v3/config/naming');
  const option = sonarr ? 'renameEpisodes' : 'renameMovies';
  if (!naming[option]) {
    await api(url, `/api/v3/config/naming/${naming.id}`, { ...naming, [option]: true }, 'PUT');
  }
  const title = (await api(url, `/api/v3/${resource}`)).find((item) => item[external] === id);
  const present = () =>
    api(url, `/api/v3/${sonarr ? 'episodefile' : 'moviefile'}?${key}=${title.id}`);
  if ((await present()).length > 0) continue;
  const path = `${title.path.replace(/^\/media/, volume)}/${name}`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, video());
  for (let folder = path; folder !== volume; folder = dirname(folder))
    chownSync(folder, 1000, 1000);
  await api(url, '/api/v3/command', {
    name: sonarr ? 'RescanSeries' : 'RescanMovie',
    [key]: title.id,
  });
  for (let attempt = 0; (await present()).length === 0; attempt += 1) {
    if (attempt === 30) throw new Error(`${url}: the file of ${title.title} was not imported`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  console.log(`✓ a file for ${title.title} on ${url}`);
}
