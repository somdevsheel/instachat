// Writes src/styles/tokens.css from the shared design tokens.
// Run after changing frontend/shared/src/theme/tokens.js: npm run theme
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { themeCss } from '../../shared/src/theme/tokens.js';

const out = fileURLToPath(new URL('../src/styles/tokens.css', import.meta.url));
writeFileSync(out, themeCss());
console.log(`wrote ${out}`);
