import api from '../services/api';
import { buildQuery } from './Group.api';

export const LISTING_CATEGORIES = [
  'Electronics',
  'Home',
  'Clothing',
  'Vehicles',
  'Sports',
  'Books',
  'Toys',
  'Other',
];

export const LISTING_SORTS = [
  { value: 'newest', label: 'Newest' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
];

/** { q?, category?, minPrice?, maxPrice?, sort?, includeSold?, seller?: 'me', page?, limit? } */
export const getListings = async (params = {}) => {
  const res = await api.get(`/marketplace${buildQuery(params)}`);
  return res.data;
};

/** imageKeys: up to 6 uploaded photo keys (imageKey still works for one). */
export const createListing = async ({ title, description, price, category, location, imageKey, imageKeys }) => {
  const res = await api.post('/marketplace', {
    title,
    description,
    price,
    category,
    location,
    imageKeys: imageKeys || (imageKey ? [imageKey] : undefined),
  });
  return res.data;
};

export const getListingById = async (listingId) => {
  const res = await api.get(`/marketplace/${listingId}`);
  return res.data;
};

/** Seller: any create field; imageKeys replaces the photos. */
export const updateListing = async (listingId, changes) => {
  const res = await api.patch(`/marketplace/${listingId}`, changes);
  return res.data;
};

export const setListingSold = async (listingId, isSold) => {
  const res = await api.put(`/marketplace/${listingId}/sold`, { isSold });
  return res.data;
};

export const deleteListing = async (listingId) => {
  const res = await api.delete(`/marketplace/${listingId}`);
  return res.data;
};

/** Sends the seller a message with the listing attached; returns the message. */
export const messageSeller = async (listingId, text) => {
  const res = await api.post(`/marketplace/${listingId}/message`, { text });
  return res.data;
};

export const formatPrice = (price) =>
  Number(price) === 0 ? 'Free' : `$${Number(price).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
