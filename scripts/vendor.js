// Copies pinned browser assets out of node_modules so public/ can be served by any static host.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const out = new URL('../public/vendor/', import.meta.url);
const from = (p) => new URL(`../node_modules/${p}`, import.meta.url);
mkdirSync(new URL('fonts/', out), { recursive: true });

const files = {
  'js-yaml/dist/js-yaml.mjs': 'js-yaml.mjs',
  '@xterm/xterm/css/xterm.css': 'xterm.css',
  '@fontsource-variable/big-shoulders/files/big-shoulders-latin-wght-normal.woff2': 'fonts/big-shoulders.woff2',
  '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2': 'fonts/jetbrains-mono.woff2',
  '@fontsource/barlow/files/barlow-latin-400-normal.woff2': 'fonts/barlow-400.woff2',
  '@fontsource/barlow/files/barlow-latin-500-normal.woff2': 'fonts/barlow-500.woff2',
  '@fontsource/barlow/files/barlow-latin-600-normal.woff2': 'fonts/barlow-600.woff2',
};
for (const [src, dst] of Object.entries(files)) cpSync(from(src), new URL(dst, out));
// Source maps are not shipped, so drop the references to them.
for (const [src, dst] of [['@xterm/xterm/lib/xterm.mjs', 'xterm.mjs'], ['@xterm/addon-fit/lib/addon-fit.mjs', 'addon-fit.mjs']]) {
  writeFileSync(new URL(dst, out), readFileSync(from(src), 'utf8').replace(/\n?\/\/# sourceMappingURL=.*\s*$/, '\n'));
}
const notices = ['js-yaml', '@xterm/xterm', '@xterm/addon-fit', '@fontsource-variable/big-shoulders', '@fontsource-variable/jetbrains-mono', '@fontsource/barlow']
  .map((p) => `===== ${p} ${JSON.parse(readFileSync(from(`${p}/package.json`), 'utf8')).version} =====\n${readFileSync(from(`${p}/LICENSE`), 'utf8')}`);
writeFileSync(new URL('LICENSES.txt', out), notices.join('\n\n'));
console.log(`Vendored ${Object.keys(files).length + 2} files.`);
