const mongoose = require("mongoose");
const validator = require("validator");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const userSchema = mongoose.Schema(
  {
    /* =========================
       BASIC INFO
    ========================= */

    name: {
      type: String,
      maxlength: [50, 'Name cannot exceed 50 characters'],
      required: true,
      trim: true,
    },

    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      validate(value) {
        if (!validator.isEmail(value)) {
          throw new Error("Invalid email");
        }
      },
    },

    password: {
      type: String,
      required: true,
      minlength: 8,
      select: false,
    },

    /* =========================
       ROLE & ADMIN
    ========================= */

    role: {
      type: String,
      enum: ["user", "admin", "superadmin"],
      default: "user",
    },

    /* =========================
       ACCOUNT STATUS
    ========================= */

    isBanned: {
      type: Boolean,
      default: false,
    },

    isSuspended: {
      type: Boolean,
      default: false,
    },

    suspendedUntil: {
      type: Date,
      default: null,
    },

    banReason: {
      type: String,
      default: "",
    },

    /* =========================
       MODERATION (services/moderation.service.js)
    ========================= */

    // Confirmed violations; MODERATION_STRIKE_LIMIT of them bans.
    moderationStrikes: {
      type: Number,
      default: 0,
    },

    strikeHistory: {
      type: [{ reason: String, at: Date, _id: false }],
      default: [],
      select: false,
    },

    // Client install ids (X-Device-Id) seen at login, most recent last;
    // blocked when the account is banned.
    knownDevices: {
      type: [String],
      default: [],
      select: false,
    },

    /* =========================
       PUSH NOTIFICATIONS
    ========================= */

    pushTokens: {
      type: [String],
      default: [],
      select: false,
    },

    /* =========================
       PERSONAL INFO
    ========================= */

    phone: {
      type: String,
      maxlength: [20, 'Phone cannot exceed 20 characters'],
      default: "",
      trim: true,
    },

    gender: {
      type: String,
      enum: ["male", "female", "other", "prefer_not_to_say", ""],
      default: "",
    },

    dateOfBirth: {
      type: Date,
      default: null,
    },

    /* =========================
       VERIFICATION
    ========================= */

    isVerified: {
      type: Boolean,
      default: false,
    },

    /* =========================
       PASSWORD SECURITY
    ========================= */

    // Consent record: when the user accepted the Terms + Privacy Policy
    // (and confirmed they're at least 13), and which version.
    termsAcceptedAt: {
      type: Date,
      default: null,
    },
    termsVersion: {
      type: String,
      default: null,
    },

    // Bumped by "log out of all devices": tokens carry the version they
    // were issued with (`tv` claim) and older ones are rejected.
    tokenVersion: {
      type: Number,
      default: 0,
    },

    passwordChangedAt: {
      type: Date,
      default: null,
    },

    passwordResetToken: {
      type: String,
      select: false,
    },

    passwordResetExpires: {
      type: Date,
    },

    /* =========================
       PRIVACY SETTINGS
    ========================= */

    isPrivate: {
      type: Boolean,
      default: false,
    },

    activityStatusVisible: {
      type: Boolean,
      default: true,
    },

    showReadReceipts: {
      type: Boolean,
      default: true,
    },

    // Per kind of notification: show it in the app (inApp) and/or send a
    // push. See services/notificationPrefs.js for the kinds.
    notificationPrefs: {
      type: new mongoose.Schema(
        Object.fromEntries(
          ['likes', 'comments', 'follows', 'mentions', 'reposts', 'messages', 'community'].map((k) => [
            k,
            {
              inApp: { type: Boolean, default: true },
              push: { type: Boolean, default: true },
            },
          ])
        ),
        { _id: false }
      ),
      default: () => ({}),
    },

    // LEGACY — blocks/mutes now live in PostgreSQL (graph.service);
    // nothing reads or writes these. db/scripts/dropLegacyGraphFields.js
    // removes the data; delete these fields (and followers, following,
    // closeFriends below) once it has run in production. Until then
    // select:false keeps the old arrays out of API responses.
    blockedUsers: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      select: false,
    },

    mutedUsers: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      select: false,
    },

    /* =========================
       SECURITY
    ========================= */

    twoFactorEnabled: {
      type: Boolean,
      default: false,
    },

    loginActivity: [
      {
        device: { type: String, default: "Unknown" },
        location: { type: String, default: "Unknown" },
        ip: { type: String, default: "" },
        loginAt: { type: Date, default: Date.now },
        isCurrent: { type: Boolean, default: false },
      },
    ],

    /* =========================
       PROFILE
    ========================= */

    profilePicture: {
      type: String,
      default: "",
    },

    bio: {
      type: String,
      maxlength: [150, 'Bio cannot exceed 150 characters'],
      default: "",
    },

    location: {
      type: String,
      maxlength: [100, 'Location cannot exceed 100 characters'],
      trim: true,
      default: "",
    },

    website: {
      type: String,
      maxlength: [200, 'Website cannot exceed 200 characters'],
      trim: true,
      default: "",
    },

    // LEGACY — follows/close friends now live in PostgreSQL
    // (graph.service). Read-only, see note on blockedUsers above.
    followers: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      select: false,
    },
    following: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      select: false,
    },
    closeFriends: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      select: false,
    },
    // Saved posts/reels are Save documents; see
    // scripts/migrateLikesAndSaves.js for the old savedPosts/savedReels.
    repostedReels: [
      {
        reel: { type: mongoose.Schema.Types.ObjectId, ref: "Reel" },
        repostedAt: { type: Date, default: Date.now },
      },
    ],

    lastSeen: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

/* =========================
   INSTANCE METHODS
========================= */

userSchema.methods.isPasswordMatch = async function (password) {
  return bcrypt.compare(password, this.password);
};

userSchema.methods.changedPasswordAfter = function (JWTTimestamp) {
  if (this.passwordChangedAt) {
    const changedTimestamp = Math.floor(
      this.passwordChangedAt.getTime() / 1000
    );
    return JWTTimestamp < changedTimestamp;
  }
  return false;
};

userSchema.methods.createPasswordResetToken = function () {
  const resetToken = crypto.randomBytes(32).toString("hex");

  this.passwordResetToken = crypto
    .createHash("sha256")
    .update(resetToken)
    .digest("hex");

  this.passwordResetExpires = Date.now() + 10 * 60 * 1000; // 10 min
  return resetToken;
};

/* =========================
   PRE-SAVE HOOK
========================= */

userSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();

  this.password = await bcrypt.hash(this.password, 10);

  if (!this.isNew) {
    this.passwordChangedAt = new Date(Date.now() - 1000);
  }

  next();
});

/* =========================
   AUTH CACHE INVALIDATION
   services/authCache.service.js caches a snapshot of each user for
   auth checks. Any write that changes a cached field (or deletes a
   user) drops that user's entry, so bans, suspensions, password
   changes and session revocation apply on the next request.
========================= */
const authCache = require("../services/authCache.service");

userSchema.pre("save", function (next) {
  this.$locals.authCacheStale =
    !this.isNew && authCache.SNAPSHOT_FIELDS.some((f) => this.isModified(f));
  next();
});

userSchema.post("save", async function (doc) {
  if (doc.$locals.authCacheStale) await authCache.invalidate(doc._id);
});

const QUERY_WRITES = [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "replaceOne",
  "findOneAndReplace",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
];

userSchema.pre(QUERY_WRITES, { document: false, query: true }, async function () {
  const op = this.op;
  const isDelete = /delete/i.test(op);
  const isReplace = /replace/i.test(op);
  if (!isDelete && !isReplace && !authCache.updateTouchesSnapshot(this.getUpdate())) {
    return;
  }

  // Collect the affected ids before the write runs (afterwards a delete
  // or a changed filter field would no longer match).
  const filter = this.getFilter();
  const id = filter && filter._id;
  const isPlainId =
    id && (typeof id === "string" || id instanceof mongoose.Types.ObjectId);
  this._authCacheIds = isPlainId
    ? [id]
    : await this.model.find(filter).distinct("_id").session(this.getOptions().session || null);
});

userSchema.post(QUERY_WRITES, { document: false, query: true }, async function () {
  if (this._authCacheIds) await authCache.invalidate(this._authCacheIds);
});

// doc.deleteOne()
userSchema.post("deleteOne", { document: true, query: false }, async function (doc) {
  await authCache.invalidate(doc._id);
});

// Content-visibility checks look up private accounts; most users are
// public, so only index those that aren't.
userSchema.index(
  { isPrivate: 1 },
  { partialFilterExpression: { isPrivate: true } }
);

// User search matches display names by prefix, ignoring case. The query
// must use the same collation (see NAME_SEARCH_COLLATION) to use this.
const NAME_SEARCH_COLLATION = { locale: "en", strength: 2 };
userSchema.index({ name: 1 }, { collation: NAME_SEARCH_COLLATION });

module.exports = mongoose.model("User", userSchema);
module.exports.NAME_SEARCH_COLLATION = NAME_SEARCH_COLLATION;