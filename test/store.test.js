'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FeedStore, FeedError, canonicalUrl } = require('../src/store');

const makeStore = () => new FeedStore(fs.mkdtempSync(path.join(os.tmpdir(), 'driftfeed-')));
const sample = (title, url, lane = 'personal') => ({ title, url, lane, source: 'example.com', summary: `${title} summary` });

test('canonical URL removes tracking and hash', () => {
  assert.equal(canonicalUrl('https://example.com/a?utm_source=x&keep=1#part'), 'https://example.com/a?keep=1');
});

test('batch de-duplicates equivalent URLs', () => {
  const store = makeStore();
  const result = store.createBatch({ items: [sample('One', 'https://example.com/a?utm_source=x'), sample('One again', 'https://example.com/a')] }, 'admin');
  assert.equal(result.items.length, 1);
  assert.equal(store.current().items.length, 1);
});

test('history exposes interaction state', () => {
  const store = makeStore();
  const batch = store.createBatch({ items: [sample('One', 'https://example.com/a', 'hot')] }, 'admin');
  const id = batch.items[0].id;
  store.recordEvent(id, { type: 'open' }, 'reader');
  store.recordEvent(id, { type: 'dwell', dwell_ms: 4321 }, 'reader');
  store.recordEvent(id, { type: 'save' }, 'reader');
  const item = store.history().items[0];
  assert.equal(item.interaction.open_count, 1);
  assert.equal(item.interaction.dwell_ms, 4321);
  assert.equal(item.interaction.saved, true);
});

test('hidden item leaves current feed', () => {
  const store = makeStore();
  const batch = store.createBatch({ items: [sample('One', 'https://example.com/a')] }, 'admin');
  store.recordEvent(batch.items[0].id, { type: 'hide' }, 'reader');
  assert.equal(store.current().items.length, 0);
});

test('only admin may curate', () => {
  const store = makeStore();
  assert.throws(() => store.setInterests({ interests: [] }, 'reader'), error => error instanceof FeedError && error.status === 403);
  assert.throws(() => store.createBatch({ items: [sample('One', 'https://example.com/a')] }, 'reader'), error => error instanceof FeedError && error.status === 403);
});

test('interest schema drops unknown private fields', () => {
  const store = makeStore();
  const view = store.setInterests({ interests: [{ label: 'Agent memory', query: 'local-first memory systems', weight: 1.2, private_body: 'do not keep' }] }, 'admin');
  assert.equal(view.interests[0].query, 'local-first memory systems');
  assert.equal('private_body' in view.interests[0], false);
});
