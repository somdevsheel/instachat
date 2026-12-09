import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { marketplaceApi } from '@instachat/shared';
import SearchBar from '../components/community/SearchBar.jsx';
import Tabs from '../components/community/Tabs.jsx';
import ListingFormModal from '../components/community/ListingFormModal.jsx';
import CardCover, { CardGridSkeleton } from '../components/community/CardCover.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { MapPinIcon, StoreIcon } from '../components/icons.jsx';

const { LISTING_CATEGORIES, LISTING_SORTS, formatPrice } = marketplaceApi;
const TABS = [
  { value: 'browse', label: 'Browse' },
  { value: 'mine', label: 'Your listings' },
];

export default function MarketplacePage() {
  const navigate = useNavigate();
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState('browse');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sort, setSort] = useState('newest');
  const [searchKey, setSearchKey] = useState(0); // remounts the search box on "Clear filters"

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await marketplaceApi.getListings(
        tab === 'mine'
          ? { seller: 'me', q, sort }
          : { q, category: category === 'All' ? undefined : category, minPrice, maxPrice, sort }
      );
      setListings(res?.data || []);
    } catch {
      setError("Couldn't load listings.");
    } finally {
      setLoading(false);
    }
  }, [tab, q, category, minPrice, maxPrice, sort]);

  useEffect(() => {
    const t = setTimeout(load, 200); // price inputs: wait for typing to stop
    return () => clearTimeout(t);
  }, [load]);

  const filtered = tab === 'browse' && (q || category !== 'All' || minPrice || maxPrice);

  const clearFilters = () => {
    setQ('');
    setCategory('All');
    setMinPrice('');
    setMaxPrice('');
    setSearchKey((k) => k + 1);
  };

  return (
    <div className="profile-page">
      <div className="page-header-row" style={{ marginBottom: 16 }}>
        <h2 className="page-title page-title--flush">Marketplace</h2>
        <button className="follow-button" onClick={() => setCreating(true)}>Sell something</button>
      </div>

      <Tabs options={TABS} value={tab} onChange={setTab} label="Marketplace" />
      <div className="community-toolbar">
        <SearchBar key={searchKey} placeholder="Search marketplace" onSearch={setQ} />
        <div className="community-filters">
          {tab === 'browse' && (
            <>
              <select className="form-input" aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="All">All categories</option>
                {LISTING_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input
                className="form-input"
                type="number"
                min="0"
                placeholder="Min $"
                aria-label="Minimum price"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
              />
              <input
                className="form-input"
                type="number"
                min="0"
                placeholder="Max $"
                aria-label="Maximum price"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
              />
            </>
          )}
          <select className="form-input" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            {LISTING_SORTS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </div>
      </div>

      {filtered && !loading && !error && (
        <div className="community-results-note">
          {listings.length} result{listings.length === 1 ? '' : 's'}
          <button type="button" className="link-button" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      )}

      {loading && listings.length === 0 && <CardGridSkeleton ratio="4 / 3" />}
      {!loading && error && <EmptyState tone="error" title={error} onRetry={load} />}
      {!loading && !error && listings.length === 0 && (
        tab === 'mine' ? (
          <EmptyState icon={<StoreIcon />} title="You haven't listed anything yet" body="Sell things you no longer need to people nearby." action={{ onClick: () => setCreating(true), label: 'Sell something' }} />
        ) : filtered ? (
          <EmptyState title="Nothing matches these filters" body="Try another category or a wider price range." action={{ onClick: clearFilters, label: 'Clear filters' }} />
        ) : (
          <EmptyState icon={<StoreIcon />} title="No listings yet" body="Be the first to sell something." action={{ onClick: () => setCreating(true), label: 'Sell something' }} />
        )
      )}

      <div className="card-grid">
        {listings.map((l) => (
          <Link key={l._id} to={`/marketplace/${l._id}`} className="entity-card entity-card-link">
            <CardCover src={l.images?.[0]} icon={<StoreIcon />} ratio="4 / 3">
              {l.isSold && (
                <span className="card-cover-badges">
                  <span className="entity-badge">Sold</span>
                </span>
              )}
            </CardCover>
            <div className="entity-card-body">
              <div className="listing-price">{formatPrice(l.price)}</div>
              <div className="entity-card-title">{l.title}</div>
              <div className="entity-card-meta">{l.category}</div>
              {l.location && (
                <div className="entity-card-meta">
                  <MapPinIcon />
                  {l.location}
                </div>
              )}
            </div>
          </Link>
        ))}
      </div>

      {creating && (
        <ListingFormModal onClose={() => setCreating(false)} onSaved={(l) => navigate(`/marketplace/${l._id}`)} />
      )}
    </div>
  );
}
