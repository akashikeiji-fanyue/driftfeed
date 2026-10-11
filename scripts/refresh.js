'use strict';

async function main() {
  const token = process.env.DRIFTFEED_ADMIN_TOKEN;
  const port = Number(process.env.DRIFTFEED_PORT || 4746);
  if (!token) throw new Error('admin_token_missing');
  const response = await fetch(`http://127.0.0.1:${port}/api/feed/refresh`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(30000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `refresh_failed_${response.status}`);
  process.stdout.write(`${JSON.stringify({ ok: true, batch: data.batch?.id || null, items: data.items?.length || 0 })}\n`);
}

main().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
