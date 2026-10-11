'use strict';

class SearchError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

class TavilySearch {
  constructor({ apiKey, endpoint = 'https://api.tavily.com/search', fetchImpl = global.fetch } = {}) {
    this.apiKey = apiKey || '';
    this.endpoint = endpoint;
    this.fetch = fetchImpl;
  }

  get configured() { return Boolean(this.apiKey); }

  async search(query, { topic = 'general', timeRange, maxResults = 10 } = {}) {
    if (!this.configured) throw new SearchError(503, 'search_not_configured');
    const payload = {
      query,
      topic,
      search_depth: 'basic',
      max_results: Math.max(1, Math.min(20, maxResults)),
      include_answer: false,
      include_raw_content: false
    };
    if (timeRange) payload.time_range = timeRange;
    const response = await this.fetch(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new SearchError(502, 'search_failed');
    const data = await response.json();
    return Array.isArray(data.results) ? data.results : [];
  }
}

module.exports = { TavilySearch, SearchError };
