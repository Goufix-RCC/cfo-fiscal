import { copyFile, mkdir } from 'node:fs/promises';

const assets = {
  'index.html': 'index.html',
  'app.js': 'app.js',
  'audit.js': 'audit.js',
  'firebase.js': 'firebase.js',
  'schedule.js': 'schedule.js',
  'schedule-ui.js': 'schedule-ui.js',
  'forum-identity.js': 'forum-identity.js',
  'issue-config.js': 'issue-config.js',
  'issue-report.js': 'issue-report.js',
  'issue-ui.js': 'issue-ui.js',
  'brand-fallback.svg': 'brand-fallback.svg',
  'fiscal.css': 'fiscal.css',
  '../frontend/styles.css': 'styles.css',
  '../../cfo-conselho/src/parsers/gratifications.js': 'parsers/gratifications.js',
  '../../cfo-conselho/src/utils/text.js': 'utils/text.js',
  '../../cfo-conselho/src/constants/ranks.js': 'constants/ranks.js',
};

await Promise.all(['parsers', 'utils', 'constants'].map((directory) =>
  mkdir(new URL(`./dist/${directory}/`, import.meta.url), { recursive: true })));
await Promise.all(Object.entries(assets).map(([source, target]) =>
  copyFile(new URL(source, import.meta.url), new URL(`./dist/${target}`, import.meta.url))));
console.log('cfo-fiscal pronto em dist/');
