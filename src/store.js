'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

class FeedError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

const now = () => new Date().toISOString();
const clone = value => JSON.parse(JSON.stringify(value));
const clean = (value, max = 5000) => String(value ?? '').trim().slice(0, max);
const makeId = prefix => `${prefix}_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
const lanes = new Set(['hot', 'personal', 'explore']);
const eventTypes = new Set(['open', 'dwell', 'save', 'unsave', 'like', 'dislike', 'hide']);
const initial = () => ({ version: 1, updated_at: now(), batches: [], items: [], events: [], interests: [], audit: [] });

function atomicWrite(file, value) {
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, file);
}

function canonicalUrl(value) {
  try {
    const url = new URL(clean(value, 4000));
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref$)/i.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch { return ''; }
}

function fingerprint(input) {
  const url = canonicalUrl(input.url);
  const fallback = `${clean(input.source, 200).toLowerCase()}\u0000${clean(input.title, 500).toLowerCase().replace(/\s+/g, ' ')}`;
  return crypto.createHash('sha256').update(url || fallback).digest('hex');
}

class FeedStore {
  constructor(runtimeDir) {
    this.file = path.join(runtimeDir, 'feed.json');
    fs.mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
    if (!fs.existsSync(this.file)) atomicWrite(this.file, initial());
  }

  read() { return { ...initial(), ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; }

  write(state, actor, action, target) {
    state.updated_at = now();
    state.audit.unshift({ id: makeId('audit'), actor, action, target, at: state.updated_at });
    state.audit = state.audit.slice(0, 1000);
    atomicWrite(this.file, state);
  }

  decorate(state, item) {
    const events = state.events.filter(row => row.item_id === item.id);
    const latest = type => events.find(row => row.type === type) || null;
    const opened = events.filter(row => row.type === 'open');
    return {
      ...clone(item),
      interaction: {
        opened: opened.length > 0,
        open_count: opened.length,
        last_opened_at: opened[0]?.created_at || null,
        saved: Boolean(latest('save')) && (!latest('unsave') || latest('save').created_at > latest('unsave').created_at),
        liked: Boolean(latest('like')) && (!latest('dislike') || latest('like').created_at > latest('dislike').created_at),
        disliked: Boolean(latest('dislike')) && (!latest('like') || latest('dislike').created_at > latest('like').created_at),
        hidden: Boolean(latest('hide')),
        dwell_ms: events.filter(row => row.type === 'dwell').reduce((sum, row) => sum + (row.dwell_ms || 0), 0)
      }
    };
  }

  current(limit = 6) {
    const state = this.read();
    const batch = state.batches.find(row => row.status === 'ready') || null;
    if (!batch) return { ok: true, updated_at: state.updated_at, batch: null, items: [] };
    const items = batch.item_ids.map(id => state.items.find(row => row.id === id)).filter(Boolean)
      .map(row => this.decorate(state, row)).filter(row => !row.interaction.hidden).slice(0, limit);
    return { ok: true, updated_at: state.updated_at, batch: clone(batch), items };
  }

  history(limit = 50) {
    const state = this.read();
    const openedAt = new Map();
    state.events.filter(row => row.type === 'open').forEach(row => {
      if (!openedAt.has(row.item_id)) openedAt.set(row.item_id, row.created_at);
    });
    const items = state.items.filter(row => openedAt.has(row.id))
      .sort((a, b) => openedAt.get(b.id).localeCompare(openedAt.get(a.id))).slice(0, limit)
      .map(row => this.decorate(state, row));
    return { ok: true, updated_at: state.updated_at, items };
  }

  interestView() {
    const state = this.read();
    return { ok: true, updated_at: state.updated_at, interests: clone(state.interests) };
  }

  setInterests(input, actor) {
    if (actor !== 'admin') throw new FeedError(403, 'admin_required');
    const values = Array.isArray(input.interests) ? input.interests : [];
    const interests = values.slice(0, 24).map((entry, index) => ({
      id: clean(entry.id, 120) || `interest_${index + 1}`,
      label: clean(entry.label, 160),
      query: clean(entry.query, 500),
      weight: Math.max(-2, Math.min(2, Number(entry.weight) || 0)),
      source: clean(entry.source, 40) || 'manual'
    })).filter(row => row.label && row.query);
    const state = this.read();
    state.interests = interests;
    this.write(state, actor, 'set_interests', String(interests.length));
    return this.interestView();
  }

  createBatch(input, actor) {
    if (actor !== 'admin') throw new FeedError(403, 'admin_required');
    const incoming = Array.isArray(input.items) ? input.items : [];
    if (!incoming.length) throw new FeedError(400, 'items_required');
    const state = this.read();
    const itemIds = [];
    for (const raw of incoming.slice(0, 60)) {
      const title = clean(raw.title, 500);
      const url = canonicalUrl(raw.url);
      if (!title || !url) continue;
      const fp = fingerprint({ ...raw, title, url });
      let row = state.items.find(item => item.fingerprint === fp);
      if (!row) {
        row = {
          id: makeId('item'), fingerprint: fp, title, url,
          summary: clean(raw.summary, 3000), source: clean(raw.source, 200),
          published_at: clean(raw.published_at, 40) || null,
          image_url: canonicalUrl(raw.image_url) || null,
          lane: lanes.has(raw.lane) ? raw.lane : 'personal',
          topic: clean(raw.topic, 160), reason: clean(raw.reason, 500),
          search_score: Number.isFinite(Number(raw.search_score)) ? Number(raw.search_score) : null,
          created_at: now()
        };
        state.items.push(row);
      }
      if (!itemIds.includes(row.id)) itemIds.push(row.id);
    }
    if (!itemIds.length) throw new FeedError(400, 'no_valid_items');
    const batch = {
      id: makeId('batch'), status: 'ready', item_ids: itemIds.slice(0, 12),
      strategy: clean(input.strategy, 120) || 'mixed-window-v1', generated_at: now(),
      expires_at: clean(input.expires_at, 40) || null,
      search_requests: Math.max(0, Number(input.search_requests) || 0)
    };
    state.batches.forEach(row => { if (row.status === 'ready') row.status = 'superseded'; });
    state.batches.unshift(batch);
    state.batches = state.batches.slice(0, 180);
    this.write(state, actor, 'create_batch', batch.id);
    return { ok: true, batch: clone(batch), items: batch.item_ids.map(id => this.decorate(state, state.items.find(row => row.id === id))) };
  }

  recordEvent(itemId, input, actor) {
    const type = clean(input.type, 30);
    if (!eventTypes.has(type)) throw new FeedError(400, 'invalid_event_type');
    const state = this.read();
    if (!state.items.some(row => row.id === itemId)) throw new FeedError(404, 'item_not_found');
    const dwellMs = type === 'dwell' ? Math.max(0, Math.min(3600000, Number(input.dwell_ms) || 0)) : null;
    const row = { id: makeId('event'), item_id: itemId, actor, type, dwell_ms: dwellMs, created_at: now() };
    state.events.unshift(row);
    state.events = state.events.slice(0, 10000);
    this.write(state, actor, `event_${type}`, itemId);
    return { ok: true, event: clone(row), item: this.decorate(state, state.items.find(item => item.id === itemId)) };
  }
}

module.exports = { FeedStore, FeedError, canonicalUrl, fingerprint };
