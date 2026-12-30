// Shows what fills the first (initial) bundle of an Angular build.
// 1. node node_modules\@angular\cli\bin\ng.js build --stats-json
// 2. node bundle-size.js
// It only reads the stats file and sends nothing anywhere.
const fs = require('fs');
const path = require('path');

function findStats(dir, depth) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name === 'stats.json') return p;
    if (e.isDirectory() && depth > 0) {
      const hit = findStats(p, depth - 1);
      if (hit) return hit;
    }
  }
}

const file = process.argv[2] || (fs.existsSync('dist') && findStats('dist', 3));
if (!file) {
  console.log('No stats.json found in dist. Build with --stats-json first.');
  process.exit(1);
}
const { outputs } = JSON.parse(fs.readFileSync(file, 'utf8'));

// Start at main, polyfills and global styles, then follow normal imports.
const names = Object.keys(outputs).filter((n) => !n.endsWith('.map'));
const todo = names.filter((n) => /^(main|polyfills|styles|scripts)\b/.test(path.basename(n)));
const initial = new Set();
while (todo.length) {
  const n = todo.pop();
  if (initial.has(n) || !outputs[n]) continue;
  initial.add(n);
  for (const i of outputs[n].imports || []) {
    if (i.kind === 'import-statement') todo.push(i.path);
  }
}

function owner(input) {
  const at = input.lastIndexOf('node_modules/');
  if (at >= 0) {
    const parts = input.slice(at + 13).split('/');
    return parts[0].startsWith('@') ? parts[0] + '/' + parts[1] : parts[0];
  }
  const m = input.match(/src\/app\/([^/]+)\//);
  if (m) return 'your code: ' + m[1];
  return input.includes('src/') ? 'your code: other' : 'other';
}

let total = 0;
const sizes = {};
for (const n of initial) {
  total += outputs[n].bytes;
  const css = n.endsWith('.css') ? ' (css)' : '';
  for (const [input, v] of Object.entries(outputs[n].inputs)) {
    const k = owner(input) + css;
    sizes[k] = (sizes[k] || 0) + v.bytesInOutput;
  }
}
console.log('Initial bundle: ' + (total / 1e6).toFixed(2) + ' MB in ' + initial.size + ' files\n');
Object.entries(sizes)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 25)
  .forEach(([k, v]) => console.log((v / 1000).toFixed(0).padStart(6) + ' kB  ' + k));
