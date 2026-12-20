/**
 * tests/platform-registry.test.js
 * Plugin-Registry: Core bleibt domainfrei, mydealz-Plugin liefert das Profil,
 * unbekannte Hosts bekommen nur den Minimal-Fallback.
 * Run: node tests/platform-registry.test.js
 */

const { loadBundle, assert, src } = require('./harness.js');

global.location = { hostname: 'www.mydealz.de' };

// 1. Core allein: kennt keine Domain, erst register() aktiviert ein Profil.
const coreOnly = loadBundle([src('core', 'platform-registry.js')], {
  expose: ['PlatformRegistry'],
  setup() { global.location = { hostname: 'www.example.org' }; },
});
assert(coreOnly.PlatformRegistry.current().isFallback === true, 'Core allein: Host ist ohne Plugin unbekannt');
coreOnly.PlatformRegistry.register({
  host: 'example.org',
  id: 'example',
  label: 'example',
  fileSlug: 'example',
  routes: { group: '', vouchers: '' },
  params: { search: 'q', merchant: 'merchant-id' },
  countHeaderSelectors: []
});
assert(coreOnly.PlatformRegistry.current().id === 'example', 'Core allein: register() aktiviert Profil');

// 2. Core + mydealz-Plugin (Bundle-Reihenfolge wie in build.js).
const { PlatformRegistry } = loadBundle(
  [src('core', 'platform-registry.js'), src('platforms', 'mydealz.js')],
  {
    expose: ['PlatformRegistry'],
    setup() { global.location = { hostname: 'www.mydealz.de' }; },
  }
);

const p = PlatformRegistry.get('www.mydealz.de');
assert(!!p && p.label === 'mydealz', 'mydealz-Plugin: Profil über www.mydealz.de auflösbar');
assert(PlatformRegistry.get('MYDEALZ.DE').fileSlug === 'mydealz', 'Host-Normalisierung (Großschreibung/ohne www.)');
assert(p.locale === 'de-DE' && p.currency === 'EUR' && p.currencySymbol === '€', 'Locale/Währung im Profil');
assert(p.params.search === 'q' && p.params.merchant === 'merchant-id', 'Query-Parameter im Profil');
assert(Array.isArray(p.countHeaderSelectors) && p.countHeaderSelectors.length > 0, 'Count-Header-Selektoren im Profil');

const cur = PlatformRegistry.current();
assert(cur.id === 'mydealz' && cur.isFallback === false, 'current() liefert mydealz-Plugin');
assert(cur.host === 'mydealz.de', 'current() normalisiert Host');
assert(new RegExp(cur.routes.group).exec('/gruppe/gaming')[1] === 'gaming', 'Gruppen-Route im Profil');

global.location = { hostname: 'www.example.com' };
const fb = PlatformRegistry.current();
assert(fb.isFallback === true, 'unbekannter Host → Minimal-Fallback');
assert(fb.label === 'example.com' && fb.fileSlug === 'example-com', 'Fallback leitet Label/Slug vom Host ab');
assert(fb.currencySymbol === '' && fb.params.search === '', 'Fallback erfindet keine Währung/Parameter');
assert(fb.countHeaderSelectors.length === 0, 'Fallback erfindet keine mydealz-Selektoren');

global.location = {};
const noHost = PlatformRegistry.current();
assert(noHost.isFallback === true && noHost.label === 'site', 'fehlender Hostname → generischer Fallback');
assert(PlatformRegistry.listHosts().join(',') === 'mydealz.de', 'listHosts() kennt nur registrierte Plugins');

console.log('platform-registry.test.js PASSED');
