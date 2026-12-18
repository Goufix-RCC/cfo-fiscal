import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const absWorkingDir = fileURLToPath(new URL('..', import.meta.url));

await Promise.all([
  build({
    absWorkingDir,
    entryPoints: ['src/app.js'],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    loader: { '.html': 'text', '.svg': 'dataurl' },
    external: ['https://*'],
    outfile: 'public/assets/app.js',
  }),
  build({
    absWorkingDir,
    entryPoints: ['src/styles.css'],
    bundle: true,
    outfile: 'public/assets/styles.css',
  }),
]);
