/**
 * ======================================================
 * METRICS ENDPOINT (fix.md item 41)
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers/app');

const User = require('../src/models/user.model');

let ctx, api, sign;

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
});

after(async () => {
  delete process.env.METRICS_TOKEN;
  delete process.env.SLOW_REQUEST_MS;
  await ctx.stop();
});

const scrape = async (token) => {
  const res = await fetch(`${ctx.BASE}/metrics`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, text: await res.text() };
};

test('/metrics is hidden unless METRICS_TOKEN is set and sent', async () => {
  assert.equal((await scrape()).status, 404);
  process.env.METRICS_TOKEN = 'scrape-secret-123';
  assert.equal((await scrape()).status, 404);
  assert.equal((await scrape('wrong-secret-1234')).status, 404);
  assert.equal((await scrape('scrape-secret-123')).status, 200);
});

test('requests are counted by route pattern, not raw path', async () => {
  process.env.METRICS_TOKEN = 'scrape-secret-123';
  process.env.SLOW_REQUEST_MS = '1';
  const user = await User.create({
    name: 'met',
    username: 'met',
    email: 'met@metrics.dev',
    password: 'password123',
    isVerified: true,
  });
  await api('GET', '/api/v1/health');
  await api('GET', '/api/v1/feed/posts/64b000000000000000000001', { token: sign(user.id) });
  await api('GET', '/api/v1/feed/posts/64b000000000000000000002', { token: sign(user.id) });
  await api('GET', '/no/such/path/123');

  const { text } = await scrape('scrape-secret-123');
  assert.match(text, /instachat_http_requests_total\{[^}]*route="\/api\/v1\/health"[^}]*status="200"/);
  assert.match(text, /instachat_http_request_duration_seconds_bucket\{[^}]*route="\/api\/v1\/feed\/posts\/:postId"/);
  assert.doesNotMatch(text, /64b000000000000000000001/);
  assert.match(text, /route="unmatched"/);
  assert.match(text, /instachat_http_slow_requests_total/);
  assert.match(text, /instachat_process_cpu_user_seconds_total|instachat_nodejs_eventloop_lag_seconds/);
  assert.match(text, /instachat_socket_connections/);
});

test('METRICS_PORT serves this process’s metrics on localhost (pm2 cluster)', async () => {
  const { startProcessMetricsServer } = require('../src/utils/metrics');
  process.env.METRICS_PORT = String(20000 + Math.floor(Math.random() * 20000));
  process.env.NODE_APP_INSTANCE = '1';
  process.env.METRICS_TOKEN = 'scrape-secret-123';
  const server = startProcessMetricsServer();
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${Number(process.env.METRICS_PORT) + 1}/metrics`;
    assert.equal((await fetch(url)).status, 404);
    const ok = await fetch(url, { headers: { Authorization: 'Bearer scrape-secret-123' } });
    assert.equal(ok.status, 200);
    assert.match(await ok.text(), /instachat_http_requests_total/);
  } finally {
    server.close();
    delete process.env.METRICS_PORT;
    delete process.env.NODE_APP_INSTANCE;
  }
});
