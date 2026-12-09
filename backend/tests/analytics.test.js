/**
 * ======================================================
 * ANALYTICS + CREATOR INSIGHTS (fix.md item 42)
 * ======================================================
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, wait } = require('./helpers/app');

const User = require('../src/models/user.model');
const Post = require('../src/models/Post');
const Reel = require('../src/models/Reel');
const AnalyticsEvent = require('../src/models/analyticsEvent.model');

let ctx, api, sign;
const u = {};
const t = {};

const mkUser = (name, extra = {}) =>
  User.create({ name, username: name, email: `${name}@analytics.dev`, password: 'password123', isVerified: true, ...extra });

before(async () => {
  ctx = await startTestApp();
  ({ api, sign } = ctx);
  for (const name of ['an_creator', 'an_fan', 'an_fan2', 'an_admin']) {
    u[name] = await mkUser(name, name === 'an_admin' ? { role: 'admin' } : {});
    t[name] = sign(u[name].id);
  }
});

after(async () => {
  await ctx.stop();
});

test('client batches keep only known events and flat props', async () => {
  const r = await api('POST', '/api/v1/analytics/events', {
    token: t.an_fan,
    body: {
      platform: 'web',
      events: [
        { name: 'app_open' },
        { name: 'screen_view', props: { screen: 'Home', nested: { x: 1 }, 'bad key': 1, n: 3 } },
        { name: 'delete_everything' },
        { name: 'screen_view', props: { screen: 'Explore' }, at: '1999-01-01T00:00:00Z' },
      ],
    },
  });
  assert.equal(r.status, 202);
  assert.equal(r.json.accepted, 3);
  const home = await AnalyticsEvent.findOne({ user: u.an_fan._id, 'props.screen': 'Home' }).lean();
  assert.deepEqual(home.props, { screen: 'Home', n: 3 });
  assert.equal(home.platform, 'web');
  // A far-past client timestamp is replaced with "now".
  const explore = await AnalyticsEvent.findOne({ user: u.an_fan._id, 'props.screen': 'Explore' }).lean();
  assert.ok(Date.now() - explore.at.getTime() < 60_000);

  assert.equal((await api('POST', '/api/v1/analytics/events', { token: t.an_fan, body: { events: 'x' } })).status, 400);
  assert.equal((await api('POST', '/api/v1/analytics/events', { body: { events: [] } })).status, 401);
});

test('creator insights count reach and engagement for the period', async () => {
  const post = await Post.create({ user: u.an_creator._id, caption: 'hello world' });
  const reel = await Reel.create({ user: u.an_creator._id, videoKey: 'k', videoUrl: 'https://cdn/v.mp4' });

  // Fans follow, view, like and comment; the creator's own actions don't count.
  await api('POST', `/api/v1/users/follow/${u.an_creator.id}`, { token: t.an_fan });
  await api('POST', `/api/v1/users/follow/${u.an_creator.id}`, { token: t.an_fan2 });
  await api('POST', `/api/v1/users/follow/${u.an_creator.id}`, { token: t.an_fan2 }); // unfollow
  await api('GET', '/api/v1/users/profile/an_creator', { token: t.an_fan });
  await api('GET', '/api/v1/users/profile/an_creator', { token: t.an_fan2 });
  await api('GET', '/api/v1/users/profile/an_creator', { token: t.an_creator });
  await api('PUT', `/api/v1/reels/${reel.id}/view`, { token: t.an_fan });
  await api('PUT', `/api/v1/feed/posts/${post.id}/like`, { token: t.an_fan });
  await api('PUT', `/api/v1/feed/posts/${post.id}/like`, { token: t.an_creator });
  await api('POST', `/api/v1/feed/posts/${post.id}/comments`, { token: t.an_fan2, body: { text: 'nice' } });
  await wait(200); // tracked events are fire-and-forget

  const r = await api('GET', '/api/v1/users/me/insights?days=7', { token: t.an_creator });
  assert.equal(r.status, 200);
  const d = r.json.data;
  assert.equal(d.days, 7);
  assert.equal(d.series.days.length, 7);
  assert.equal(d.totals.profileViews, 2);
  assert.equal(d.totals.reelViews, 1);
  assert.equal(d.totals.likes, 1);
  assert.equal(d.totals.comments, 1);
  assert.equal(d.totals.newFollowers, 1);
  assert.equal(d.totals.unfollows, 1);
  assert.equal(d.followersCount, 1);
  assert.equal(d.contentInPeriod, 2);
  assert.equal(d.series.likes.at(-1), 1);
  assert.equal(d.topContent[0]._id, post.id);
  assert.equal(d.previous.likes, 0);

  // An unknown range falls back to 7 days; 30 is allowed.
  assert.equal((await api('GET', '/api/v1/users/me/insights?days=999', { token: t.an_creator })).json.data.days, 7);
  assert.equal((await api('GET', '/api/v1/users/me/insights?days=30', { token: t.an_creator })).json.data.series.days.length, 30);
});

test('admin product overview: active users, signups, events', async () => {
  assert.equal((await api('GET', '/api/v1/admin/analytics', { token: t.an_fan })).status, 403);
  const r = await api('GET', '/api/v1/admin/analytics?days=7', { token: t.an_admin });
  assert.equal(r.status, 200);
  const d = r.json.data;
  assert.ok(d.activeUsers.dau >= 2);
  assert.ok(d.activeUsers.mau >= d.activeUsers.dau);
  assert.equal(d.series.days.length, 7);
  assert.ok(d.series.signups.at(-1) >= 4);
  assert.ok(d.events.some((e) => e.name === 'profile_view' && e.count === 2));
  assert.ok(d.platforms.some((p) => p.platform === 'web' && p.users === 1));
  assert.ok(d.topScreens.some((s) => s.screen === 'Home'));
});

test('ANALYTICS=off records nothing; deleting an account removes its events', async () => {
  process.env.ANALYTICS = 'off';
  const before = await AnalyticsEvent.countDocuments();
  await api('GET', '/api/v1/users/profile/an_creator', { token: t.an_fan });
  await wait(100);
  assert.equal(await AnalyticsEvent.countDocuments(), before);
  delete process.env.ANALYTICS;

  const analytics = require('../src/services/analytics.service');
  await analytics.deleteUserEvents(u.an_creator._id);
  assert.equal(await AnalyticsEvent.countDocuments({ $or: [{ user: u.an_creator._id }, { owner: u.an_creator._id }] }), 0);
});
