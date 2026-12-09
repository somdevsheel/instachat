import { useCallback, useEffect, useState, ReactNode } from 'react';
import { bulkApi, BulkResult } from '../services/api';

/** Checkbox selection for a page of rows. Clears when the rows change. */
export function useSelection(ids: string[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const key = ids.join(',');

  useEffect(() => {
    setSelected(new Set());
  }, [key]);

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const allSelected = ids.length > 0 && ids.every((id) => selected.has(id));
  const toggleAll = useCallback(() => {
    setSelected(allSelected ? new Set() : new Set(ids));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allSelected, key]);

  return {
    selected,
    ids: Array.from(selected),
    count: selected.size,
    isSelected: (id: string) => selected.has(id),
    toggle,
    toggleAll,
    allSelected,
    clear: () => setSelected(new Set()),
  };
}

export function SelectBox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <input
      type="checkbox"
      className="w-4 h-4 accent-blue-500 cursor-pointer"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      aria-label={label}
    />
  );
}

export interface BulkOption {
  action: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  /** Ask for a reason / note before running. */
  confirm?: string;
}

/**
 * Bar shown while rows are selected: runs one bulk action over them
 * (POST /admin/bulk) and reports how many succeeded.
 */
export function BulkBar({
  type,
  selection,
  options,
  onDone,
  noteField = 'reason',
}: {
  type: string;
  selection: ReturnType<typeof useSelection>;
  options: BulkOption[];
  onDone: () => void;
  noteField?: 'reason' | 'adminNotes';
}) {
  const [running, setRunning] = useState<BulkOption | null>(null);
  const [confirming, setConfirming] = useState<BulkOption | null>(null);
  const [note, setNote] = useState('');
  const [result, setResult] = useState<BulkResult | null>(null);

  if (selection.count === 0 && !result) return null;

  const run = async (opt: BulkOption) => {
    setConfirming(null);
    setRunning(opt);
    try {
      const res = await bulkApi.run(type, opt.action, selection.ids, { [noteField]: note });
      setResult(res.data.data);
      selection.clear();
      setNote('');
      onDone();
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } } };
      alert(e.response?.data?.message || 'Bulk action failed');
    } finally {
      setRunning(null);
    }
  };

  return (
    <div
      className="flex flex-wrap items-center gap-2 px-4 py-3 mb-3 rounded-lg"
      style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--border-primary)' }}
      role="region"
      aria-label="Bulk actions"
    >
      {selection.count > 0 ? (
        <>
          <span className="text-sm text-heading font-medium mr-2">{selection.count} selected</span>
          {options.map((opt) => (
            <button
              key={opt.action}
              type="button"
              className={`btn text-xs py-1.5 px-3 ${opt.danger ? 'btn-danger' : 'btn-ghost'}`}
              disabled={Boolean(running)}
              onClick={() => (opt.confirm ? setConfirming(opt) : run(opt))}
            >
              {opt.icon} {running === opt ? 'Working…' : opt.label}
            </button>
          ))}
          <button type="button" className="btn btn-ghost text-xs py-1.5 px-3 ml-auto" onClick={selection.clear}>
            Clear
          </button>
        </>
      ) : (
        result && (
          <>
            <span className="text-sm text-heading" role="status">
              Done: {result.succeeded} succeeded{result.failed ? `, ${result.failed} failed` : ''}.
            </span>
            {result.failed > 0 && (
              <span className="text-xs text-muted">
                {result.results
                  .filter((r) => !r.ok)
                  .slice(0, 3)
                  .map((r) => r.message)
                  .join('; ')}
              </span>
            )}
            <button type="button" className="btn btn-ghost text-xs py-1.5 px-3 ml-auto" onClick={() => setResult(null)}>
              Dismiss
            </button>
          </>
        )
      )}

      {confirming && (
        <div className="modal-overlay" onClick={() => setConfirming(null)}>
          <div
            className="modal-content animate-fade-in p-5"
            role="dialog"
            aria-modal="true"
            aria-label={confirming.label}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display font-semibold text-heading mb-2">
              {confirming.label} ({selection.count})
            </h3>
            <p className="text-muted text-sm mb-3">{confirming.confirm}</p>
            <label className="text-xs text-muted block mb-1" htmlFor="bulk-note">
              {noteField === 'adminNotes' ? 'Admin notes' : 'Reason'} (optional)
            </label>
            <textarea id="bulk-note" className="input w-full" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex justify-end gap-3 mt-4">
              <button className="btn btn-ghost" onClick={() => setConfirming(null)}>Cancel</button>
              <button className={`btn ${confirming.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => run(confirming)}>
                {confirming.label}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
