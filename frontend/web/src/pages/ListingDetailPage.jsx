import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { marketplaceApi } from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import ListingFormModal from '../components/community/ListingFormModal.jsx';
import { timeAgo } from '../utils/timeAgo.js';
import EmptyState from '../components/EmptyState.jsx';
import { failureState } from '../utils/loadState.js';

const { formatPrice } = marketplaceApi;

function Gallery({ images }) {
  const [index, setIndex] = useState(0);
  if (!images.length) return <div className="listing-image listing-image-fallback">No photos</div>;
  return (
    <div className="listing-gallery">
      <img className="listing-gallery-main" src={images[index]} alt={`Photo ${index + 1} of ${images.length}`} />
      {images.length > 1 && (
        <div className="listing-gallery-thumbs">
          {images.map((src, i) => (
            <button
              key={src}
              type="button"
              className={i === index ? 'active' : ''}
              onClick={() => setIndex(i)}
              aria-label={`Show photo ${i + 1}`}
              aria-pressed={i === index}
            >
              <img src={src} alt="" loading="lazy" decoding="async" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ListingDetailPage() {
  const { listingId } = useParams();
  const navigate = useNavigate();
  const [listing, setListing] = useState(null);
  const [state, setState] = useState('loading');
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await marketplaceApi.getListingById(listingId);
      setListing(res.data);
      setState('ready');
    } catch (err) {
      setState(failureState(err));
    }
  }, [listingId]);

  useEffect(() => {
    setState('loading');
    load();
  }, [load]);

  if (state === 'loading') return <div className="centered-message">Loading…</div>;
  if (state === 'error') {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load this listing"
        body="Check your connection and try again."
        onRetry={() => {
          setState('loading');
          load();
        }}
      />
    );
  }
  if (state === 'missing') {
    return (
      <div className="empty-state" role="status">
        <h2 className="page-title">This listing isn't available</h2>
        <Link to="/marketplace" className="follow-button">Back to marketplace</Link>
      </div>
    );
  }

  const message = async (e) => {
    e.preventDefault();
    setSending(true);
    setError('');
    try {
      const res = await marketplaceApi.messageSeller(listing._id, text.trim() || undefined);
      const chatId = res.data?.chat;
      navigate(`/messages/${chatId}`, {
        state: { receiverId: listing.seller?._id, username: listing.seller?.username },
      });
    } catch (err) {
      setError(err?.response?.data?.message || "Couldn't send your message");
    } finally {
      setSending(false);
    }
  };

  const setSold = async (isSold) => {
    try {
      await marketplaceApi.setListingSold(listing._id, isSold);
      setListing((l) => ({ ...l, isSold }));
    } catch (err) {
      window.alert(err?.response?.data?.message || "Couldn't update the listing");
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this listing?')) return;
    try {
      await marketplaceApi.deleteListing(listing._id);
      navigate('/marketplace', { replace: true });
    } catch (err) {
      window.alert(err?.response?.data?.message || "Couldn't delete the listing");
    }
  };

  return (
    <div className="detail-page">
      <Gallery images={listing.images || []} />
      <div className="detail-header">
        <div>
          <h1 className="detail-title">{listing.title}</h1>
          <div className="listing-price">{formatPrice(listing.price)}</div>
          <div className="post-time">
            {listing.category}
            {listing.location ? ` · ${listing.location}` : ''} · listed {timeAgo(listing.createdAt)}
          </div>
        </div>
        {listing.isMine && (
          <div className="detail-actions">
            <button className="follow-button secondary" onClick={() => setEditing(true)}>Edit</button>
            <button className="follow-button" onClick={() => setSold(!listing.isSold)}>
              {listing.isSold ? 'Mark as available' : 'Mark as sold'}
            </button>
            <button className="follow-button secondary" onClick={remove}>Delete</button>
          </div>
        )}
      </div>

      {listing.isSold && <div className="listing-sold-banner" role="status">This item has been sold.</div>}

      {listing.description && (
        <section className="detail-section">
          <h3>Details</h3>
          <p className="detail-description">{listing.description}</p>
        </section>
      )}

      <section className="detail-section">
        <h3>Seller</h3>
        <div className="person-row">
          <Avatar src={listing.seller?.profilePicture} username={listing.seller?.username} size={40} />
          <Link className="post-username" to={`/profile/${listing.seller?.username}`}>{listing.seller?.username}</Link>
        </div>
        {!listing.isMine && !listing.isSold && (
          <form onSubmit={message} className="composer">
            <label className="form-label" htmlFor="seller-message">Message the seller</label>
            <textarea
              id="seller-message"
              className="form-input"
              placeholder={`Hi! Is "${listing.title}" still available?`}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {error && <div className="form-error" role="alert">{error}</div>}
            <button type="submit" className="follow-button" disabled={sending}>
              {sending ? 'Sending…' : 'Send'}
            </button>
          </form>
        )}
      </section>

      {editing && (
        <ListingFormModal listing={listing} onClose={() => setEditing(false)} onSaved={(l) => setListing(l)} />
      )}
    </div>
  );
}
