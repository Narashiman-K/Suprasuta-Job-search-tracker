// Copies the app into a clean folder with the same layout the helper expects: app/helper/src, app/web/public, app/theme.
import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), out = path.resolve(process.argv[2] || 'dist/app');
fs.rmSync(out, { recursive: true, force: true });
const cp = (a, b) => fs.cpSync(path.join(root, a), path.join(out, b), { recursive: true, filter: (s) => !/node_modules|\.enc$|oauth\.local\.json$/.test(s) });
cp('helper/src', 'helper/src'); cp('helper/package.json', 'helper/package.json'); cp('web/public', 'web/public'); cp('theme', 'theme'); cp('README.md', 'README.md');
console.log('Staged at', out);
