'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { TavilySearch, SearchError } = require('../src/search/tavily');

test('search refuses to run without a credential', async () => {
  const search = new TavilySearch();
  await assert.rejects(() => search.search('test'), error => error instanceof SearchError && error.code === 'search_not_configured');
});

test('search bounds results and sends bearer auth', async () => {
  let request;
  const search = new TavilySearch({ apiKey: 'secret', fetchImpl: async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ results: [{ title: 'One' }] }) };
  } });
  const rows = await search.search('agent memory', { topic: 'news', timeRange: 'week', maxResults: 99 });
  assert.equal(rows.length, 1);
  assert.equal(JSON.parse(request.options.body).max_results, 20);
  assert.equal(request.options.headers.authorization, 'Bearer secret');
});
