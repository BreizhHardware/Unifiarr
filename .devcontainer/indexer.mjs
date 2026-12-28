// A fictional Newznab indexer for the disposable instances: it offers one
// release for whatever is searched. Its identifiers carry an API key, as those
// of some indexers do.
import { createServer } from 'node:http';

const nzb = `<?xml version="1.0" encoding="utf-8"?>
<nzb xmlns="http://www.newzbin.com/DTD/2003/nzb">
  <file poster="demo" date="1700000000" subject="demo (1/1)">
    <groups><group>alt.binaries.demo</group></groups>
    <segments><segment bytes="1000" number="1">demo@example.invalid</segment></segments>
  </file>
</nzb>`;

const escape = (text) => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

function feed(query) {
  const number = (name) => String(query.get(name) ?? 1).padStart(2, '0');
  const movie = query.get('t') === 'movie' || (query.get('cat') ?? '').startsWith('2');
  const words = (query.get('q') || 'Fictional Title 2020').replace(/[^\p{L}\p{N}]+/gu, '.');
  const episode = query.get('ep') ? `E${number('ep')}` : '';
  const title = movie
    ? `${words}.1080p.BluRay.x264-DEMO`
    : `${words}.S${number('season')}${episode}.720p.HDTV.x264-DEMO`;
  const link = `http://indexer:8080/get?id=${encodeURIComponent(title)}&apikey=not-a-real-indexer-key`;
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:newznab="http://www.newznab.com/DTD/2010/feeds/attributes/">
  <channel>
    <title>Fictional indexer</title>
    <item>
      <title>${escape(title)}</title>
      <guid isPermaLink="true">${escape(link)}</guid>
      <link>${escape(link)}</link>
      <pubDate>${new Date(Date.now() - 86_400_000).toUTCString()}</pubDate>
      <enclosure url="${escape(link)}" length="1500000000" type="application/x-nzb" />
      <newznab:attr name="category" value="${movie ? 2040 : 5040}" />
      <newznab:attr name="size" value="1500000000" />
    </item>
  </channel>
</rss>`;
}

const caps = `<?xml version="1.0" encoding="utf-8"?>
<caps>
  <limits max="100" default="100" />
  <searching>
    <search available="yes" supportedParams="q" />
    <tv-search available="yes" supportedParams="q,season,ep" />
    <movie-search available="yes" supportedParams="q" />
  </searching>
  <categories>
    <category id="2000" name="Movies"><subcat id="2040" name="HD" /></category>
    <category id="5000" name="TV"><subcat id="5040" name="HD" /></category>
  </categories>
</caps>`;

createServer((request, response) => {
  const url = new URL(request.url, 'http://indexer');
  if (url.pathname === '/get') {
    response.writeHead(200, { 'Content-Type': 'application/x-nzb' });
    return response.end(nzb);
  }
  response.writeHead(200, { 'Content-Type': 'application/rss+xml' });
  response.end(url.searchParams.get('t') === 'caps' ? caps : feed(url.searchParams));
}).listen(8080);
