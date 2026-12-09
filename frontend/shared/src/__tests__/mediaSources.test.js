import { describe, it, expect } from 'vitest';
import { mediaSources } from '../utils/mediaSources';

const O = 'https://cdn/x/posts/images/a.jpg';
const T = 'https://cdn/x/posts/images/thumbnail/a.webp';
const M = 'https://cdn/x/posts/images/medium/a.webp';

describe('mediaSources', () => {
  it('uses the original when there are no resized copies', () => {
    const r = mediaSources({ type: 'image', variants: { original: O, thumbnail: null } });
    expect(r).toMatchObject({ src: O, srcSet: undefined, fallback: null });
  });

  it('prefers medium and offers a srcset with the original as fallback', () => {
    const r = mediaSources({ type: 'image', variants: { original: O, thumbnail: T, medium: M } }, 'grid');
    expect(r.src).toBe(M);
    expect(r.srcSet).toBe(`${T} 150w, ${M} 1080w`);
    expect(r.fallback).toBe(O);
  });

  it('never shows a 150px thumbnail as the full-size image', () => {
    const r = mediaSources({ type: 'image', variants: { original: O, thumbnail: T } });
    expect(r.src).toBe(O);
    expect(mediaSources({ type: 'image', variants: { original: O, thumbnail: T } }, 'grid').src).toBe(T);
  });

  it('gives a video its poster frame, never the video file', () => {
    expect(mediaSources({ type: 'video', variants: { original: 'v.mp4' } }).src).toBeNull();
    expect(mediaSources({ type: 'video', variants: { original: 'v.mp4', thumbnail: 'p.jpg' } }).src).toBe('p.jpg');
  });
});
