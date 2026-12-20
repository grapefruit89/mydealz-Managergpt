/**
 * tests/adblock.test.js
 * UC3 Adblock & Privacy-Block: Manifest-Verdrahtung, DNR-Regeln, Modul vorhanden.
 * Run: node tests/adblock.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
let passed = 0;
const assert = (cond, msg) => {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
  console.log('  ok: ' + msg);
  passed++;
};

console.log('adblock.test.js — UC3 Adblock & Privacy-Block');

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
assert(manifest.permissions.includes('declarativeNetRequest'), 'Manifest hat declarativeNetRequest-Permission');
const resources = manifest.declarative_net_request?.rule_resources || [];
assert(resources.some(r => r.path === 'adblock/rules.json' && r.enabled !== false), 'rules.json ist als DNR-Regelsatz aktiv');
assert(fs.existsSync(path.join(ROOT, 'adblock/rules.json')), 'adblock/rules.json existiert');

const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'adblock/rules.json'), 'utf8'));
assert(Array.isArray(rules) && rules.length >= 50, `DNR-Regeln geladen (${rules.length})`);
assert(new Set(rules.map(r => r.id)).size === rules.length, 'DNR-Regel-IDs sind eindeutig');
assert(rules.every(r => r.action?.type === 'block' && r.condition?.urlFilter), 'jede Regel hat action=block + urlFilter');
assert(!rules.some(r => /privacymanager\.io/i.test(r.condition?.urlFilter || '')), 'Consent-Manager (privacymanager.io) bleibt freigegeben');

const scripts = manifest.content_scripts || [];
const adEntry = scripts.find(e => (e.js || []).includes('adblock/adblock.js'));
assert(!!adEntry && adEntry.run_at === 'document_start', 'adblock/adblock.js läuft als document_start-Content-Script');
assert(adEntry.matches.includes('https://www.mydealz.de/*'), 'Adblock matcht mydealz.de');
assert(scripts.some(e => (e.js || []).includes('dist/content.js')), 'bestehendes dist/content.js bleibt geladen');

const adblockSrc = fs.readFileSync(path.join(ROOT, 'adblock/adblock.js'), 'utf8');
new vm.Script(adblockSrc, { filename: 'adblock/adblock.js' });
assert(/global\.MDEAdblock\s*=\s*api/.test(adblockSrc), 'adblock.js exponiert MDEAdblock-API');

console.log(`adblock.test.js PASSED (${passed} Checks)`);
