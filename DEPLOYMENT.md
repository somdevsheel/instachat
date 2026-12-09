# Production Deployment — AWS Lightsail + S3 + CloudFront

This covers deploying InstaChat's backend API on **Lightsail**, media storage/delivery on **S3 + CloudFront**, and the async image/video processing pipeline on **Lambda**.

## Architecture

```
Mobile app (Expo)  ─┐
Admin panel (Vite) ─┼─► https://api.yourdomain.com  (Nginx → Node/Express on Lightsail)
                     │        │
                     │        ├─► MongoDB Atlas (recommended over self-hosting)
                     │        └─► Redis (self-hosted on the same Lightsail instance)
                     │
                     └─► https://cdn.yourdomain.com  (CloudFront → S3 bucket)
                              ▲
                              └── S3 Object Created → EventBridge → Lambda (sharp / ffmpeg)
                                  writes thumbnail/medium variants back to the same bucket
```

Two separate domains matter here and the app breaks in confusing ways if they're mixed up:
- **API domain** (`api.yourdomain.com`) — the Express server. The mobile app reads it from `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_SOCKET_URL` (defaults in `frontend/shared/src/platform.native.js`; the app shares its API, Redux and socket code with web via `frontend/shared`), and it is also used by `admin-panel/vite.config.ts`'s proxy in dev.
- **CDN domain** (`cdn.yourdomain.com`) — CloudFront in front of S3. Used by the backend's `CDN_BASE_URL` env var to build the public URLs stored on posts/reels/stories.

If `API_URL` ever points at a domain that doesn't resolve (this exact bug happened during local dev — see git history), every request fails silently from the app's perspective with generic network errors. Always curl the health endpoint after any URL change: `curl https://api.yourdomain.com/api/v1/health`.

---

## 1. S3 bucket

1. Create a bucket, e.g. `instachat-media-prod`. Keep **Block Public Access** ON — CloudFront will read via Origin Access Control (OAC), not public bucket policy, so objects stay private at the S3 layer.
2. Bucket CORS (needed because the app uploads directly from the client via presigned URLs — see `media.service.js` / `reel.controller.js`'s `getPresignedUrl`):
   ```json
   [
     {
       "AllowedOrigins": ["*"],
       "AllowedMethods": ["PUT", "GET"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3000
     }
   ]
   ```
3. Bucket layout the app already assumes (don't rename these prefixes without updating the corresponding controllers):
   ```
   users/<userId>/posts/images/<timestamp>-<hash>.<ext>       # original upload
   users/<userId>/posts/images/thumbnail/...                  # Lambda output
   users/<userId>/posts/images/medium/...                     # Lambda output
   users/<userId>/posts/videos/<timestamp>-<hash>.<ext>
   users/<userId>/reels/<timestamp>-<randomId>.<ext>
   users/<userId>/reels/hls/<timestamp>-<randomId>/...          # MediaConvert output (HLS)
   ```
   Stories currently upload into the same `posts/images|videos` prefixes via `upload.middleware.js` (multer-s3) — that's existing behavior, not something this doc changes.
4. Note two upload paths coexist in this codebase: **presigned PUT from the client** (posts, reels, media-service) and **server-side multer-s3** (stories, `upload.middleware.js`). Both need the bucket name and IAM credentials below.

### IAM

Create an IAM user (or better, an instance role attached to the Lightsail instance if you use Lightsail's "Attach instance role" containers feature — plain Lightsail VMs don't support IAM roles directly, so a scoped IAM user + access keys is the practical option here) with a policy limited to this bucket:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::instachat-media-prod/*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::instachat-media-prod",
      "Condition": { "StringLike": { "s3:prefix": "users/*/reels/hls/*" } }
    }
  ]
}
```

The `s3:ListBucket` statement lets the API delete a reel's HLS folder (dozens of segment files) when the reel or its owner's account is deleted. It is limited to those folders.

---

## 2. CloudFront

1. Create a distribution with the S3 bucket as origin, using **Origin Access Control (OAC)** (not the legacy OAI) — CloudFront console will offer to update the bucket policy for you automatically.
2. Cache behavior: `GET, HEAD` only, cache based on the query string off (the app appends cache-busting via unique filenames, not query params — see the `CacheControl` headers already set in `media.service.js`: `immutable` for images, 1-day for video).
3. Attach a custom domain (`cdn.yourdomain.com`) with an ACM certificate issued in **us-east-1** (required for CloudFront regardless of which region your bucket/Lightsail instance is in).
4. **CORS for reel streams.** On the web app (outside Safari), reels play through hls.js, which fetches playlists and segments with XHR. That needs CORS headers from the CDN. In the cache behavior, set the response headers policy to the managed **CORS-with-preflight** policy (or a custom one that allows your web origin for `GET`/`HEAD`). Images and MP4s don't need this, and the mobile apps don't either.
5. Set `CDN_BASE_URL=https://cdn.yourdomain.com` in the backend `.env` — this is what `reelController.createReel` and friends prepend to S3 keys (`videoUrl = ${CDN_BASE_URL}/${videoKey}`) to build the URLs stored in Mongo and returned to clients.

---

## 3. Lambda: image/video processing pipeline

`backend/lambdas/` holds two functions, deployed with AWS SAM from `backend/lambdas/template.yaml`, separately from the Express app:

- **imageProcessor** (sharp): `users/U/posts/images/F.ext` → `images/thumbnail/F.webp` (150px) and `images/medium/F.webp` (1080px).
- **videoProcessor** (ffmpeg): `users/U/posts/videos/F.ext` → `videos/thumbnails/F.jpg` (640px wide, from 1s in).

Both are packaged as one **container image** (`backend/lambdas/Dockerfile`, Node.js 24 Lambda base image). sharp and ffmpeg are native binaries, and installing them inside the Lambda base image is what makes them match Lambda's Linux; no layers are needed. ffmpeg comes from the `ffmpeg-static` npm package.

The stack creates:
- the two functions (image: 1 GB / 30 s; video: 2 GB / 5 min / 1 GB `/tmp`);
- an EventBridge rule for each, matching "Object Created" events from the media bucket under `users/*/posts/images/*` and `users/*/posts/videos/*`;
- IAM roles limited to reading those prefixes and writing only the output prefixes;
- log groups with 30-day retention;
- a dead-letter SQS queue plus a CloudWatch alarm on it. A failed event is retried twice, then lands in the queue with the original event as the body, so it can be replayed.

The bucket is **not** in the stack. The functions only react to events from it.

### One-time: send the bucket's events to EventBridge

```bash
aws s3api get-bucket-notification-configuration --bucket <bucket>   # look first
```

If that prints `{}` (nothing configured), turn EventBridge on:

```bash
aws s3api put-bucket-notification-configuration --bucket <bucket> \
  --notification-configuration '{"EventBridgeConfiguration": {}}'
```

`put-bucket-notification-configuration` **replaces** the whole configuration. If the first command printed anything, add `"EventBridgeConfiguration": {}` to that JSON and put the combined document back.

There is one exception. If it shows an older direct S3 → Lambda trigger for these functions (from a manual setup), drop that trigger in the same edit; otherwise every upload is processed twice. The console route is the same: bucket → Properties → Event notifications → Amazon EventBridge → On.

### Deploy

You need the SAM CLI and Docker:

```bash
cd backend/lambdas
sam build                 # builds the image locally
sam deploy --guided       # first time: region, MediaBucketName, saves samconfig.toml
sam deploy                # later deploys
```

`resolve_image_repos` in `samconfig.toml` lets SAM create and manage the ECR repository.

### Check after deploying

1. Upload a post image and a post video from the app. Within a few seconds the `thumbnail/`, `medium/` and `thumbnails/` objects should appear next to them.
2. The `FailedMediaEvents` queue (stack output `FailedMediaEventsQueueUrl`) should stay empty. If messages arrive, the function's log group has the error.

### Reel streaming (HLS)

With `EnableReelStreaming=true` (the default), the stack also transcodes every uploaded reel into an adaptive HLS stream:

1. **ReelTranscoder** (Lambda) starts a MediaConvert job when a reel video lands in `users/U/reels/`. The job outputs widths 1080, 720 and 480 (height follows the video), in 4-second segments.
2. MediaConvert writes the stream to `users/U/reels/hls/<name>/index.m3u8`, plus the renditions and segments in the same folder.
3. Its COMPLETE or ERROR event goes through EventBridge (an API destination) to `POST /api/v1/internal/media-events`. That endpoint sets the reel's `hlsUrl`, or records the failure.
4. Clients play `hlsUrl` when it is present and fall back to `videoUrl` (the original MP4) on error. Older app versions only know `videoUrl` and keep working. Reels from before the stack existed are not transcoded; they keep their MP4.

**Setup:**
- Generate the shared secret with `openssl rand -hex 32`. Put it in `backend/.env` as `MEDIA_WEBHOOK_SECRET`, and restart the API.
- Give the same value as `MediaWebhookSecret` to `sam deploy --guided`, and set `ApiBaseUrl` (e.g. `https://api.yourdomain.com`). EventBridge keeps the secret in Secrets Manager and sends it as the `X-Media-Webhook-Key` header.
- The web app needs the CloudFront CORS policy from section 2, step 4.
- With no `MEDIA_WEBHOOK_SECRET`, the endpoint returns 404 and reels just stay MP4.

**Cost:** MediaConvert bills per minute of output, for each rendition. Check current MediaConvert pricing for your region before turning this on. Turn it off with `sam deploy --parameter-overrides EnableReelStreaming=false`; reels then play as MP4 again.

**If streams don't appear:** check the `FailedMediaEvents` queue. It collects events the API never accepted, for example when the secret doesn't match or the API was down for more than a day. Also check MediaConvert → Jobs for errors. A failed job is also recorded in the `mediatranscodes` collection (`status: 'failed'`, `error`).

### Notes

- **The handlers skip their own output.** Their key rules (`lambdas/events.js`) must stay in step with `src/utils/s3Media.js`:
  - `derivedKeys()` gives the image and thumbnail files that are deleted with a post.
  - `reelHlsPrefix()` gives the folder the API points players at and deletes with the reel.
  - `tests/mediaLambdas.test.js` checks that both sides agree.
- **Reel thumbnails** come from the app; this stack doesn't make them.
- **Long videos:** if video thumbnails regularly near the 5-minute timeout, raise it (Lambda allows 15 minutes).

---

## 4. Lightsail instance (Node backend)

### 4.1 Create the instance

Lightsail console → Create instance → **Linux/Unix → OS Only → Ubuntu 22.04 LTS** (plain Ubuntu, not the Node.js blueprint — the blueprint's bundled Node version is out of your control and typically stale; installing via NodeSource below is more predictable). Pick a plan with at least 2GB RAM — Node + Redis + Nginx together are tight on the 1GB tier.

Networking tab → firewall rules: allow inbound `22` (SSH), `80` (HTTP), `443` (HTTPS) only. Do **not** open `5000` (or whatever `PORT` you use) or `6379` (Redis) — both stay internal, reached only via Nginx/localhost.

Attach a static IP (Lightsail → Networking → Create static IP) so it survives instance stop/start, and point `api.yourdomain.com`'s DNS A record at it.

### 4.2 One-time server setup

SSH in (`ssh ubuntu@<static-ip>`) and run this end-to-end — system packages, Node 24 LTS, Redis, Nginx, Certbot, PM2:

```bash
# System update
sudo apt update && sudo apt upgrade -y

# Node.js 24 LTS via NodeSource (apt-based, not nvm — plays cleanly with
# systemd/pm2 startup, which nvm's per-user PATH setup often fights with).
# Node 20 reached end-of-life in April 2026; the backend needs >= 20.19.
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs git build-essential

node -v   # sanity check: v24.x
npm -v

# Redis (self-hosted on this same instance; redis.js defaults to
# 127.0.0.1:6379). In production it backs rate limits, logout/session
# revocation and the Socket.IO cross-process adapter.
sudo apt install -y redis-server
sudo sed -i 's/^supervised no/supervised systemd/' /etc/redis/redis.conf
sudo systemctl enable --now redis-server
redis-cli ping   # should print PONG

# Nginx (reverse proxy + TLS termination)
sudo apt install -y nginx
sudo systemctl enable --now nginx

# Certbot (free TLS via Let's Encrypt)
sudo apt install -y certbot python3-certbot-nginx

# PM2 (process manager — this repo's package.json only has start/dev
# scripts, nothing that daemonizes or restarts on crash)
sudo npm install -g pm2
```

### 4.3 Deploy the app

```bash
cd ~
git clone https://github.com/somdevsheel/instachat.git
cd instachat/backend

npm ci --omit=dev
```

Create `backend/.env` (`nano .env`) with production values. Required — matches what `db.js`, `redis.js`, `aws.js`, `sendEmail.js`, and `auth.controller.js` actually read; skip unused legacy keys like `DATABASE_URL`/`DB_HOST`/`STRIPE_*` unless you wire them up:

```
PORT=5000
NODE_ENV=production
MONGO_URI=<Atlas connection string>
POSTGRES_URL=postgres://<user>:<password>@<host>:5432/instachat
POSTGRES_SSL=true
ALLOWED_ORIGINS=https://app.yourdomain.com,https://admin.yourdomain.com
JWT_SECRET=<long random value, min 32 chars: openssl rand -hex 48>
# Long-lived token for app builds older than refresh-token support.
JWT_EXPIRES_IN=30d
# Current clients: 15-minute access tokens + rotating refresh tokens
# (see backend/.env.example for what each does).
ACCESS_TOKEN_TTL=15m
REFRESH_TOKEN_TTL_DAYS=30
SESSION_MAX_DAYS=180
REFRESH_COOKIE_SAMESITE=lax
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
AWS_ACCESS_KEY_ID=<from S3 IAM step>
AWS_SECRET_ACCESS_KEY=<from S3 IAM step>
AWS_REGION=<bucket region>
AWS_BUCKET_NAME=instachat-media-prod
CDN_BASE_URL=https://cdn.yourdomain.com
SMTP_HOST=...
SMTP_PORT=...
SMTP_EMAIL=...
SMTP_PASSWORD=...
LOG_LEVEL=info
```

```bash
chmod 600 .env
```

**MongoDB**: use Atlas rather than self-hosting on the same small instance — Lightsail's smaller tiers don't have the memory/IOPS headroom to run Mongo, Redis, and Node reliably together. Whitelist this instance's static IP in Atlas's network access list.

**Redis config**: env-driven (`REDIS_URL`, or `REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD`); no file editing needed.

**PostgreSQL** (social graph: follows, blocks, mutes, close friends — everything else stays in MongoDB): use a managed instance (Lightsail managed database, RDS, Neon, Supabase), PostgreSQL 14+. Allow this instance's static IP, create a database (e.g. `instachat`), and set `POSTGRES_URL` / `POSTGRES_SSL` above. The server refuses to start if the schema is behind.

First-time rollout of the PostgreSQL split (existing data lives in MongoDB arrays):

```bash
npm run db:migrate                                   # create tables (re-run on every deploy; no-op if current)
node db/scripts/migrateGraphToPostgres.js --dry-run  # preview counts
npm run db:copy-graph                                # copy follows/blocks/mutes/close friends
pm2 restart instachat-api                            # (or start, below)
npm run db:copy-graph                                # run again right after: catches anything written by
                                                     # the old version during the switchover (idempotent)
```

Check `curl https://api.yourdomain.com/api/v1/health/ready` returns `"mongo":"ok","postgres":"ok"`. The old MongoDB arrays are left in place (read-only) as a backup.

On later deploys just run `npm run db:migrate` before restarting.

Start it under PM2 in **cluster mode** (one process per CPU core):

```bash
pm2 start server.js --name instachat-api -i max
pm2 save
pm2 startup systemd   # prints a sudo command — copy/paste and run it, then re-run: pm2 save
```

Running several processes (or several instances behind a load balancer) is supported because, in production, rate-limit counters, revoked sessions and Socket.IO events go through Redis (`RATE_LIMIT_STORE` / `SOCKET_ADAPTER` default to `redis` when `NODE_ENV=production`). Clients connect with WebSocket only, so no sticky sessions are needed.

> **Rollout order:** app builds released before this change connect with long-polling first, and that breaks when requests are spread over several processes. Until most users have the WebSocket-only app update, run a **single** process (`pm2 start server.js --name instachat-api`, without `-i max`), then switch to cluster mode. `npm test` includes a two-process test that proves both. If several environments share one Redis, give each its own `SOCKET_ADAPTER_KEY` and Redis database number.

Optional production settings for `backend/.env`:

```
SENTRY_DSN=<from sentry.io>      # error reporting; off when unset
LOG_LEVEL=info                   # logs are JSON lines in production
```

### 4.4 Nginx reverse proxy + TLS

```bash
sudo tee /etc/nginx/sites-available/instachat-api > /dev/null <<'EOF'
server {
    listen 80;
    server_name api.yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;   # required for Socket.io
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF

sudo ln -s /etc/nginx/sites-available/instachat-api /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# Issues the cert and rewrites the server block above to redirect 80 -> 443
sudo certbot --nginx -d api.yourdomain.com
```

### 4.5 Verify

```bash
curl https://api.yourdomain.com/api/v1/health
# expect: {"success":true,"message":"Server is healthy and running",...}

pm2 logs instachat-api --lines 50   # tail logs if anything looks off
```

### 4.6 Upgrade notes: pagination, sessions, audit log

One-time steps when deploying this release over an existing database:

- **New indexes build on startup** (Mongoose `autoIndex`): Post
  `{createdAt,_id}` / `{user,createdAt,_id}` and Message
  `{chat,createdAt,_id}`. On a large collection, build them first from
  the shell during a quiet period. Then drop the ones they replace:
  ```
  db.posts.dropIndex('createdAt_-1')
  db.posts.dropIndex('user_1_createdAt_-1')
  db.messages.dropIndex('chat_1_createdAt_1')
  ```
- **Refresh-token cookies:** the web app and admin panel now keep their
  refresh token in an httpOnly cookie on the API host, so they must be on
  the same *site* as the API (e.g. `app.`, `admin.` and `api.yourdomain.com`)
  with `REFRESH_COOKIE_SAMESITE=lax`. If they are on different sites, set
  it to `none` (HTTPS only). `ALLOWED_ORIGINS` must list both origins:
  CORS now allows credentials.
- **Older app builds keep working:** clients that don't send
  `X-Auth-Mode` still get the 30-day token. Remove that path once no
  old builds are in use.
- **Audit log:** admin actions are written to the `adminactions`
  collection; superadmins see them under *Audit log* in the admin panel.

### 4.7 Upgrade notes: comments moved out of posts and reels

Post and reel comments are now only read from the `comments`
collection. Older data may still have comments embedded in the post or
reel document. Right after deploying:

```bash
cd backend
node src/scripts/migrateEmbeddedComments.js --dry-run         # counts only
node src/scripts/migrateEmbeddedComments.js                   # copy + recount
node src/scripts/migrateEmbeddedComments.js --drop-embedded   # once the numbers look right
```

- Until the copy runs, old embedded comments don't show in the apps.
  Re-running is safe: each copied comment keeps its original id.
- The first run keeps the embedded arrays as a backup, so they still
  appear in some reel and post responses. `--drop-embedded` removes them,
  but only from documents whose comments were all copied.
- This replaces `migratePostComments.js`, which skipped every post that
  already had a new-style comment and so could leave old comments behind.

### 4.8 Upgrade notes: likes, saves, reels paging, old graph arrays

**Likes and saves** moved out of the post, reel and user documents into
the `likes` and `saves` collections. Right after deploying:

```bash
cd backend
node src/scripts/migrateLikesAndSaves.js --dry-run         # counts only
node src/scripts/migrateLikesAndSaves.js                   # copy + recount likesCount
node src/scripts/migrateLikesAndSaves.js --drop-embedded   # once the numbers look right
```

Until the copy runs, old likes don't show as liked and old saves are
missing from the saved lists. A user who re-likes something in that
window is fine: the copy skips existing rows and recounts.

**Reels feed index:** `{createdAt: -1, _id: -1}` replaces `{createdAt: -1}`.
After it builds:

```
db.reels.dropIndex('createdAt_-1')
```

**Old social-graph arrays** (`followers`, `following`, `blockedUsers`,
`mutedUsers`, `closeFriends` on users) are unused since the move to
Postgres. To remove them:

```bash
node db/scripts/dropLegacyGraphFields.js          # report: pairs in Postgres vs not
node db/scripts/dropLegacyGraphFields.js --drop   # remove the arrays
```

A few pairs "not in Postgres" are normal (people unfollowed or unblocked
since the move). A large number means `migrateGraphToPostgres.js` never
ran. After `--drop`, the five fields can be deleted from `user.model.js`.

### 4.9 Upgrade notes: ranked "For You" feed and Explore

No migration. What changes after deploying:

- **"For You" is ranked.** It draws on posts from the last 7 days: people you follow plus discovery posts from others, mixed 2:1. Posts are ordered by engagement (likes, comments ×2, shares ×3) decayed by age, and no author gets more than 2 of any 10 slots in a row. After the ranked posts it continues with older posts, newest first. The code is in `src/services/ranking.service.js`.
- **The "Following" tab stays newest-first.** So do app builds that still page with `?page=`.
- **Discovery leaves out** reposts by people you don't follow, banned accounts, and anyone blocked, muted, or private and not followed.
- **`GET /api/v1/feed/explore`** returns ranked media posts from people you don't follow. The web Explore page uses it.
- **`GET /api/v1/reels/explore`** returns ranked reels from people you don't follow. Views count a little toward the score.
- **`GET /api/v1/feed/tags/:tag`** returns posts with a hashtag, newest first. The web app has `/tags/:tag` pages, hashtags in captions link there, and trending tags show on Explore.
- **Hashtag index:** posts now have `{ hashtags: 1, createdAt: -1, _id: -1 }`, which Mongoose builds on startup. Once it exists, drop the old ones in `mongosh`. Ignore "index not found" for any that never existed:
  ```js
  db.posts.getIndexes().map((i) => i.name)   // check that hashtags_1_createdAt_-1__id_-1 is listed
  db.posts.dropIndex('hashtags_1')
  ```
- **Redis** holds each scroll session's ranking for 30 minutes (keys `rank:*`), so pages don't repeat or skip while scores change. If Redis is down, the feed still works; the order may shift slightly between pages.

### 4.10 Upgrade notes: group chats

No migration. Existing chats and messages keep working as they are.

- **New endpoints** (all under `/api/v1/chats`): `POST /groups` creates a group, `GET /:chatId/details` returns a chat with its members, `PATCH /:chatId/group` renames it, `POST /:chatId/members` and `DELETE /:chatId/members/:userId` add and remove people (removing yourself means leaving), and `PUT /:chatId/admins/:userId` makes someone an admin or removes them as one. The code is in `src/controllers/groupChat.controller.js`.
- **Rules:**
  - A new group needs at least 2 other people, and a group can have at most 32 members.
  - You can only add people you follow or who follow you, and only if neither of you has blocked the other.
  - Only admins can rename the group or change who is in it.
  - When the last admin leaves, the longest-standing remaining member becomes admin. When the last member leaves, the group and its messages are deleted.
- **What members see:**
  - People added later only see messages from the time they joined.
  - Changes to the group show up in the chat as system messages ("ann added bob").
  - Members get a `group_updated` socket event when the group changes. Someone removed from a group gets `removed_from_group`, and their unread messages from that group are cleared.
- **Messages:**
  - Group messages store `recipients` (everyone else in the group) instead of `receiver`. Unread counts now cover both kinds of message.
  - Mongoose builds the new `{ recipients: 1, createdAt: -1 }` index on startup.
- **Push notifications** for group messages are titled with the group's name and include `isGroup` in their data.

### 4.11 Upgrade notes: story archive, highlights, mentions and replies

**One manual step:** stories used to be deleted automatically 24 hours after posting, by a TTL index on `expiresAt`. They now move to their owner's archive instead, so that index has to go. Mongoose won't drop it for you. Run this in `mongosh` right after deploying:

```js
db.stories.getIndexes().map((i) => i.name)   // look for expiresAt_1
db.stories.dropIndex('expiresAt_1')
```

Until then, MongoDB keeps deleting expired stories, so they never reach the archive. The story tray already filters on `expiresAt`, so it stays correct either way.

What changes:
- **Archive:** `GET /api/v1/stories/archive` lists your own stories, expired ones included. Only you can see it.
- **Highlights:** `GET /stories/highlights/user/:userId`, `GET/PATCH/DELETE /stories/highlights/:id` and `POST /stories/highlights`.
  - They follow the profile's privacy: if you can't see the account's posts, you can't see its highlights.
  - Deleting a story removes it from any highlights, and a highlight left empty is deleted.
- **Mentions:** `POST /stories` accepts `mentions` (usernames or ids, up to 10). The people mentioned get a `story_mention` notification and can open the story while it's active.
- **Replies:** `POST /stories/:id/reply { text }` sends the reply to the story's owner as a direct message. Replies only work while the story is active.
- **Storage:** expired story media now stays in S3 until the owner deletes the story or their account. Add an S3 lifecycle rule if you want to cap this.

### 4.12 Upgrade notes: `encryptionMode` removed

Chats and messages no longer have an `encryptionMode` field. It was always `'plain'`, and end-to-end encryption was never built. The old values are ignored, so nothing breaks if you leave them. To tidy up, run this in `mongosh`:

```js
db.chats.updateMany({}, { $unset: { encryptionMode: '' } })
db.messages.updateMany({}, { $unset: { encryptionMode: '' } })
db.chats.dropIndex('encryptionMode_1')   // ignore "index not found"
```

### 4.13 Upgrade notes: delivery receipts, notification settings, shareable links

- **Delivery receipts.** Messages get a `deliveredTo` list. Older messages have none, so they show "Sent" until they are read. Nothing to run.
- **Notification settings** are stored on the user as `notificationPrefs`; anything missing counts as on. A new index `{ recipient, type, post, createdAt }` on `notifications` speeds up grouping. Mongoose builds it at start-up unless `autoIndex` is off; otherwise create it yourself:
  ```js
  db.notifications.createIndex({ recipient: 1, type: 1, post: 1, createdAt: -1 })
  ```
- **Shareable links.** The web app serves `/p/:postId`, `/reel/:reelId` and `/profile/:username`, so the web host must send unknown paths to `index.html` (the Nginx config in §4.4 already does). The mobile app opens `instachat://p/…`, `instachat://reel/…` and `instachat://profile/…`. It also opens the same `https://` links once app links / universal links are set up. That needs the final Android package and iOS bundle ID (item 11):
  1. Serve `https://<web host>/.well-known/assetlinks.json` (Android) and `https://<web host>/.well-known/apple-app-site-association` (iOS), both from the web host.
  2. In `app.json`, add `android.intentFilters` (scheme `https`, your web host, `autoVerify: true`) and `ios.associatedDomains: ["applinks:<web host>"]`.
  3. Set `EXPO_PUBLIC_WEB_URL` to that host. It is also the base of every link the app shares.

### 4.14 Upgrade notes: groups, events, marketplace

- **New collection.** `groupposts` holds posts inside community groups.
- **Group admins.** Groups gain an `admins` list. Older groups have none, but their creator can still edit them. To make each creator an admin explicitly:
  ```js
  db.groups.find({ admins: { $exists: false } }).forEach((g) =>
    db.groups.updateOne({ _id: g._id }, { $set: { admins: [g.creator] } }))
  ```
- **Listings** gain `images` (up to 6 photos). `image` still holds the first photo, and listings that only have `image` still show it.
- **New indexes.** Mongoose builds them unless `autoIndex` is off:
  - `listings`: `{ isSold, createdAt }`, `{ isSold, price }`, and a text index on `title` and `description`.
  - `events`: `{ reminderSentAt, date }`.
  - `groups`: `{ members }`.
  - `groupposts`: `{ group, createdAt, _id }`.
- **Event reminders.** Each API process checks every 5 minutes for events starting within the next hour and notifies attendees once. Each event is claimed atomically, so running several processes is safe. To run the job on only one worker, set `EVENT_REMINDERS=off` on the others.

### 4.15 Upgrade notes: content moderation

- **Comment word filter.** It is on by default. New comments and replies on posts and reels are stored with abusive words masked (`idiot` → `i****`). The filter uses a built-in list plus anything in `MODERATION_BLOCKED_WORDS` (comma-separated). It catches simple character swaps (`@`→a, `0`→o, `1`→i) and suffixes, but not words inside other words. Set `MODERATION_WORD_FILTER=off` to disable it. Existing comments are not rewritten.
- **Strikes.** These actions on a pending report add one strike to the reported account: *remove content*, *warn* or *suspend*. An automatic takedown (below) also adds one. When an account reaches `MODERATION_STRIKE_LIMIT` strikes (default 3; `0` turns this off), it is banned automatically. Admin accounts are never auto-banned. Strikes are stored on `users.moderationStrikes`, and `strikeHistory` keeps the last 50 reasons.
- **Device blocks.** The web and mobile apps send a random per-install id in the `X-Device-Id` header, so make sure any proxy in front of the API forwards it. When an account is banned (by an admin, a report action or strikes), every device id it signed in from is added to the new `blockeddevices` collection. Login and sign-up from those devices then return `403` with code `DEVICE_BLOCKED`, whatever the account. Unbanning the account removes its blocks. The id is not tied to the hardware: reinstalling the app or clearing site data creates a new one. This is a deterrent, not a guarantee.
- **Upload scanning (opt-in).** Set `MODERATION_SCAN=rekognition` to check every new post and story *image* with Amazon Rekognition `DetectModerationLabels` once it has been created. The upload itself is never slowed down or failed. A finding at or above `MODERATION_MIN_CONFIDENCE` (default 80) becomes an automatic report in the admin queue (`source: auto`; filter with `GET /admin/reports?source=auto`).
  - **Takedown.** If `MODERATION_AUTO_REMOVE_CONFIDENCE` is set (for example 95), content at or above it is also deleted at once and counts as a strike.
  - **Mild findings** (swimwear, suggestive, alcohol, tobacco, gambling) are ignored unless `MODERATION_REPORT_MILD=on`, and are never taken down automatically.
  - **IAM.** The API's role needs `rekognition:DetectModerationLabels`, and Rekognition must be able to read the media bucket (the same role's `s3:GetObject` on `AWS_BUCKET_NAME`). Rekognition must be available in `AWS_REGION`, or set `MODERATION_REGION`. The bucket and Rekognition must be in the same region.
  - **Cost.** Rekognition charges per image. Check the current price before enabling this.
  - **Not covered.** Videos (reels and video posts) are not scanned. Rekognition video moderation is asynchronous (`StartContentModeration` plus an SNS callback); until that is added, videos rely on user reports.

### 4.16 Upgrade notes: product analytics and creator insights

- **New collection.** `analyticsevents` stores events on your own MongoDB; nothing goes to a third-party tracker.
  - **Server-side events:** `signup`, `login`, `post_created`, `reel_created`, `story_created`, `comment_created`, `follow`, `unfollow`, `message_sent`, `profile_view`, `reel_view`.
  - **App events:** `app_open` and `screen_view` (route names only, never ids), plus `link_copied` / `share`. The apps send these in batches to `POST /api/v1/analytics/events`, and the server drops any event name it doesn't know.
  - **Retention:** events expire after `ANALYTICS_RETENTION_DAYS` (default 180) through a TTL index. To change the value later, update the index with `collMod`, since Mongoose won't alter an existing TTL.
  - **Turning it off:** set `ANALYTICS=off` to stop recording.
  - **Privacy:** account deletion removes the person's events and the events about them, and the data download includes their own events.
- **Creator insights.** `GET /api/v1/users/me/insights?days=7|30|90` returns the account's profile visits, reel views, likes, comments and new followers per day, compared with the previous period, plus its top content. It appears in the web app at `/insights` (*Insights* on your profile) and in the mobile app (*Insights* under Story archive).
  - New followers count people who still follow; unfollows come from events.
  - Profile and reel views only start counting from this release.
- **Product overview for admins.** `GET /api/v1/admin/analytics?days=7|30|90` returns:
  - DAU, WAU, MAU and stickiness
  - daily active users, signups, posts and reels
  - event counts, users per platform, and top screens
- **Privacy policy.** It now covers usage events, the device identifier (§4.15) and automated image scanning. The policy version moved to `2026-12-09` (web `legalConfig.js` and backend `TERMS_VERSION`). Review the wording with whoever owns your legal text before launch.

### 4.17 Upgrade notes: admin panel queue, bulk actions, charts

- **Report queue.** Reports gain `assignedTo` and `assignedAt`, plus an index `{ assignedTo, status, createdAt }`.
  - The Reports page opens on *Open* (pending and reviewing) and filters by assignee (*mine*, *unassigned*, a given admin) and by source (user reports or automatic scans).
  - Assigning a report (`PUT /admin/reports/:id/assign`, body `{ assignee: 'me' | <adminId> | null }`) marks it *reviewing*. Unassigning puts it back to *pending*. Each assignment is written to the action log as `report.assign`.
  - The API accepts `status=open` and `assignee=me|unassigned|<id>`.
- **Bulk actions.** `POST /admin/bulk` takes `{ type, action, ids (≤100), reason | adminNotes, days }`:
  - reports: dismiss, warn, remove content, assign to me, unassign
  - posts, reels, stories and comments: delete
  - users: ban, unban, suspend

  Every item goes through the same handler as its single-item endpoint, so role guards, cleanup, strikes and audit entries are identical, and each item is logged separately. Account deletion is not offered in bulk. The panel adds checkboxes and a bulk bar to Reports, Posts, Reels, Stories, Comments and Users.
- **Dashboard.** Charts for 7, 30 or 90 days (from `GET /admin/analytics`):
  - DAU, WAU, MAU and stickiness
  - active users, signups, posts and reels
  - reports filed vs reviewed
  - users per platform, top screens and events

  The user page shows the account's strike count next to its moderation history.

### 4.18 Upgrade notes: resized images, web accessibility and styles

- **Resized images.** Set `IMAGE_VARIANTS=on` once the imageProcessor Lambda (section 3) is deployed. New posts then store:
  - `media.variants.thumbnail`: 150px webp (for a video, its poster frame)
  - `media.variants.medium`: 1080px webp

  The web app serves these through `srcset`/`sizes` with lazy loading. Grid tiles show a video's poster instead of loading the file. Mobile uses `medium` in the feed. Both fall back to the original while a copy is still being written, or if it is missing. Posts created before the switch keep `original` only and are unaffected. Leave the variable unset without the Lambda.
- **Web accessibility.**
  - Every dialog uses `components/Modal.jsx` (or its `useDialog` hook): `role="dialog"`, `aria-modal`, a labelled title, Escape to close, Tab kept inside, and focus returned on close.
  - Form labels are tied to their inputs. Clickable cards are keyboard-operable (`utils/a11y.js`).
  - There is a *Skip to content* link and a visible `:focus-visible` ring.
- **Web styles.** `src/index.css` is now a list of `@import`s from `src/styles/*.css`, one file per area. Keep the import order. Only three breakpoints are used: 600px, 767/768px and 1100px. The 900px rules (profile two-column layout, reel nav buttons) now switch at 1100px.

### 4.19 Upgrade notes: community filters, mobile navigation, offline handling

- **Groups and events lists.**
  - `GET /groups?sort=popular` orders by member count.
  - `GET /events` takes `range=week|month` (upcoming only) and `location=<text>`.
  - The web pages show cover-image cards, sort/filter controls, skeletons and empty states with a next step.
  - No index or data changes.
- **Mobile tabs.**
  - The tabs are now Home, Reels, Create, Inbox and Profile.
  - Search opens from the Home header (`ROUTES.SEARCH` is a stack screen now).
  - Notifications are a header bell with a live unread badge on Home and Profile.
- **Theme tokens.** Colours live in `frontend/shared/src/theme/tokens.js`.
  - Web: `npm run theme` in `frontend/web` regenerates `src/styles/tokens.css`. A test fails if you forget.
  - Mobile: `src/theme/colors.js` reads the `nebula` palette.
  - The mobile sign-in screens are dark now, like the rest of the app.
- **Mobile polish.**
  - Liking gives haptic feedback.
  - Double-tapping a photo shows a heart.
  - Post likes, reel likes and follows update at once and roll back if the request fails.
  - Every list screen has pull-to-refresh.
- **Offline.**
  - Both apps show a "No connection" strip.
  - Likes, saves and follows made while offline are held and sent on reconnect. They are dropped after 10 minutes.
  - Other requests fail at once with `code: 'OFFLINE'`.
  - A read that hits a network blip is retried once.
- **New native modules (mobile): `expo-haptics` and `@react-native-community/netinfo`.** Ship this release as a new store build (EAS build), not as an over-the-air update. Older binaries don't contain these modules.

### Make the first admin

```bash
node src/scripts/makeAdmin.js your-email@example.com
```

---

## 5. Admin panel

The Vite build is static output — it doesn't need Node running in production, just a place to serve files from:

```bash
cd admin-panel
npm ci
npm run build   # outputs dist/
```

Simplest option: serve `dist/` from the same Nginx on the Lightsail instance under a subdomain (`admin.yourdomain.com`), pointing `location /api` to `http://127.0.0.1:5000` (mirroring `vite.config.ts`'s dev proxy) so `admin-panel/src/services/api.ts`'s relative `baseURL: '/api/v1'` keeps working unchanged. Alternatively host `dist/` on S3+CloudFront like the media bucket, with the API domain hit directly by the compiled JS (would need `API_BASE` in `api.ts` to become an absolute URL first, since it currently assumes a same-origin proxy).

---

### Security headers for the web app and admin panel

Both production builds include a Content-Security-Policy `<meta>` tag, generated at build time by the two `vite.config` files. It allows:

- scripts only from the app's own origin: no inline scripts, no `eval`, and Trusted Types enforced, which blocks HTML injected through `innerHTML`-style DOM APIs
- network calls only to the API, its WebSocket and **your** S3 bucket
- images and video only from your CDN and bucket

This was checked in Chrome on every main page of both apps against a real backend: no violations, and injected scripts and HTML were blocked.

The policy is built from env variables, and `vite build` **fails** if a required one is missing:

| App | Required | Optional |
|---|---|---|
| web (`frontend/web`) | `VITE_API_URL`, `VITE_CDN_URL`, `VITE_S3_BUCKET_URL` | `VITE_SOCKET_URL` (defaults to the API origin) |
| admin (`admin-panel`) | `VITE_CDN_URL` | `VITE_S3_BUCKET_URL` (legacy media URLs) |

If you change a domain, rebuild. A clickjacking guard can't be set from a `<meta>` tag, so add these lines inside each static site's nginx `server { }` block:

```nginx
add_header Content-Security-Policy "frame-ancestors 'none'" always;
add_header X-Frame-Options "DENY" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
```

**Optional: get alerted to blocked attacks.** A `<meta>` policy can't report violations. To have browsers report them to Sentry:
1. Copy the policy from the built `dist/index.html` (the `content="..."` of the CSP `<meta>` tag).
2. Send it as a report-only header with your Sentry CSP report URL appended (Sentry → Project Settings → Security Headers):

```nginx
add_header Content-Security-Policy-Report-Only "<the exact policy from dist/index.html>; report-uri https://o0.ingest.sentry.io/api/<project>/security/?sentry_key=<key>" always;
```

It has to be the same policy, or Sentry fills with false alarms. Report-only never blocks anything itself; the `<meta>` tag does the enforcing.

## 6. Mobile app

The API and socket URLs come from `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_SOCKET_URL` (see `frontend/instachat/.env.example`) and default to `https://api.grownoww.com`. For local development put your LAN IP in `frontend/instachat/.env` (gitignored). Then build with EAS as usual.

Ship the app update together with this backend release: private accounts, follow requests, email-change verification and server-side logout all need the new screens.

---

## Terms and Privacy Policy

The web app serves public pages at `/terms` and `/privacy`, linked from sign-up (web and mobile) and from Settings. They describe what the app actually does. Before launch:

1. Fill in `frontend/web/src/pages/legal/legalConfig.js`: company name, address, contact emails, governing law, hosting region and log/backup retention. Until you do, both pages show a "Draft" banner.
2. Have a lawyer review the text for the countries you operate in.
3. Give `https://<your web domain>/privacy` to the App Store and Play Store as the privacy policy URL, and fill in their data-safety forms to match it.
4. Set `EXPO_PUBLIC_WEB_URL` for the mobile build so its links point at these pages.
5. When the terms change materially, bump `version` in `legalConfig.js` **and** `TERMS_VERSION` in `backend/src/controllers/auth.controller.js`. Each user's acceptance is stored with the version they agreed to.

## Security checklist before going live

- [ ] `JWT_SECRET` is a long random value, not reused from dev
- [ ] `.env` is not committed (confirm `backend/.gitignore` covers it) and file permissions are `600` on the instance
- [ ] Lightsail firewall only allows 22/80/443 inbound; Redis/Mongo (if ever local) not exposed externally
- [ ] S3 bucket keeps Block Public Access on; only CloudFront (via OAC) and the presigned-URL flow touch it
- [ ] `ALLOWED_ORIGINS` lists exactly your web + admin origins (CORS fails closed in production without it)
- [ ] `NODE_ENV=production` set (JSON logs, debug logs off, Redis-backed limits/sockets, internal error details hidden)
- [ ] `SENTRY_DSN` set and a test error shows up in Sentry
- [ ] If reel streaming is on: `MEDIA_WEBHOOK_SECRET` matches the stack's `MediaWebhookSecret`, a new reel gets an `hlsUrl` within a minute or two, and `FailedMediaEvents` is empty
- [ ] Backups scheduled AND one restore drill done (section 7)
- [ ] Load test run against staging (section 8)
- [ ] SSH access via key only, password auth disabled on the Lightsail instance

## 7. Monitoring and backups

**Health checks.** Point an uptime monitor (UptimeRobot, Better Stack, CloudWatch Synthetics) at `https://api.yourdomain.com/api/v1/health/ready`. It returns 503 if MongoDB or PostgreSQL is unreachable. `/api/v1/health` is a plain liveness check.

**Logs.** In production every line is JSON with `requestId`, `method`, `path`, `status`, `durationMs`, `userId`. Every response carries an `X-Request-Id` header, and error responses include `requestId`, so a user's bug report can be matched to its log lines and its Sentry event. Ship PM2's logs to your aggregator (e.g. the CloudWatch agent, or `pm2 install pm2-logrotate` at minimum).

**Metrics, dashboards and alerts.** The API exports Prometheus metrics (`backend/src/utils/metrics.js`):
- request rate and status per route pattern (`instachat_http_requests_total`)
- a latency histogram per route (`instachat_http_request_duration_seconds`)
- slow requests (`instachat_http_slow_requests_total`)
- open sockets
- background-job outcomes
- Node process metrics: event-loop lag, memory, CPU, GC

Requests slower than `SLOW_REQUEST_MS` (default 1000) are also logged at `warn` as `slow request`, with their route and requestId.

1. **Expose the metrics.**
   - **Single process:** set `METRICS_TOKEN` (a long random string) and scrape `https://api.yourdomain.com/metrics` with `Authorization: Bearer <token>`. Without the token the endpoint returns 404.
   - **pm2 cluster (`-i N`):** also set `METRICS_PORT=9101`. Process *k* then serves its own metrics on `127.0.0.1:(9101+k)/metrics`, and Prometheus scrapes one target per process. Otherwise each scrape lands on a random process and the counters jump around. Keep these ports closed in the security group.
2. **Prometheus.** Start from `backend/ops/monitoring/prometheus.yml`: one target per process, with the token in `credentials_file`. Load the alert rules in `backend/ops/monitoring/alerts.yml`:
   - process down
   - 5xx rate above 2%
   - a single route failing
   - p95 above 1 s overall, or above 2.5 s for one route
   - event-loop lag
   - memory
   - a background job failing repeatedly

   Route the alerts with Alertmanager (or Grafana Alerting) to email, Slack or PagerDuty: `severity: page` for paging, `ticket` for daytime. Grafana Cloud's free tier works too: run Grafana Alloy on the server to scrape and forward, and import the rules there.
3. **Dashboard.** Import `backend/ops/monitoring/grafana-dashboard.json` into Grafana and pick the Prometheus data source. It shows:
   - request rate, error rate, p50/p95/p99
   - the slowest routes and 5xx by route
   - slow requests, 4xx
   - event-loop lag, memory, CPU
   - sockets and jobs
4. **Sentry performance.** `SENTRY_TRACES_SAMPLE_RATE` (e.g. `0.1`) turns on tracing, so a slow route in the dashboard can be followed to individual traces. In Sentry, add alerts for a spike in new issues and for p95 transaction duration as a second line of defence.

The web and mobile apps do not report client-side errors or performance yet: the shared `logger` has a `setErrorReporter` hook for wiring in a client SDK.

**Backups.** First turn on your providers' own backups: MongoDB Atlas continuous backup, and automated backups / point-in-time recovery on managed PostgreSQL. Then add an off-site copy of both databases with `backend/ops/backup.sh`, which needs `mongodb-database-tools`, `postgresql-client` and the AWS CLI:

```bash
# backend/.env:  BACKUP_S3_URI=s3://instachat-backups/prod   (separate bucket: versioning on, public access blocked, lifecycle expiry e.g. 30 days)
15 3 * * * cd /home/ubuntu/instachat/backend && ./ops/backup.sh >> /home/ubuntu/backup.log 2>&1
```

**Restore drill (do this before launch).** Restore the latest backup into scratch databases and check the counts:

```bash
./ops/restore.sh s3://instachat-backups/prod/<timestamp> "<scratch mongo uri>" "<scratch postgres url>"
```

## 8. Load testing

Before launch, run `backend/ops/loadtest.k6.js` with [k6](https://k6.io) against a staging copy that has production-sized data (instructions are at the top of the file). It fails if p95 latency is over 500 ms or more than 1% of requests error. Keep the instance's CPU, memory and database metrics open during the run, since they show which part saturates first.

## Rollback

Since deploy is just `git pull` + `pm2 restart`, keep it reversible. Database migrations only ever add tables, so older code keeps working against a newer schema. Rolling back past the PostgreSQL split is the exception: follows made since then exist only in PostgreSQL.

```bash
git log --oneline -5   # find the last good commit
git checkout <commit>
npm ci --omit=dev
pm2 restart instachat-api
```
