import fs from 'node:fs';

const html = fs.readFileSync(new URL('../download.html', import.meta.url), 'utf8');
const openTag = '<script>';
const closeTag = '</script>';
const openIndex = html.indexOf(openTag);
const closeIndex = html.indexOf(closeTag, openIndex + openTag.length);

if (openIndex < 0 || closeIndex < 0 || html.indexOf(openTag, closeIndex + closeTag.length) >= 0) {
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
const pageScript = html.slice(openIndex + openTag.length, closeIndex);
new Function(pageScript);
process.stdout.write('download.html inline script syntax is valid.\\n');
