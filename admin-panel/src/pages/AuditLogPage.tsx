import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ScrollText } from 'lucide-react';
import { auditApi } from '../services/api';
import { AdminAction, Pagination } from '../types';
import {
  PageHeader,
  Pagination as PaginationUI,
  LoadingState,
  EmptyState,
} from '../components/UI';
import {
  formatDate,
  timeAgo,
  getAdminActionLabel,
  describeAdminDetails,
} from '../utils/helpers';

/**
 * Every moderation action taken in the admin panel (superadmin only).
 * Read-only: entries can't be edited or removed.
 */
export default function AuditLogPage() {
  const [entries, setEntries] = useState<AdminAction[]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [action, setAction] = useState('');
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 50, total: 0, pages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchEntries = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError('');
      try {
        const res = await auditApi.getAll({ page, limit: 50, ...(action ? { action } : {}) });
        setEntries(res.data.data);
        setActions(res.data.actions || []);
        setPagination(res.data.pagination);
      } catch (err: any) {
        setError(err.response?.data?.message || 'Failed to load the audit log');
      } finally {
        setLoading(false);
      }
    },
    [action]
  );

  useEffect(() => {
    fetchEntries(1);
  }, [fetchEntries]);

  return (
    <div>
      <PageHeader title="Audit log" subtitle={`${pagination.total} moderation actions`} />

      <div className="mb-5">
        <label htmlFor="audit-action-filter" className="sr-only">
          Filter by action
        </label>
        <select
          id="audit-action-filter"
          value={action}
          onChange={(e) => setAction(e.target.value)}
          className="input max-w-xs"
        >
          <option value="">All actions</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {getAdminActionLabel(a)}
            </option>
          ))}
        </select>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <LoadingState />
        ) : error ? (
          <div className="py-12 text-center text-sm text-accent-red">{error}</div>
        ) : entries.length === 0 ? (
          <EmptyState title="No actions recorded" icon={<ScrollText className="w-10 h-10 text-faint" />} />
        ) : (
          <div className="divide-y divide-dark-800">
            {entries.map((entry) => {
              const summary = describeAdminDetails(entry.details);
              return (
                <div key={entry._id} className="px-5 py-3">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="text-sm text-dark-100">
                      <span className="font-medium">@{entry.actorUsername || 'unknown'}</span>
                      <span className="text-dark-400"> ({entry.actorRole}) </span>
                      {getAdminActionLabel(entry.action).toLowerCase()}
                      {entry.targetUser && (
                        <>
                          {' '}
                          <Link to={`/users/${entry.targetUser}`} className="text-accent-blue hover:underline">
                            {entry.targetUsername ? `@${entry.targetUsername}` : 'view account'}
                          </Link>
                        </>
                      )}
                    </p>
                    <span className="text-[10px] text-dark-500 flex-shrink-0" title={formatDate(entry.createdAt)}>
                      {timeAgo(entry.createdAt)}
                    </span>
                  </div>
                  {entry.reason && <p className="text-xs text-dark-300 mt-0.5">Reason: {entry.reason}</p>}
                  {summary && <p className="text-xs text-dark-400 mt-0.5">{summary}</p>}
                  <p className="text-[10px] text-dark-500 mt-1 font-mono">
                    {entry.targetType} {entry.targetId}
                    {entry.ip ? ` · ${entry.ip}` : ''}
                    {entry.requestId ? ` · req ${entry.requestId}` : ''}
                  </p>
                </div>
              );
            })}
          </div>
        )}
        <PaginationUI
          page={pagination.page}
          pages={pagination.pages}
          total={pagination.total}
          onPageChange={(p) => fetchEntries(p)}
        />
      </div>
    </div>
  );
}
