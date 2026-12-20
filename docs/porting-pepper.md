---
status: active
type: guide
tags: [mydealz-manager, pepper, atolls, fork, porting]
summary: "Portierungsleitfaden für Forks: MyDealz Manager auf eine andere Pepper-/Atolls-Domain umbauen."
---

# Fork-Guide: andere Pepper-/Atolls-Domains

Dieses Repository wird vom Maintainer **für `mydealz.de` gepflegt**. Die folgenden
Pepper-/Atolls-Domains nutzen dieselbe Seiten-Engine und GraphQL-Schnittstelle und sind
im Projekt live verifiziert (Stand 2026-09-11, siehe `docs/werkzeuge.md`):

| Land | Domain | Hinweis |
|---|---|---|
| Deutschland | `mydealz.de` | Referenz, aktiv gepflegt |
| Österreich | `preisjaeger.at` | gleiche Engine + `/graphql` verifiziert |
| UK | `hotukdeals.com` | lokalisierte Pfade, GBP |
| Frankreich | `dealabs.com` | lokalisierte Pfade (`/bons-plans`), EUR |
| Polen | `pepper.pl` | lokalisierte Pfade (`/nowe`), PLN |
| Niederlande | `nl.pepper.com` | lokalisierte Pfade (`/nieuw`), EUR |
| Spanien | `chollometro.com` | lokalisierte Pfade, EUR |
| Schweden | `pepperdeals.se` | lokalisierte Pfade, SEK |

Weitere Domains (z. B. Mexiko/USA) sind **nicht** verifiziert. Tote, umgeleitete oder
andersartige Seiten stehen in `docs/werkzeuge.md` und sollten nicht blind übernommen werden.

## Was ein Fork übernehmen kann

- Pepper-/Atolls-Engine: `article[data-t="thread"]`, `.cept-vote-temp`-Struktur, `__INITIAL_STATE__`
- GraphQL unter `/graphql` mit `thread(threadId: { eq })`, Kommentar-/Reply-Filtern und Alias-Batches
- Detailseiten-State `__INITIAL_STATE__.threadDetail`
- Retry/Backoff-/CSRF-Logik in `src/core/graphql-client.js`
- Build- und Testgerüst (`node build.js`, `node tests/run-tests.js`)

Die UI darf auf Deutsch bleiben; eine Übersetzung/Mehrsprachigkeit ist für einen Fork nicht nötig.

## Was ein Fork anpassen muss

| Datei | Aktuelle mydealz-Annahme | Für Fork anpassen |
|---|---|---|
| `manifest.json` | Host-Permissions + Content-Script-Matches | Ziel-Domain(s) eintragen, andere entfernen |
| `build.js` | Userscript-Header `@match` nur mydealz/preisjaeger | Ziel-Domain in `USERSCRIPT_HEADER` ergänzen |
| `src/core/platform-registry.js` | Plugin-Registry, kennt keine Domain | normalerweise unverändert lassen |
| `src/platforms/mydealz.js` | Referenz-Plugin `mydealz.de` | als Vorlage nach `src/platforms/<domain>.js` kopieren (siehe unten) |
| `build.js` (`MODULE_ORDER`) | lädt `platforms/mydealz.js` | neues Plugin dort eintragen |
| `src/features/collector.js` | nutzt `PlatformRegistry` für Labels/Dateiname/Kontext/Preis/Count-Selektoren | noch offen: `_fetchExtraPageIds()`-AJAX-Parameter, `_isListingPage()`-/DOM-Fallback-Selektor `article[id^="thread_"]` bzw. `a[href*="/deals/"]` live prüfen |
| `src/core/deal-parser.js` | DOM-Fallbacks für mydealz-Klassen, Avatar-Regex `'s Profilbild'` | Selektoren/Avatar-Text der Ziel-Domain prüfen; State-Pfad bleibt primär |
| `src/core/deal-normalizer.js` | Preis-/€-Annahme im Kommentar/Filter | Währung/Locale der Ziel-Domain berücksichtigen; CDN-Muster `static.${location.hostname}` verifizieren |
| `src/features/exporter.js` | Overlay-/Dateinamen, `de-DE`-Datumsformat, Detailseiten-Selektoren | Labels/Dateinamen/Datum anpassen, State-Pfad testen |
| `src/content.js` | Toast-Texte, `merchant-id`-/Deal-Link-Muster | Texte/Host-Logik prüfen |
| `src/core/graphql-client.js` | Query wirkt generisch | Endpoint, Feldnamen, Batch-Größen (30) und Rate-Limits auf der Ziel-Domain live prüfen |
| `README.md`, `docs/werkzeuge.md` | unterstützte Domains/Status | Ziel-Domain und Live-Befund eintragen |

## Plugin-Architektur

Der Core bleibt domainfrei: `src/core/platform-registry.js` verwaltet nur die
registrierten Host-Profile (`register`, `get`, `current`, `listHosts`). Konkretes
Plattformwissen liegt ausschließlich in Plugins unter `src/platforms/`. Aktuell
ist nur `src/platforms/mydealz.js` eingetragen (einziger vom Maintainer gepflegter
Stand). Ein Fork legt nach dem Live-Check eine eigene Datei an, z. B.
`src/platforms/example.js`:

```js
(() => {
  PlatformRegistry.register({
    host: 'example-pepper-domain.tld',
    id: 'example',
    label: 'example',
    fileSlug: 'example',
    locale: 'fr-FR',          // Zahlen-/Datumsformat
    currency: 'EUR',          // Währung
    currencySymbol: '€',      // Anzeige
    routes: {
      group: '\\/gruppe\\/([^/]+)',  // lokalisierter Gruppenpfad, als Regex-Quelle
      vouchers: '/gutscheine'
    },
    params: {
      search: 'q',            // Suchparameter
      merchant: 'merchant-id' // Händlerparameter
    },
    countHeaderSelectors: [
      // Container, die "N Deals" auf Listing-Seiten anzeigen
    ]
  });
})();
```

Danach `'platforms/example.js'` in `MODULE_ORDER` (`build.js`) hinter den Core und
neben `platforms/mydealz.js` eintragen sowie `tests/platform-registry.test.js`
bzw. einen eigenen Plugin-Test um den Host ergänzen. Mehrere Domains pro Plugin
sind als mehrere `register(...)`-Aufrufe in derselben Datei möglich.

Unbekannte Hosts liefern bewusst nur einen Minimal-Fallback (Label/Slug aus dem Hostname,
leere Parameter/Selektoren) — kein fertiges Länderprofil.

## Schritt-für-Schritt-Checkliste

1. **Fork anlegen** und `manifest.json` auf die Ziel-Domain begrenzen; `build.js`-`@match` anpassen.
2. **Listing prüfen (eingeloggt):** Enthält die Seite `article[data-t="thread"]` bzw.
   `article[id^="thread_"]` oder `data-vue3`-Payloads mit
   `ThreadMainListItemNormalizer.props.thread.threadId`? Funktionieren Collector-Button,
   sichtbare Deal-Karten und `+2 Seiten` (`?page=N&ajax=true&layout=horizontal`)? Wenn nicht:
   Parameter/Selektoren im Profil bzw. Collector nachziehen.
3. **GraphQL prüfen:** Request an `/graphql` mit `thread(threadId: { eq: <id> })` und
   Kommentar-/Reply-Feldern — HTTP 200 mit echten Daten? Batch-Größe 30 und Pausen
   beibehalten und beobachten.
4. **Detailseite prüfen:** `__INITIAL_STATE__.threadDetail` vorhanden? Kommentar-Export
   und KI-Export funktionieren? DOM-Fallback (`deal-parser.js`) nur als Notnagel testen.
5. **Plattform-Plugin ergänzen:** `src/platforms/mydealz.js` als Vorlage nach
   `src/platforms/<domain>.js` kopieren, Werte eintragen, in `build.js` (`MODULE_ORDER`)
   eintragen und `tests/platform-registry.test.js` um die Ziel-Domain erweitern.
6. **Preise/Filter prüfen:** Stimmen Währungsanzeige, Preis-Tier-Grenzen und Filter auf der
   Ziel-Domain? Falls die Währung nicht EUR ist, Labels/Grenzen bewusst kennzeichnen.
7. **Tests/Build/Drift:** `node tests/run-tests.js`, `node build.js` und
   `node tools/health-check.mjs --offline` laufen lassen; live optional
   `node tools/health-check.mjs` mit offenem Tab im Debug-Browser.
8. **Smoke-Test pro Domain:** mindestens eine Listing-Seite, eine Suche/Händler-/Gruppen-Seite
   und eine Detailseite plus Collector-/Kommentar-Export und ein Filter-Durchlauf.

## Bekannte Plattformunterschiede

- **Lokalisierte Pfade:** `/deals,/hot,/new` (DE/UK/SE), `/bons-plans` (FR), `/nowe` (PL),
  `/nieuw` (NL), `/hottest` (UK); `/`-Mix auf ES/FR/PL/NL. Auf FR/PL/NL ist `/deals` die leere Seite.
- **Währungen:** EUR, GBP (UK), PLN (PL), SEK (SE) — nicht überall `€`.
- **Labels:** Avatar-/Datums-/Sortier-Texte sind lokalisiert; DOM-Fallbacks nicht blind übernehmen.
- **Live-Stand:** Die Verifikation in `docs/werkzeuge.md` ist vom 2026-09-11 und muss vor einem
  Fork gegen die aktuelle Seite wiederholt werden.
