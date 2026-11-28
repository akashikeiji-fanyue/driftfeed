'use strict';

const http = require('node:http');
const { URL } = require('node:url');
const { FeedStore, FeedError } = require('./store');
const { TavilySearch, SearchError } = require('./search/tavily');
const { mix } = require('./mixer');

const store = new FeedStore(process.env.DRIFTFEED_DATA_DIR || './runtime');
const search = new TavilySearch({ apiKey: process.env.TAVILY_API_KEY });
const adminToken = process.env.DRIFTFEED_ADMIN_TOKEN || '';
const readerToken = process.env.DRIFTFEED_READER_TOKEN || '';

function actor(req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (adminToken && token === adminToken) return 'admin';
  if (readerToken && token === readerToken) return 'reader';
  return null;
}

function send(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

function body(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 500000) reject(new FeedError(413, 'body_too_large'));
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new FeedError(400, 'invalid_json')); }
    });
    req.on('error', reject);
  });
}

const limit = (url, fallback, max) => Math.max(1, Math.min(max, Number(url.searchParams.get('limit')) || fallback));

async function refresh(input, role) {
  if (role !== 'admin') throw new FeedError(403, 'admin_required');
  if (!search.configured) throw new SearchError(503, 'search_not_configured');
  const interests = store.interestView().interests.filter(row => row.weight > -1).sort((a, b) => b.weight - a.weight);
  const selected = (Array.isArray(input.queries) ? input.queries : interests.map(row => row.query)).slice(0, 2);
  const queries = [input.hot_query || 'important technology and AI news today', ...selected].filter(Boolean).slice(0, 3);
  const settled = await Promise.allSettled(queries.map((query, index) => search.search(query, {
    topic: index === 0 ? 'news' : 'general',
    timeRange: index === 0 ? 'day' : 'week',
    maxResults: 10
  })));
  const results = settled.map(result => result.status === 'fulfilled' ? result.value : []);
  const items = mix(results, queries, { hot: 2, personal: queries.length > 2 ? 3 : 4, explore: queries.length > 2 ? 1 : 0 });
  if (!items.length) throw new SearchError(502, 'no_search_results');
  return store.createBatch({ items, strategy: 'mixed-window-v1', search_requests: queries.length }, role);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/health') return send(res, 200, { ok: true, service: 'driftfeed', search_configured: search.configured });
  const role = actor(req);
  if (!role) return send(res, 401, { ok: false, error: 'unauthorized' });
  try {
    if (req.method === 'GET' && url.pathname === '/api/feed/current') return send(res, 200, store.current(limit(url, 6, 12)));
    if (req.method === 'GET' && url.pathname === '/api/feed/history') return send(res, 200, store.history(limit(url, 50, 200)));
    if (req.method === 'GET' && url.pathname === '/api/feed/interests') return send(res, 200, store.interestView());
    if (req.method === 'PUT' && url.pathname === '/api/feed/interests') return send(res, 200, store.setInterests(await body(req), role));
    if (req.method === 'POST' && url.pathname === '/api/feed/batches') return send(res, 201, store.createBatch(await body(req), role));
    if (req.method === 'POST' && url.pathname === '/api/feed/refresh') return send(res, 201, await refresh(await body(req), role));
    const match = url.pathname.match(/^\/api\/feed\/items\/([^/]+)\/events$/);
    if (match && req.method === 'POST') return send(res, 201, store.recordEvent(match[1], await body(req), role));
    return send(res, 404, { ok: false, error: 'not_found' });
  } catch (error) {
    return send(res, error.status || 500, { ok: false, error: error.code || 'feed_error' });
  }
});

server.listen(Number(process.env.PORT || process.env.DRIFTFEED_PORT || 4746), '0.0.0.0');

