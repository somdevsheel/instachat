// Mobile palette = the shared `nebula` theme (the app is dark-only).
// Colours are defined once in @instachat/shared/src/theme/tokens.js, which
// also feeds the web themes; change them there, not here.
import { palettes, gradients as sharedGradients } from '@instachat/shared/src/theme/tokens';

const p = palettes.nebula;

export default {
  bg: p.bg,
  surface: p.surface,
  surfaceRaised: p.surfaceRaised,
  border: p.border,
  borderSoft: p.borderSoft,

  textPrimary: p.textPrimary,
  textSecondary: p.textSecondary,
  textFaint: p.textFaint,

  accent: p.accent,
  accentLight: p.accentLight,
  accentSoft: p.accentSoft,
  accentPink: p.accentPink,

  danger: p.danger,
  success: p.success,
  warning: p.warning,

  white: '#FFFFFF',
  black: '#000000',

  // Legacy aliases still used by older screens.
  primary: p.accent,
  background: p.bg,
  error: p.danger,
  inputBackground: p.surfaceInput,
};

export const gradients = sharedGradients;
