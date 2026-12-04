const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const KEY = process.env.YOUTUBE_API_KEY || '';
const TTL = 15 * 60 * 1000;
const cache = new Map();

try {
  const env = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
  for (const line of env.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}
const API_KEY = process.env.YOUTUBE_API_KEY || KEY;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.json': 'application/json; charset=utf-8'
};
const INSTANCES = (process.env.INVIDIOUS_INSTANCES || [
  'https://inv.nadeko.net',
  'https://yewtu.be',
  'https://invidious.nerdvpn.de',
  'https://invidious.privacyredirect.com'
].join(',')).split(',').map(x => x.trim().replace(/\/+$/, '')).filter(Boolean);

const decode = s => String(s || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'")
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const seconds = d => {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d || '') || [];
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
};
const thumbnail = t => t && (t.maxres || t.standard || t.high || t.medium || t.default || {}).url || '';
const cleanArtist = s => decode(s).replace(/ - Topic$/, '');
const cacheGet = key => {
  const v = cache.get(key);
  if (v && Date.now() - v.time < TTL) return v.value;
  if (v) cache.delete(key);
};
const cacheSet = (key, value) => {
  if (cache.size > 400) cache.clear();
  cache.set(key, { time: Date.now(), value });
};

async function fetchJson(url, timeout = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const r = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'CrimsonMusic/1.1' } });
    if (!r.ok) throw new Error(`Provider returned HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}
async function official(endpoint, params) {
  const key = endpoint + JSON.stringify(params);
  const hit = cacheGet(key);
  if (hit) return hit;
  if (!API_KEY) throw new Error('YouTube API key is not configured');
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [k, v] of Object.entries({ ...params, key: API_KEY })) url.searchParams.set(k, v);
  const data = await fetchJson(url);
  cacheSet(key, data);
  return data;
}
async function invidious(pathname, params = {}) {
  const key = 'iv:' + pathname + JSON.stringify(params);
  const hit = cacheGet(key);
  if (hit) return hit;
  let last;
  for (const base of INSTANCES) {
    try {
      const url = new URL(base + pathname);
      for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, v);
      const data = await fetchJson(url);
      cacheSet(key, data);
      return data;
    } catch (e) { last = e; }
  }
  throw new Error(`All no-key music providers are unavailable. Try again later or set INVIDIOUS_INSTANCES. ${last ? last.message : ''}`);
}
function mapOfficial(v) {
  return { id: v.id, title: decode(v.snippet.title), artist: cleanArtist(v.snippet.channelTitle),
    thumb: thumbnail(v.snippet.thumbnails), dur: seconds(v.contentDetails?.duration) };
}
function mapInvidious(v) {
  return { id: v.videoId || v.video_id || v.id, title: decode(v.title),
    artist: cleanArtist(v.author || v.authorName || 'YouTube'),
    thumb: v.videoThumbnails?.find(x => x.quality === 'high')?.url ||
      v.videoThumbnails?.[0]?.url || v.thumbnails?.[0]?.url || '',
    dur: Number(v.lengthSeconds || v.duration || 0) };
}
const embeddable = v => v && v.id && v.title && Number(v.dur) > 0;
async function officialDetails(ids) {
  if (!ids.length) return [];
  const j = await official('videos', { part: 'snippet,contentDetails,status', id: ids.join(',') });
  return (j.items || []).filter(v => v.status?.embeddable !== false)
    .map(mapOfficial).filter(embeddable);
}

function durationText(s) {
  const parts = String(s || '').split(':').map(Number);
  if (!parts.length || parts.some(Number.isNaN)) return 0;
  return parts.reduce((n, v) => n * 60 + v, 0);
}
function collectRenderers(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.videoRenderer) out.push(node.videoRenderer);
  if (node.playlistRenderer) out.push(node.playlistRenderer);
  if (node.channelRenderer) out.push(node.channelRenderer);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(x => collectRenderers(x, out));
    else if (value && typeof value === 'object') collectRenderers(value, out);
  }
  return out;
}
async function youtubeNoKeySearch(term, type = 'songs') {
  const payload = {
    context: { client: { clientName: 'WEB', clientVersion: '2.20261201.01.00',
      hl: 'en', gl: 'US' } },
    query: term
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let response;
  try {
    const r = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
      body: JSON.stringify(payload)
    });
    if (!r.ok) throw new Error(`YouTube search returned HTTP ${r.status}`);
    response = await r.json();
  } finally { clearTimeout(timer); }
  const renderers = collectRenderers(response);
  if (type === 'artists' || type === 'albums') {
    return renderers.filter(x => type === 'artists' ? x.channelId : x.playlistId)
      .slice(0, 15).map(x => ({
        kind: type === 'artists' ? 'artist' : 'album',
        id: x.channelId || x.playlistId,
        title: x.title?.simpleText || x.title?.runs?.[0]?.text || '',
        artist: x.shortBylineText?.runs?.[0]?.text || '',
        thumb: x.thumbnail?.thumbnails?.at(-1)?.url || ''
      })).filter(x => x.id && x.title);
  }
  return renderers.filter(x => x.videoId).map(x => ({
    id: x.videoId,
    title: x.title?.runs?.map(r => r.text).join('') || x.title?.simpleText || '',
    artist: x.ownerText?.runs?.map(r => r.text).join('') || x.shortBylineText?.runs?.map(r => r.text).join('') || 'YouTube',
    thumb: x.thumbnail?.thumbnails?.at(-1)?.url || '',
    dur: durationText(x.lengthText?.simpleText)
  })).filter(embeddable).slice(0, 20);
}

async function search(q) {
  const term = String(q.get('q') || '').slice(0, 100).trim();
  const type = q.get('type') || 'songs';
  if (!term) return { items: [] };
  if (API_KEY) {
    if (type === 'artists') {
      const j = await official('search', { part: 'snippet', type: 'channel', q: term + ' music', maxResults: 12 });
      return { items: (j.items || []).map(i => ({ kind: 'artist', id: i.id.channelId,
        title: cleanArtist(i.snippet.title), thumb: thumbnail(i.snippet.thumbnails) })) };
    }
    if (type === 'albums') {
      const j = await official('search', { part: 'snippet', type: 'playlist', q: term + ' album', maxResults: 12 });
      return { items: (j.items || []).map(i => ({ kind: 'album', id: i.id.playlistId,
        title: decode(i.snippet.title), artist: cleanArtist(i.snippet.channelTitle), thumb: thumbnail(i.snippet.thumbnails) })) };
    }
    const j = await official('search', { part: 'snippet', type: 'video', videoCategoryId: '10',
      videoEmbeddable: 'true', maxResults: 20, q: type === 'videos' ? term + ' official music video' : term });
    return { items: await officialDetails((j.items || []).map(i => i.id.videoId)) };
  }

  if (type === 'artists' || type === 'albums') {
    try {
      const j = await invidious('/api/v1/search', { q: type === 'artists' ? term + ' music' : term + ' album',
        type: type === 'artists' ? 'channel' : 'playlist' });
      return { items: (j || []).slice(0, 15).map(i => ({
        kind: type === 'artists' ? 'artist' : 'album',
        id: i.authorId || i.author_id || i.playlistId || i.playlist_id || i.id,
        title: decode(i.author || i.title || i.authorName || ''),
        artist: cleanArtist(i.author || ''), thumb: i.authorThumbnails?.at(-1)?.url || i.playlistThumbnail || ''
      })).filter(i => i.id) };
    } catch { return { items: await youtubeNoKeySearch(term, type) }; }
  }
  const query = type === 'videos' ? term + ' official music video' : term;
  try {
    const j = await invidious('/api/v1/search', { q: query, type: 'video' });
    return { items: (j || []).map(mapInvidious).filter(embeddable).slice(0, 20) };
  } catch {
    return { items: await youtubeNoKeySearch(query, type) };
  }
}
async function trending(q) {
  const region = String(q.get('region') || 'US').slice(0, 2).toUpperCase();
  if (API_KEY) {
    const j = await official('videos', { part: 'snippet,contentDetails,status', chart: 'mostPopular',
      videoCategoryId: '10', regionCode: region, maxResults: 20 });
    return { items: (j.items || []).filter(v => v.status?.embeddable !== false)
      .map(mapOfficial).filter(embeddable) };
  }
  try {
    const j = await invidious('/api/v1/trending', { region, type: 'Music' });
    return { items: (j || []).map(mapInvidious).filter(embeddable).slice(0, 20) };
  } catch {
    try {
      const j = await invidious('/api/v1/search', { q: 'popular music hits', type: 'video' });
      return { items: (j || []).map(mapInvidious).filter(embeddable).slice(0, 20) };
    } catch {
      return { items: await youtubeNoKeySearch('popular music hits', 'songs') };
    }
  }
}
const H = {
  search,
  trending,
  async playlist(q) {
    const id = String(q.get('id') || '');
    if (!id) return { items: [] };
    if (API_KEY) {
      const j = await official('playlistItems', { part: 'contentDetails', playlistId: id, maxResults: 50 });
      return { items: await officialDetails((j.items || []).map(i => i.contentDetails.videoId)) };
    }
    const j = await invidious(`/api/v1/playlists/${encodeURIComponent(id)}`);
    return { items: (j.videos || []).map(mapInvidious).filter(embeddable).slice(0, 50) };
  },
  async suggest(q) {
    const url = new URL('https://suggestqueries.google.com/complete/search');
    url.searchParams.set('client', 'firefox'); url.searchParams.set('ds', 'yt');
    url.searchParams.set('q', String(q.get('q') || '').slice(0, 80));
    const j = await fetchJson(url);
    return { items: (j[1] || []).slice(0, 8) };
  },
  async status() {
    return { mode: API_KEY ? 'YouTube Data API (configured)' : 'No-key public provider',
      apiKeyRequired: false, note: API_KEY ? 'Using your configured YouTube API key.' :
        'Search and discovery use public Invidious instances. Availability can vary.' };
  }
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': 'same-origin' });
  res.end(body);
}
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'Method not allowed' }));
    if (url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5);
      if (!Object.hasOwn(H, name)) return send(res, 404, JSON.stringify({ error: 'Not found' }));
      try { return send(res, 200, JSON.stringify(await H[name](url.searchParams))); }
      catch (e) { return send(res, 502, JSON.stringify({ error: e.message || 'Provider request failed' })); }
    }
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Bad request', 'text/plain; charset=utf-8'); }
    if (pathname === '/') pathname = '/index.html';
    const file = path.resolve(ROOT, '.' + pathname);
    if (!file.startsWith(ROOT + path.sep) || !(file === path.join(ROOT, 'index.html') ||
      file.startsWith(path.join(ROOT, 'src') + path.sep))) {
      return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
    }
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, 'Not found', 'text/plain; charset=utf-8');
      send(res, 200, data, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
    });
  } catch { send(res, 400, 'Bad request', 'text/plain; charset=utf-8'); }
}).listen(PORT, () => console.log(`Crimson running at http://localhost:${PORT} (${API_KEY ? 'YouTube API mode' : 'no-key mode'})`));
