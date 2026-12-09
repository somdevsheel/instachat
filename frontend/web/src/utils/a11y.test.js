import { describe, it, expect, vi } from 'vitest';
import { clickable } from './a11y.js';

describe('clickable', () => {
  it('exposes button semantics and keyboard activation', () => {
    const fn = vi.fn();
    const props = clickable(fn, 'Open');
    expect(props.role).toBe('button');
    expect(props.tabIndex).toBe(0);
    expect(props['aria-label']).toBe('Open');

    const e = (key) => ({ key, preventDefault: vi.fn() });
    props.onKeyDown(e('Enter'));
    props.onKeyDown(e(' '));
    props.onKeyDown(e('a'));
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
