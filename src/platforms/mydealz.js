/**
 * platforms/mydealz.js
 * Plattform-Plugin für mydealz.de — das einzige vom Maintainer aktiv gepflegte Profil.
 *
 * Weitere Pepper-/Atolls-Domains werden als eigene Datei src/platforms/<domain>.js
 * nach demselben Muster ergänzt und in build.js (MODULE_ORDER) eingetragen.
 * Vorher live prüfen: siehe docs/porting-pepper.md.
 */
(() => {
  PlatformRegistry.register({
    host: 'mydealz.de',
    id: 'mydealz',
    label: 'mydealz',
    fileSlug: 'mydealz',
    locale: 'de-DE',
    currency: 'EUR',
    currencySymbol: '€',
    routes: {
      group: '\\/gruppe\\/([^/]+)',
      vouchers: '/gutscheine'
    },
    params: {
      search: 'q',
      merchant: 'merchant-id'
    },
    countHeaderSelectors: [
      '[data-t="thread-list-header"]',
      '.stream-item--header',
      '.threadListPage-threadListHeader',
      '.listing-heading',
      '.stream-header',
      '[class*="threadList"][class*="header"]',
      '[class*="listingHeader"]'
    ]
  });
})();
