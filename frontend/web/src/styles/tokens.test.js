import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { themeCss, palettes } from '../../../shared/src/theme/tokens.js';

describe('design tokens', () => {
  it('tokens.css is generated from shared/src/theme/tokens.js (run `npm run theme` in frontend/web)', () => {
    const css = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8');
    expect(css).toBe(themeCss());
  });

  it('every theme defines the colours the apps use', () => {
    const required = ['bg', 'surface', 'surfaceRaised', 'border', 'textPrimary', 'textSecondary', 'textFaint', 'accent', 'danger'];
    for (const name of Object.keys(palettes)) {
      const p = { ...palettes.light, ...palettes[name] };
      for (const key of required) expect(p[key], `${name}.${key}`).toBeTruthy();
    }
  });
});
