// Kept for `import { colors } from '@instachat/shared'`; values now come
// from the design tokens (light palette). Prefer `palettes` from ./tokens.
import { palettes } from './tokens';

const p = palettes.light;

export default {
  primary: p.accent,
  background: p.surface,
  textPrimary: p.textPrimary,
  textSecondary: p.textSecondary,
  border: p.border,
  error: p.danger,
  white: '#FFFFFF',
  black: '#000000',
  inputBackground: p.surfaceInput,
};
