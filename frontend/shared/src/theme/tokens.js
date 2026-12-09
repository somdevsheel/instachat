/**
 * Design tokens: the one source of colours, radii and shadows for every
 * client.
 *  - Web: `npm run theme` in frontend/web writes src/styles/tokens.css
 *    (one CSS custom property per key, kebab-cased, per theme). A test
 *    fails if that file is out of date.
 *  - Mobile: src/theme/colors.js reads the `nebula` palette (the app is
 *    dark-only) plus `gradients`.
 * Change a colour here, never in tokens.css or colors.js.
 */

const base = {
  radius: '12px',
  radiusSm: '8px',
  fontBody: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
};

export const palettes = {
  light: {
    ...base,
    bg: '#f3f4f6',
    surface: '#ffffff',
    surfaceRaised: '#f3f4f6',
    surfaceInput: '#f3f4f6',
    border: '#e5e7eb',
    borderSoft: '#d1d5db',
    textPrimary: '#111827',
    textSecondary: '#6b7280',
    textFaint: '#9ca3af',
    hover: 'rgba(124, 58, 237, 0.08)',
    accent: '#7c3aed',
    accentLight: '#8b5cf6',
    accentSoft: '#ede9fe',
    accentSofter: '#f5f3ff',
    accentPink: '#ec4899',
    danger: '#ef4444',
    success: '#16a34a',
    warning: '#d97706',
    shadow: '0 1px 3px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.05)',
    shadowMd: '0 4px 12px rgba(0, 0, 0, 0.08)',
    bodyBg: 'var(--bg)',
    topbarBg: 'var(--surface)',
    topbarBlur: 'none',
  },

  dark: {
    bg: '#14121c',
    surface: '#1c1a26',
    surfaceRaised: '#262330',
    surfaceInput: '#262330',
    border: '#322f3f',
    borderSoft: '#3d3a4d',
    textPrimary: '#f2f0f7',
    textSecondary: '#a8a4bc',
    textFaint: '#77748c',
    hover: 'rgba(167, 139, 250, 0.12)',
    accent: '#a78bfa',
    accentLight: '#c4b5fd',
    accentSoft: 'rgba(167, 139, 250, 0.16)',
    accentSofter: 'rgba(167, 139, 250, 0.1)',
    accentPink: '#f472b6',
    danger: '#f47174',
    success: '#2ecb6f',
    warning: '#fbbf24',
    shadow: '0 1px 3px rgba(0, 0, 0, 0.3), 0 1px 2px rgba(0, 0, 0, 0.2)',
    shadowMd: '0 4px 12px rgba(0, 0, 0, 0.35)',
  },

  // The "cosmic" dark skin: an opt-in theme on web, the only theme on mobile.
  nebula: {
    bg: '#0a0714',
    surface: '#181128',
    surfaceRaised: '#211932',
    surfaceInput: '#211932',
    border: 'rgba(139, 92, 246, 0.16)',
    borderSoft: 'rgba(139, 92, 246, 0.28)',
    textPrimary: '#f3f0ff',
    textSecondary: '#a79fc2',
    textFaint: '#655d80',
    hover: 'rgba(139, 92, 246, 0.09)',
    accent: '#8b5cf6',
    accentLight: '#a78bfa',
    accentSoft: 'rgba(139, 92, 246, 0.14)',
    accentSofter: 'rgba(139, 92, 246, 0.07)',
    accentPink: '#ec4899',
    danger: '#f5455c',
    success: '#2ecb6f',
    warning: '#fbbf24',
    radius: '16px',
    radiusSm: '10px',
    shadow: '0 0 0 1px rgba(139, 92, 246, 0.1), 0 8px 24px rgba(0, 0, 0, 0.35)',
    shadowMd: '0 0 0 1px rgba(139, 92, 246, 0.15), 0 12px 32px rgba(0, 0, 0, 0.45)',
    fontBody: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
    fontHeading: "'Outfit', -apple-system, BlinkMacSystemFont, sans-serif",
    bodyBg:
      'radial-gradient(ellipse 900px 500px at 15% -5%, rgba(139, 92, 246, 0.16), transparent), ' +
      'radial-gradient(ellipse 700px 500px at 100% 10%, rgba(236, 72, 153, 0.1), transparent), #0a0714',
    topbarBg: 'rgba(24, 17, 40, 0.85)',
    topbarBlur: 'blur(16px)',
  },
};

export const gradients = {
  brand: ['#8b5cf6', '#ec4899'],
  post: ['#8b5cf6', '#a855f7'],
  reel: ['#ef4444', '#ec4899'],
  story: ['#06b6d4', '#3b82f6'],
  storyRing: ['#8b5cf6', '#ec4899'],
};

const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * CSS for the web themes: `:root` is light, `[data-theme=…]` override it.
 * Dark and nebula only list what differs, so they inherit the rest.
 */
export function themeCss() {
  const block = (selector, tokens) =>
    `${selector} {\n${Object.entries(tokens)
      .map(([k, v]) => `  --${kebab(k)}: ${v};`)
      .join('\n')}\n}\n`;
  return [
    '/* Generated from frontend/shared/src/theme/tokens.js by `npm run theme`. Do not edit. */\n',
    block(':root', palettes.light),
    block(":root[data-theme='dark']", palettes.dark),
    block(":root[data-theme='nebula']", palettes.nebula),
  ].join('\n');
}
