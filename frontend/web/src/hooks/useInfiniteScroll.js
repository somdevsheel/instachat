import { useEffect, useRef } from 'react';

/**
 * Calls onLoadMore when the returned sentinel ref scrolls within
 * `rootMargin` of the viewport. Pass enabled=false while loading, on
 * error, or at the end, so it never fires twice for one page.
 */
export default function useInfiniteScroll(onLoadMore, { enabled = true, rootMargin = '600px 0px' } = {}) {
  const ref = useRef(null);
  const callback = useRef(onLoadMore);
  callback.current = onLoadMore;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) callback.current();
      },
      { rootMargin }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled, rootMargin]);

  return ref;
}
