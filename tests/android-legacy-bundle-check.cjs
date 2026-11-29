const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const dist = path.resolve('dist');
const htmlPath = path.join(dist, 'index.html');
assert.ok(fs.existsSync(htmlPath), 'Legacy Android build must produce dist/index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
assert.match(html, /nomodule/i, 'Legacy build must include a nomodule fallback entry');
assert.match(html, /module/i, 'Legacy build must retain the modern module entry');

const assets = path.join(dist, 'assets');
const cssFiles = fs.readdirSync(assets).filter((name) => name.endsWith('.css'));
assert.ok(cssFiles.length > 0, 'Legacy build must contain a CSS bundle');
const css = cssFiles.map((name) => fs.readFileSync(path.join(assets, name), 'utf8')).join('\n');
assert.doesNotMatch(css, /@layer\\s/i, 'Legacy CSS must not contain unsupported cascade-layer blocks');
assert.match(css, /\\.flex\\s*\\{/i, 'Legacy CSS must retain generated Tailwind utility rules');
assert.match(css, /\\.grid\\s*\\{/i, 'Legacy CSS must retain grid utility rules');

const jsFiles = fs.readdirSync(assets);
assert.ok(jsFiles.some((name) => /legacy.*\\.js$/i.test(name)), 'Legacy JavaScript bundle is missing');
assert.ok(jsFiles.some((name) => /polyfills-legacy.*\\.js$/i.test(name)), 'Legacy polyfills bundle is missing');
console.log('Legacy Android bundle compatibility checks passed.');
