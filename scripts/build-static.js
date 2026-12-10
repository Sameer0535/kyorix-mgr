const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const STATIC_ENTRIES = [
    'index.html',
    'sw.js',
    'payment-qr.png',
    'css',
    'js',
    'images',
    'data',
    'draws-app',
    'ess-app',
    'downloads'
];

if (fs.existsSync(DIST)) {
    fs.rmSync(DIST, { recursive: true, force: true });
}
fs.mkdirSync(DIST, { recursive: true });

for (const entry of STATIC_ENTRIES) {
    const src = path.join(ROOT, entry);
    const dest = path.join(DIST, entry);
    if (!fs.existsSync(src)) continue;
    fs.cpSync(src, dest, { recursive: true });
}

console.log(`Built static assets into ${DIST}`);
