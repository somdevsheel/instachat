import React, { useEffect, useRef } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

// Open dialogs, innermost last, so Escape and Tab only act on the top one
// when a modal opens another (e.g. Report from inside a post).
const stack = [];

function focusables(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

/**
 * Dialog behaviour for any overlay: closes on Escape, keeps Tab focus inside
 * `ref`, locks page scroll, and returns focus to where it was on close.
 * Only the innermost open dialog reacts to keys.
 */
export function useDialog(ref, onClose, { initialFocus = true } = {}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const card = ref.current;
    if (!card) return undefined;
    const previous = document.activeElement;
    stack.push(card);

    if (initialFocus && !card.contains(document.activeElement)) {
      const autofocus = card.querySelector('[autofocus]');
      const target = autofocus || focusables(card)[0] || card;
      target.focus({ preventScroll: true });
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e) => {
      if (stack[stack.length - 1] !== card) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables(card);
      if (items.length === 0) {
        e.preventDefault();
        card.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !card.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);

    return () => {
      document.removeEventListener('keydown', onKey, true);
      const i = stack.lastIndexOf(card);
      if (i !== -1) stack.splice(i, 1);
      if (stack.length === 0) document.body.style.overflow = prevOverflow;
      if (previous && typeof previous.focus === 'function' && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
    // Run once per open; onClose is read through a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return onCloseRef;
}

/**
 * Accessible modal dialog: role="dialog" + aria-modal, labelled by the
 * element whose id is `labelledBy` (or by `label`), closes on Escape and on a
 * backdrop click, keeps Tab focus inside, and puts focus back where it was
 * when it closes.
 */
export default function Modal({
  onClose,
  labelledBy,
  label,
  className = '',
  initialFocus = true,
  children,
}) {
  const cardRef = useRef(null);
  const onCloseRef = useDialog(cardRef, onClose, { initialFocus });

  return (
    <div className="modal-backdrop" onClick={() => onCloseRef.current?.()}>
      <div
        ref={cardRef}
        className={`modal-card ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
