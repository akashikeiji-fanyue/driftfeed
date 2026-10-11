'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mix, useful } = require('../src/mixer');

const row = (title, n = 120) => ({ title, url: `https://example.com/${encodeURIComponent(title)}`, content: 'x'.repeat(n), score: 0.5 });

test('rejects obvious navigation and thin results', () => {
  assert.equal(useful(row('Contact Us')), false);
  assert.equal(useful(row('A real article', 20)), false);
  assert.equal(useful(row('A real article')), true);
});

test('mix creates hot, personal, and explore lanes', () => {
  const result = mix([[row('Hot 1'), row('Hot 2')], [row('Personal 1'), row('Personal 2'), row('Personal 3')], [row('Explore 1'), row('Explore 2')]], ['hot q', 'personal q', 'explore q']);
  assert.deepEqual(result.map(item => item.lane), ['hot', 'hot', 'personal', 'personal', 'personal', 'explore']);
  assert.equal(result.at(-1).title, 'Explore 2');
});
