'use strict';

function hostname(value) {
  try { return new URL(value).hostname; } catch { return ''; }
}

function useful(row) {
  const title = String(row?.title || '').trim();
  const content = String(row?.content || '').trim();
  if (!title || !row?.url || content.length < 80) return false;
  if (/^(contact us|home|login|sign in|privacy policy)$/i.test(title)) return false;
  return true;
}

function normalize(row, { lane, topic, reason }) {
  return {
    title: row.title,
    url: row.url,
    summary: row.content,
    source: hostname(row.url),
    published_at: row.published_date || null,
    lane,
    topic,
    reason,
    search_score: row.score
  };
}

function pick(rows, count, options, { reverse = false } = {}) {
  const filtered = (Array.isArray(rows) ? rows : []).filter(useful);
  const source = reverse ? [...filtered].reverse() : filtered;
  return source.slice(0, count).map(row => normalize(row, options));
}

function mix(results, queries, { hot = 2, personal = 3, explore = 1 } = {}) {
  const items = [];
  items.push(...pick(results[0], hot, { lane: 'hot', topic: queries[0], reason: 'recent' }));
  items.push(...pick(results[1], personal, { lane: 'personal', topic: queries[1], reason: 'interest' }));
  if (explore && results[2]) {
    items.push(...pick(results[2], explore, { lane: 'explore', topic: queries[2], reason: 'outside-main-interests' }, { reverse: true }));
  }
  return items;
}

module.exports = { mix, useful };
