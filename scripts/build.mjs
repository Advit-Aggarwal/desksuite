// Builds the pages into app/: bundles each page's script and copies its HTML, CSS and fonts.
// Usage: node scripts/build.mjs [--watch]
import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, rmSync, watch as watchFiles, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, 'src');
const out = path.join(root, 'app');
const pages = ['launcher', 'inkwell', 'gridbook'];
const watch = process.argv.includes('--watch');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(path.join(src, 'shared'), path.join(out, 'shared'), {
  recursive: true,
  filter: (file) => !file.endsWith('.js'),
});
for (const page of pages) {
  cpSync(path.join(src, page), path.join(out, page), {
    recursive: true,
    filter: (file) => !file.endsWith('.js'),
  });
}

const options = {
  entryPoints: Object.fromEntries(pages.map((page) => [`${page}/${page}`, path.join(src, page, `${page}.js`)])),
  outdir: out,
  bundle: true,
  format: 'iife',
  target: 'chrome140',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  legalComments: 'linked',
  logLevel: 'warning',
};

if (watch) {
  const context = await esbuild.context(options);
  await context.watch();
  // esbuild rebuilds the scripts; copy page HTML, CSS and fonts as they change too.
  watchFiles(src, { recursive: true }, (_event, file) => {
    if (!file || file.endsWith('.js')) return;
    const from = path.join(src, file);
    if (!existsSync(from)) return;
    try {
      cpSync(from, path.join(out, file), { recursive: true });
    } catch (err) {
      console.warn(`Couldn't copy ${file}: ${err.message}`);
    }
  });
  console.log('Watching src/ for changes…');
} else {
  await esbuild.build(options);
  console.log(`Built ${pages.join(', ')} into app/`);
}
