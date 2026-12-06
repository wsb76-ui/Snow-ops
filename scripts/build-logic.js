const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src', 'Logic.gs'), 'utf8');
const dest = path.join(root, 'web', 'js', 'logic.js');
fs.mkdirSync(path.dirname(dest), { recursive: true });
const banner = '/* Generated from src/Logic.gs by scripts/build-logic.js. Do not edit. */\n';
fs.writeFileSync(dest, banner + source);
console.log('wrote ' + path.relative(root, dest));
