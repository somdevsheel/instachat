import React, { useEffect, useRef } from 'react';
import { uploadMediaFile } from '../../utils/uploadMedia.js';

/**
 * Pick photos. `items` is a list of { url, key? , file? }: existing photos
 * have a key, new ones a File (uploaded by uploadPicked on save).
 */
export default function ImagePicker({ items, onChange, max = 1, label = 'Add a photo' }) {
  const inputRef = useRef(null);

  // Free object URLs made for previews.
  useEffect(
    () => () => items.forEach((i) => i.file && URL.revokeObjectURL(i.url)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const add = (e) => {
    const files = Array.from(e.target.files || []).slice(0, max - items.length);
    e.target.value = '';
    if (!files.length) return;
    const picked = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
    onChange(max === 1 ? picked.slice(0, 1) : [...items, ...picked]);
  };

  const remove = (index) => onChange(items.filter((_, i) => i !== index));

  return (
    <div className="image-picker">
      {items.map((item, i) => (
        <div key={item.url} className="image-picker-item">
          <img src={item.url} alt={`Photo ${i + 1}`} />
          <button type="button" className="image-picker-remove" onClick={() => remove(i)} aria-label={`Remove photo ${i + 1}`}>
            ×
          </button>
        </div>
      ))}
      {items.length < max && (
        <button type="button" className="image-picker-add" onClick={() => inputRef.current?.click()}>
          {label}
          {max > 1 && <span className="post-time"> ({items.length}/{max})</span>}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple={max > 1}
        hidden
        onChange={add}
      />
    </div>
  );
}

/** Uploads the new files; returns every photo's storage key, in order. */
export async function uploadPicked(items) {
  const keys = [];
  for (const item of items) {
    if (item.key) keys.push(item.key);
    else if (item.file) keys.push((await uploadMediaFile(item.file)).key);
  }
  return keys;
}

/** Existing photo URLs → picker items (the key is the URL's path). */
export const itemsFromUrls = (urls = []) =>
  urls.filter(Boolean).map((url) => {
    try {
      return { url, key: decodeURIComponent(new URL(url).pathname.replace(/^\//, '')) };
    } catch {
      return { url };
    }
  });
