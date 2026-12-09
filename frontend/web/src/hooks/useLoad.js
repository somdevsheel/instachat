import { useCallback, useEffect, useRef, useState } from 'react';

const messageOf = (err) => err?.response?.data?.message || 'Something went wrong. Check your connection.';

/**
 * Loads data once on mount and exposes `reload` for a "Try again" button.
 * `load` returns a promise of the API response; `pick(res)` extracts the
 * value (defaults to res.data). Ignores results that arrive after unmount
 * or after a newer reload.
 */
export default function useLoad(load, { pick = (res) => res?.data, initial = [] } = {}) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const pickRef = useRef(pick);
  pickRef.current = pick;

  const reload = useCallback(() => {
    const n = ++seq.current;
    setLoading(true);
    setError('');
    return Promise.resolve()
      .then(() => loadRef.current())
      .then((res) => {
        if (n === seq.current) setData(pickRef.current(res) ?? initial);
      })
      .catch((err) => {
        if (n === seq.current) setError(messageOf(err));
      })
      .finally(() => {
        if (n === seq.current) setLoading(false);
      });
    // `initial` is a default; changing it later shouldn't refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    reload();
    return () => {
      seq.current += 1;
    };
  }, [reload]);

  return { data, setData, loading, error, reload };
}
