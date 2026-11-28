import fs from 'node:fs';

const html = fs.readFileSync(new URL('../download.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script\\b[^>]*>([\\s\\S]*?)<\\/script>/gi)];

if (scripts.length !== 1) {
  throw new Error('download.html must contain exactly one inline script.');
}

const requiredIds = [
  'version',
  'primary-download',
  'downloads',
  'release-highlights',
  'refresh',
];
for (const id of requiredIds) {
  if (!html.includes('id="' + id + '"')) {
    throw new Error('download.html is missing the required element: #' + id);
  }
}

// Parse without executing the page script so syntax errors fail CI safely.
new Function(scripts[0][1]);
process.stdout.write('download.html inline script syntax is valid.\\n');
