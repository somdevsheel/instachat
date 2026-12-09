/**
 * ======================================================
 * MARKETPLACE
 * ======================================================
 *   GET    /marketplace?q=&category=&minPrice=&maxPrice=&sort=newest|price_asc|price_desc
 *          &includeSold=true&seller=me          browse / search / filter
 *   POST   /marketplace                         { title, price, description?, category?,
 *                                                 location?, imageKeys? (≤ 6) | imageKey }
 *   GET    /marketplace/:listingId              detail (isMine)
 *   PATCH  /marketplace/:listingId              seller: any create field; imageKeys replaces the photos
 *   PUT    /marketplace/:listingId/sold         seller: { isSold }
 *   DELETE /marketplace/:listingId              seller
 *   POST   /marketplace/:listingId/message      buyer: { text? } → a message to the
 *                                               seller with the listing attached
 */
const mongoose = require('mongoose');
const Listing = require('../models/Listing');
const Chat = require('../models/chat.model');
const catchAsync = require('../utils/catchAsync');
const getPagination = require('../utils/pagination');
const escapeRegex = require('../utils/escapeRegex');
const { verifyUploadedMedia } = require('../utils/verifyUpload');
const { deleteS3Keys } = require('../utils/s3Media');
const str = require('../utils/str');
const graph = require('../services/graph.service');

const CDN_BASE_URL =
  process.env.CDN_BASE_URL ||
  `https://${process.env.AWS_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com`;

const MAX_PHOTOS = 6;
const MAX_PRICE = 1e9;
const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  price_asc: { price: 1, createdAt: -1 },
  price_desc: { price: -1, createdAt: -1 },
};

const idOf = (v) => String(v?._id || v);
const notFound = (res) => res.status(404).json({ success: false, message: 'Listing not found' });
const bad = (res, message) => res.status(400).json({ success: false, message });

const validPrice = (price) => {
  const n = Number(price);
  return price !== null && price !== '' && price !== undefined && Number.isFinite(n) && n >= 0 && n <= MAX_PRICE;
};

/**
 * Verifies uploaded photo keys (except ones in `known`, already on the
 * listing); returns [{ key, url }] or throws 400.
 */
const photosFromKeys = async (keys, userId, known = new Set()) => {
  const fail = (message) => {
    const err = new Error(message);
    err.statusCode = 400;
    return err;
  };
  if (!Array.isArray(keys)) throw fail('imageKeys must be a list');
  const unique = [...new Set(keys.filter((k) => typeof k === 'string' && k))];
  if (unique.length > MAX_PHOTOS) throw fail(`Up to ${MAX_PHOTOS} photos`);
  for (const key of unique) {
    if (!known.has(key)) await verifyUploadedMedia(key, userId, 'image');
  }
  return unique.map((key) => ({ key, url: `${CDN_BASE_URL}/${key}` }));
};

/** What clients get: photos as URLs, no storage keys. */
const view = (listing, userId) => {
  const l = listing.toObject ? listing.toObject() : listing;
  const images = (l.images || []).map((p) => p.url);
  return {
    ...l,
    images: images.length ? images : l.image ? [l.image] : [],
    isMine: idOf(l.seller) === userId,
  };
};

/* ======================================================
   CREATE
====================================================== */
exports.createListing = catchAsync(async (req, res) => {
  const { title, description, price, category, location, imageKey, imageKeys } = req.body || {};
  const userId = req.user.id;

  if (typeof title !== 'string' || !title.trim()) return bad(res, 'Title is required');
  if (!validPrice(price)) return bad(res, 'A valid price is required');

  const photos = await photosFromKeys(imageKeys ?? (imageKey ? [imageKey] : []), userId);
  const listing = await Listing.create({
    title: title.trim(),
    description: str(description) || '',
    price: Number(price),
    category: str(category) || 'Other',
    location: str(location) || '',
    image: photos[0]?.url || null,
    images: photos,
    seller: userId,
  });

  await listing.populate('seller', 'username profilePicture');
  res.status(201).json({ success: true, data: view(listing, userId) });
});

/* ======================================================
   BROWSE / SEARCH / FILTER
====================================================== */
exports.getListings = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const { limit, skip } = getPagination(req.query);
  const blocked = await graph.getBlockedEitherWayIds(userId);

  const filter = {};
  if (req.query.seller === 'me') {
    filter.seller = userId;
  } else {
    filter.seller = { $nin: blocked };
    if (req.query.includeSold !== 'true') filter.isSold = false;
  }

  const q = str(req.query.q);
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: 'i' };
    filter.$or = [{ title: rx }, { description: rx }];
  }
  const category = str(req.query.category);
  if (category && category !== 'All') filter.category = category;

  const price = {};
  if (validPrice(req.query.minPrice)) price.$gte = Number(req.query.minPrice);
  if (validPrice(req.query.maxPrice)) price.$lte = Number(req.query.maxPrice);
  if (Object.keys(price).length) filter.price = price;

  const listings = await Listing.find(filter)
    .populate('seller', 'username profilePicture')
    .sort(SORTS[req.query.sort] || SORTS.newest)
    .skip(skip)
    .limit(limit)
    .lean();

  res.status(200).json({ success: true, data: listings.map((l) => view(l, userId)) });
});

/* ======================================================
   DETAIL
====================================================== */
exports.getListingById = catchAsync(async (req, res) => {
  const userId = req.user.id;
  if (!mongoose.isValidObjectId(req.params.listingId)) return notFound(res);
  const listing = await Listing.findById(req.params.listingId)
    .populate('seller', 'username profilePicture')
    .lean();
  if (!listing) return notFound(res);
  if (idOf(listing.seller) !== userId && (await graph.isBlockedEitherWay(userId, idOf(listing.seller)))) {
    return notFound(res);
  }
  res.status(200).json({ success: true, data: view(listing, userId) });
});

const loadOwn = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.listingId)) {
    notFound(res);
    return null;
  }
  const listing = await Listing.findById(req.params.listingId);
  if (!listing) {
    notFound(res);
    return null;
  }
  if (idOf(listing.seller) !== req.user.id) {
    res.status(403).json({ success: false, message: 'Not authorized' });
    return null;
  }
  return listing;
};

/* ======================================================
   EDIT
====================================================== */
exports.updateListing = catchAsync(async (req, res) => {
  const listing = await loadOwn(req, res);
  if (!listing) return undefined;
  const { title, description, price, category, location, imageKeys } = req.body || {};

  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) return bad(res, 'Title is required');
    listing.title = title.trim();
  }
  if (price !== undefined) {
    if (!validPrice(price)) return bad(res, 'A valid price is required');
    listing.price = Number(price);
  }
  if (description !== undefined) listing.description = str(description);
  if (category !== undefined) listing.category = str(category) || 'Other';
  if (location !== undefined) listing.location = str(location);

  let removedKeys = [];
  if (imageKeys !== undefined) {
    const keep = new Set((listing.images || []).map((p) => p.key));
    const photos = await photosFromKeys(imageKeys, req.user.id, keep);
    const next = new Set(photos.map((p) => p.key));
    removedKeys = [...keep].filter((k) => !next.has(k));
    listing.images = photos;
    listing.image = photos[0]?.url || null;
  }

  await listing.save();
  await deleteS3Keys(removedKeys);
  await listing.populate('seller', 'username profilePicture');
  res.status(200).json({ success: true, data: view(listing, req.user.id) });
});

/* ======================================================
   MARK AS SOLD / AVAILABLE
====================================================== */
exports.setSold = catchAsync(async (req, res) => {
  const listing = await loadOwn(req, res);
  if (!listing) return undefined;
  if (typeof req.body?.isSold !== 'boolean') return bad(res, 'isSold must be true or false');
  listing.isSold = req.body.isSold;
  await listing.save();
  res.status(200).json({ success: true, data: { isSold: listing.isSold } });
});

/* ======================================================
   DELETE
====================================================== */
exports.deleteListing = catchAsync(async (req, res) => {
  const listing = await loadOwn(req, res);
  if (!listing) return undefined;
  await deleteS3Keys((listing.images || []).map((p) => p.key));
  await Listing.deleteOne({ _id: listing._id });
  res.status(200).json({ success: true, message: 'Listing deleted' });
});

/* ======================================================
   MESSAGE THE SELLER
====================================================== */
exports.messageSeller = catchAsync(async (req, res, next) => {
  const buyerId = req.user.id;
  if (!mongoose.isValidObjectId(req.params.listingId)) return notFound(res);
  const listing = await Listing.findById(req.params.listingId).select('seller title isSold').lean();
  if (!listing) return notFound(res);
  const sellerId = idOf(listing.seller);
  if (sellerId === buyerId) return bad(res, "This is your listing");
  if (await graph.isBlockedEitherWay(buyerId, sellerId)) return notFound(res);
  if (listing.isSold) return bad(res, 'This item has been sold');

  const text = str(req.body?.text).slice(0, 1000) || `Hi! Is "${listing.title}" still available?`;

  let chat = await Chat.findOne({
    isGroup: false,
    participants: { $size: 2, $all: [buyerId, sellerId] },
  }).select('_id');
  if (!chat) chat = await Chat.create({ isGroup: false, participants: [buyerId, sellerId] });

  // Sent like any message (sockets, unread counts, push) via the chat API.
  req.body = { chatId: String(chat._id), receiverId: sellerId, text, listingId: String(listing._id) };
  return require('./chat.controller').sendMessage(req, res, next);
});
