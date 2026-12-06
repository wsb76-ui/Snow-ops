const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

test('the service worker shell files exist', () => {
  const sw = fs.readFileSync(path.join(root, 'web', 'sw.js'), 'utf8');
  const files = [...sw.matchAll(/'\.\/[^']+'/g)].map((match) => match[0].slice(1, -1));
  assert.ok(files.includes('./index.html'));
  files.forEach((file) => {
    if (file === './') return;
    const full = path.join(root, 'web', file.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(full), file);
  });
});

test('GitHub Pages paths stay under /Snow-ops/', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'web', 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.start_url, '/Snow-ops/');
  assert.equal(manifest.scope, '/Snow-ops/');
  assert.equal(manifest.id, '/Snow-ops/');
  manifest.icons.forEach((icon) => {
    assert.equal(icon.src.startsWith('/Snow-ops/'), true, icon.src);
    assert.equal(icon.src.includes('/snow-ops/'), false);
  });
  const html = fs.readFileSync(path.join(root, 'web', 'index.html'), 'utf8');
  assert.match(html, /\/Snow-ops\//);
  assert.equal(/href="\/(?!Snow-ops\/)[^"]+"/.test(html), false);
  assert.equal(/src="\/(?!Snow-ops\/)[^"]+"/.test(html), false);
  const app = fs.readFileSync(path.join(root, 'web', 'js', 'app.js'), 'utf8');
  assert.match(app, /serviceWorker\.register/);
  assert.equal(/register\(['"]\/sw\.js['"]\)/.test(app), false);
  const sw = fs.readFileSync(path.join(root, 'web', 'sw.js'), 'utf8');
  assert.match(sw, /new URL\('\.\/', self\.location\)/);
  const css = fs.readFileSync(path.join(root, 'web', 'css', 'app.css'), 'utf8');
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
});

test('no real script id or account address is committed', () => {
  const example = fs.readFileSync(path.join(root, '.clasp.json.example'), 'utf8');
  assert.match(example, /YOUR_SCRIPT_ID/);
  assert.equal(fs.existsSync(path.join(root, '.clasp.json')), false);
  const text = [
    fs.readFileSync(path.join(root, 'src', 'appsscript.json'), 'utf8'),
    fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  ].join('\n');
  assert.doesNotMatch(text, /scriptId"\s*:\s*"[A-Za-z0-9_-]{20,}"/);
});
