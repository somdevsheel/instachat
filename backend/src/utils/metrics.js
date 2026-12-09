/**
 * ======================================================
 * METRICS (Prometheus)
 * ======================================================
 * Request rate, errors and latency per route, plus Node process
 * metrics (event-loop lag, memory, GC) and live socket connections.
 *
 * Served at GET /metrics only when METRICS_TOKEN is set; scrapers send
 * "Authorization: Bearer <METRICS_TOKEN>". Dashboards and alert rules:
 * backend/ops/monitoring/ (DEPLOYMENT.md §7).
 *
 * Route labels use the Express route pattern (/api/v1/feed/posts/:postId),
 * never the raw path, so ids don't explode the number of series.
 */
const crypto = require('crypto');
const client = require('prom-client');

const register = new client.Registry();
register.setDefaultLabels({ app: 'instachat-api' });
client.collectDefaultMetrics({ register, prefix: 'instachat_' });

const httpDuration = new client.Histogram({
  name: 'instachat_http_request_duration_seconds',
  help: 'HTTP request duration by route',
  labelNames: ['method', 'route', 'status_class'],
  buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [register],
});

const httpRequests = new client.Counter({
  name: 'instachat_http_requests_total',
  help: 'HTTP requests by route and status',
  labelNames: ['method', 'route', 'status'],
  registers: [register],
});

const slowRequests = new client.Counter({
  name: 'instachat_http_slow_requests_total',
  help: 'Requests slower than SLOW_REQUEST_MS',
  labelNames: ['method', 'route'],
  registers: [register],
});

const socketConnections = new client.Gauge({
  name: 'instachat_socket_connections',
  help: 'Open Socket.IO connections on this process',
  registers: [register],
});

const jobRuns = new client.Counter({
  name: 'instachat_job_runs_total',
  help: 'Background job runs by job and outcome',
  labelNames: ['job', 'outcome'],
  registers: [register],
});

// Express resets req.baseUrl when an error leaves a sub-router, so by
// the time a response finishes the mount prefix may be gone. Record the
// full pattern (mount path + route path) when a route is dispatched.
const Route = require('express/lib/router/route');
if (!Route.prototype.__metricsPatched) {
  const dispatch = Route.prototype.dispatch;
  Route.prototype.dispatch = function dispatchWithPattern(req, res, done) {
    const path = typeof this.path === 'string' ? this.path : String(this.path);
    req.metricsRoute = `${req.baseUrl || ''}${path}` || '/';
    return dispatch.call(this, req, res, done);
  };
  Route.prototype.__metricsPatched = true;
}

/** The matched route pattern, or a fixed bucket for unmatched paths. */
const routeOf = (req) => req.metricsRoute || 'unmatched';

const slowThresholdMs = () => {
  const n = parseInt(process.env.SLOW_REQUEST_MS || '1000', 10);
  return Number.isFinite(n) && n > 0 ? n : 1000;
};

/**
 * Records one finished request. Returns true if it was slow, so the
 * access log can flag it.
 */
const observeRequest = (req, statusCode, durationMs) => {
  const route = routeOf(req);
  const method = req.method;
  httpDuration.observe(
    { method, route, status_class: `${Math.floor(statusCode / 100)}xx` },
    durationMs / 1000
  );
  httpRequests.inc({ method, route, status: String(statusCode) });
  if (durationMs >= slowThresholdMs()) {
    slowRequests.inc({ method, route });
    return true;
  }
  return false;
};

const tokenMatches = (header) => {
  const expected = process.env.METRICS_TOKEN;
  if (!expected || typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/** GET /metrics: 404 unless METRICS_TOKEN is configured and matches. */
const metricsHandler = async (req, res) => {
  if (!process.env.METRICS_TOKEN || !tokenMatches(req.get('Authorization'))) {
    return res.status(404).json({ success: false, message: 'Not found' });
  }
  res.set('Content-Type', register.contentType);
  res.set('Cache-Control', 'no-store');
  res.end(await register.metrics());
};

/**
 * pm2 cluster mode runs several processes on one port, so a scrape of
 * /metrics lands on a random one. With METRICS_PORT set, each process
 * also serves its own metrics on 127.0.0.1:(METRICS_PORT + pm2 instance
 * number), for Prometheus to scrape one target per process. Local only;
 * METRICS_TOKEN still applies if set.
 */
const startProcessMetricsServer = () => {
  const base = parseInt(process.env.METRICS_PORT || '', 10);
  if (!Number.isFinite(base) || base <= 0) return null;
  const port = base + (parseInt(process.env.NODE_APP_INSTANCE || '0', 10) || 0);
  const http = require('http');
  const server = http.createServer(async (req, res) => {
    const authorized = !process.env.METRICS_TOKEN || tokenMatches(req.headers.authorization);
    if (req.url !== '/metrics' || !authorized) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': register.contentType, 'Cache-Control': 'no-store' });
    res.end(await register.metrics());
  });
  server.listen(port, '127.0.0.1');
  server.unref();
  return server;
};

module.exports = {
  register,
  startProcessMetricsServer,
  observeRequest,
  metricsHandler,
  routeOf,
  socketConnections,
  jobRuns,
};
