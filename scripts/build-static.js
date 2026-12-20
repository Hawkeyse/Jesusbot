const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'public');
const pages = [
  'dashboard.html',
  'moderation.html',
  'radio.html',
  'salvation.html',
  'terms.html',
  'transcribe.html',
  'verification.html',
];

fs.mkdirSync(output, { recursive: true });

for (const page of pages) {
  const source = path.join(root, page);
  if (!fs.existsSync(source)) {
    throw new Error(`Required website page is missing: ${page}`);
  }
  fs.copyFileSync(source, path.join(output, page));
}

fs.cpSync(path.join(root, 'assets'), path.join(output, 'assets'), {
  recursive: true,
});
