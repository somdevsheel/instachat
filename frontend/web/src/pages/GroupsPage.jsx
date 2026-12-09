import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { groupApi } from '@instachat/shared';
import Avatar from '../components/Avatar.jsx';
import { GroupsIcon, UsersIcon } from '../components/icons.jsx';
import CardCover, { CardGridSkeleton } from '../components/community/CardCover.jsx';
import EmptyState from '../components/EmptyState.jsx';
import SearchBar from '../components/community/SearchBar.jsx';
import Tabs from '../components/community/Tabs.jsx';
import GroupFormModal from '../components/community/GroupFormModal.jsx';

const TABS = [
  { value: 'all', label: 'Discover' },
  { value: 'mine', label: 'Your groups' },
];

const SORTS = [
  { value: 'newest', label: 'Newest' },
  { value: 'popular', label: 'Most members' },
];

export default function GroupsPage() {
  const navigate = useNavigate();
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('all');
  const [sort, setSort] = useState('newest');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await groupApi.getGroups({
        q,
        filter: tab === 'mine' ? 'mine' : undefined,
        sort: sort === 'popular' ? 'popular' : undefined,
      });
      setGroups(res?.data || []);
    } catch {
      setError("Couldn't load groups.");
    } finally {
      setLoading(false);
    }
  }, [q, tab, sort]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleMembership = async (g) => {
    setGroups((prev) =>
      prev.map((x) =>
        x._id === g._id ? { ...x, isMember: !x.isMember, membersCount: x.membersCount + (x.isMember ? -1 : 1) } : x
      )
    );
    try {
      await groupApi.toggleGroupMembership(g._id);
    } catch (err) {
      window.alert(err?.response?.data?.message || "Couldn't update your membership");
      load();
    }
  };

  return (
    <div className="profile-page">
      <div className="page-header-row" style={{ marginBottom: 16 }}>
        <h2 className="page-title page-title--flush">Groups</h2>
        <button className="follow-button" onClick={() => setCreating(true)}>
          Create group
        </button>
      </div>

      <Tabs options={TABS} value={tab} onChange={setTab} label="Groups" />
      <div className="community-toolbar">
        <SearchBar placeholder="Search groups" onSearch={setQ} />
        <div className="community-filters">
          <select className="form-input" aria-label="Sort groups" value={sort} onChange={(e) => setSort(e.target.value)}>
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </div>
      </div>

      {loading && groups.length === 0 && <CardGridSkeleton />}
      {!loading && error && <EmptyState tone="error" title={error} onRetry={load} />}
      {!loading && !error && groups.length === 0 && (
        q ? (
          <EmptyState title={`No groups match "${q}"`} body="Try a different name, or start the group yourself." action={{ onClick: () => setCreating(true), label: 'Create group' }} />
        ) : tab === 'mine' ? (
          <EmptyState icon={<GroupsIcon />} title="You haven't joined any groups yet" body="Groups are where people share around a topic or a place." action={{ onClick: () => setTab('all'), label: 'Discover groups' }} />
        ) : (
          <EmptyState icon={<GroupsIcon />} title="No groups yet" body="Start one for your neighbourhood, team or hobby." action={{ onClick: () => setCreating(true), label: 'Create group' }} />
        )
      )}

      <div className="card-grid">
        {groups.map((g) => (
          <div key={g._id} className="entity-card">
            <Link to={`/groups/${g._id}`} className="entity-card-link">
              <CardCover src={g.coverImage} icon={<GroupsIcon />}>
                {(g.isAdmin || g.isMember) && (
                  <span className="card-cover-badges">
                    <span className="entity-badge">{g.isAdmin ? 'Admin' : 'Member'}</span>
                  </span>
                )}
              </CardCover>
              <div className="entity-card-body">
                <div className="entity-card-title">{g.name}</div>
                <div className="entity-card-meta">
                  <UsersIcon />
                  {g.membersCount} member{g.membersCount === 1 ? '' : 's'}
                </div>
                {g.description && <div className="entity-card-desc">{g.description}</div>}
                <div className="entity-card-footer">
                  <Avatar src={g.creator?.profilePicture} username={g.creator?.username} size={20} />
                  <span className="post-time">by {g.creator?.username}</span>
                </div>
              </div>
            </Link>
            {!g.isAdmin && (
              <div className="entity-card-actions">
                <button
                  className={`follow-button ${g.isMember ? 'secondary' : ''}`}
                  onClick={() => toggleMembership(g)}
                  aria-label={`${g.isMember ? 'Leave' : 'Join'} ${g.name}`}
                >
                  {g.isMember ? 'Leave' : 'Join'}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {creating && (
        <GroupFormModal onClose={() => setCreating(false)} onSaved={(g) => navigate(`/groups/${g._id}`)} />
      )}
    </div>
  );
}
