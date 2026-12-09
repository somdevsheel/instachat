/** Shareable links to content on this site. */
const origin = () => (typeof window !== 'undefined' ? window.location.origin : '');

export const postUrl = (postId) => `${origin()}/p/${postId}`;
export const reelUrl = (reelId) => `${origin()}/reel/${reelId}`;
export const profileUrl = (username) => `${origin()}/profile/${encodeURIComponent(username)}`;

/** Copies `text`; resolves true on success. */
export const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};
