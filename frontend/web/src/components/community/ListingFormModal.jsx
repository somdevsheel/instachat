import React, { useState } from 'react';
import { marketplaceApi } from '@instachat/shared';
import ImagePicker, { uploadPicked, itemsFromUrls } from './ImagePicker.jsx';
import Modal from '../Modal.jsx';

/** Create a listing, or edit one (pass `listing`). Up to 6 photos. */
export default function ListingFormModal({ listing, onClose, onSaved }) {
  const [title, setTitle] = useState(listing?.title || '');
  const [price, setPrice] = useState(listing ? String(listing.price) : '');
  const [category, setCategory] = useState(listing?.category || 'Other');
  const [location, setLocation] = useState(listing?.location || '');
  const [description, setDescription] = useState(listing?.description || '');
  const [photos, setPhotos] = useState(itemsFromUrls(listing?.images || []));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || price === '') return;
    setSubmitting(true);
    setError('');
    try {
      const imageKeys = await uploadPicked(photos);
      const body = { title: title.trim(), price: Number(price), category, location, description, imageKeys };
      const res = listing
        ? await marketplaceApi.updateListing(listing._id, body)
        : await marketplaceApi.createListing(body);
      onSaved(res.data);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Couldn't save the listing");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy="listing-form-title">
      <h2 id="listing-form-title" className="modal-title">{listing ? 'Edit listing' : 'New listing'}</h2>
      <form onSubmit={submit}>
        <ImagePicker items={photos} onChange={setPhotos} max={6} label="Add photos" />
        <label className="form-label" htmlFor="listing-title">Title</label>
        <input id="listing-title" className="form-input" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} required />
        <label className="form-label" htmlFor="listing-price">Price</label>
        <input
          id="listing-price"
          className="form-input"
          type="number"
          min="0"
          step="0.01"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          required
        />
        <label className="form-label" htmlFor="listing-category">Category</label>
        <select id="listing-category" className="form-input" value={category} onChange={(e) => setCategory(e.target.value)}>
          {marketplaceApi.LISTING_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <label className="form-label" htmlFor="listing-location">Location</label>
        <input id="listing-location" className="form-input" value={location} onChange={(e) => setLocation(e.target.value)} />
        <label className="form-label" htmlFor="listing-desc">Description</label>
        <textarea id="listing-desc" className="form-input" rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="modal-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="follow-button" disabled={!title.trim() || price === '' || submitting}>
            {submitting ? 'Saving…' : listing ? 'Save' : 'List item'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
