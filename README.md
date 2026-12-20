# mydealz Manager — Browser Extension v2.0

> **Deals filtern, Händler und User blocken, Preis- und Temperaturgrenzen setzen — plus Adblock/Tracking-Block (UC3).**  
> Läuft auf [mydealz.de](https://www.mydealz.de), [preisjaeger.at](https://www.preisjaeger.at), [hotukdeals.com](https://www.hotukdeals.com), [dealabs.com](https://www.dealabs.com), [pepper.pl](https://www.pepper.pl), [nl.pepper.com](https://nl.pepper.com), [chollometro.com](https://www.chollometro.com) und [pepperdeals.se](https://www.pepperdeals.se) als Manifest V3 Browser Extension (Chrome, Edge, Brave) und optional als Tampermonkey-Userscript.

Der Manager ist das **Filter- und Management-Werkzeug** für Pepper-/Atolls-Deals. Die LLM-gerechte Aufbereitung von Deals, Suchen und Threads (Columnar-JSON, Token-Guide, Deal-Scan, 2×2-Cockpit) ist die Kernaufgabe des Schwesterprojekts [`MydealzExporter`](https://github.com/grapefruit89/MydealzExporter).

---

## Produkt-Scope & Abgrenzung

| Bereich | `mydealz-Managergpt` (dieses Repo) | [`MydealzExporter`](https://github.com/grapefruit89/MydealzExporter) |
|---|---|---|
| **Kernauftrag** | Filtern, Blocken, Preis-/Temperaturgrenzen, Einstellungen, Sortier-Gedächtnis, Permalink-Werkzeuge | LLM-gerechte Aufbereitung von Deals, Suchen und Threads |
| **Export** | Nur dünne optionale LLM-Kontext-Plugins: KI-Export (Detailseite → Prompt-Markdown) und Collector (Listing-Markdown) — kein Cockpit, keine Exportmatrix, keine Token-Guide-/Columnar-Parität | Columnar-JSON + Markdown, Deal-Scan, KI-Analyse/Q&A, 2×2-Export im `<dialog>`-Cockpit |
| **Gemeinsam** | Adblock/Tracking-Block (`adblock/`), Plattform-Plugin-Registry (`platforms/`), robuste GraphQL-Fetch-/Retry-Politik, Health-Check, Zero-Dependency-Tests | dito |
| **Trennung** | Keine Code-Abhängigkeit zwischen den Repos; Konzepttransfer statt Kopie, eigene Architektur (Concatenation-Build) | Eigenständiges Zero-Build-Projekt |

Neue Exportformate oder Cockpit-Features gehören in den `MydealzExporter`; der Manager pflegt seine exportierenden Plugins nur noch als KI-Kontext bei.

---

## Inhalt

- [Produkt-Scope & Abgrenzung](#produkt-scope--abgrenzung)
- [Features](#features)
- [Kompatibilität](#kompatibilität)
- [Installation](#installation)
- [Benutzung](#benutzung)
- [Filtersyntax](#filtersyntax)
- [Preis-Tier-System](#preis-tier-system)
- [Projektstruktur](#projektstruktur)
- [Architektur](#architektur)
- [Build-System](#build-system)
- [Entwicklung](#entwicklung)
- [Technische Entscheidungen](#technische-entscheidungen)

---

## Features

### Deal-Filter
- **Wörter ausblenden** mit mächtiger Ausdrucks-Syntax: AND, NOT, Wildcards, exakte Phrasen
- **Wortgrenzenerkennung** — "apple" trifft "Apple Watch" aber nicht "pineapple"
- **Whitelist** — Wörter die einen Deal niemals ausblenden (z.B. "lego", "kindle")
- **Kalte Deals** — alle Deals unter 0° automatisch ausblenden
- **Eigene Cold-Votes** — selbst cold-gevotete Deals verstecken
- **Mindestrabatt** — nur Deals ab X% Rabatt anzeigen
- **Maximaler Preis** — Deals über einem Preis-Limit ausblenden
- **Händler blocken** — nach Name oder ID, direkt aus dem Deal-Kontext
- **User blocken** — Deals bestimmter Poster nie sehen
- **Händlernamen im Titel prüfen** — blockt auch wenn der Name im Titel steht

### Preis-Tier-System
- **Tier A** (≤ X €) — immer sichtbar, volle Helligkeit
- **Tier B** (X–Y €) — gedimmt/transparent, bei Hover voll sichtbar
- **Tier C** (> Y €) — komplett ausgeblendet
- Stufengrenzen per Slider einstellbar (50 €-Schritte bis 2000 €)

### UI
- **✕-Button** auf jeder Deal-Karte — Deal sofort und dauerhaft ausblenden
- **⚙-Button** — Settings-Modal direkt aus dem Deal-Kontext öffnen
- **Dark Mode** vollständig unterstützt via CSS Custom Properties
- **Debug-Modus** — zeigt den Ausblendungsgrund direkt auf dem Deal-Badge

### Dünne optionale KI-Kontext-Plugins
- **KI-Export (Detailseiten):** Kommentare per GraphQL laden (inkl. `repliesPreview`), IndexedDB-Cache (1 h), Prompt-Stufen und SidePanel-Anzeige — als Markdown für ChatGPT/Claude/Gemini kopierbar oder herunterladbar
- **Deal Collector (Listing-Seiten):** sichtbare Deals + max. 2 AJAX-Folgeseiten als kompaktes Markdown exportieren
- Bewusst klein gehalten — **kein** Ersatz für das Cockpit des `MydealzExporter` (siehe Scope-Tabelle)

### Robustheit & Rate-Limit
- **Eine Fetch-Route:** Alle GraphQL-Aufrufe laufen über `src/core/graphql-client.js` (`_fetchWithRetry`)
- **Retry nur bei transienten Fehlern** (408/429/5xx, Netzwerk); 403/404 werfen sofort
- **`Retry-After` schlägt Eigen-Backoff**; **HTTP 200 + HTML** statt JSON wird als Drosselung erkannt und erneut versucht
- **Persistenter Modus** (Exporter/Collector): Hard-Cap 5 Versuche, 10 s × 1,25^k; sichtbarer Sekunden-Countdown in SidePanel/Overlay, Klick = Retry sofort (`GraphQLClient.skipWait()`)

### Weitere Manager-Funktionen
- **Sortier-Gedächtnis** (opt-in): letzte Sortierung pro Pfad; Suche bekommt `sortBy` beim Submit (`src/features/sort-memory.js`)
- **Permalink-Übersetzer:** alte `/comments/permalink/<id>`-Links per GraphQL auf aktuelle Deal-URL mit `#comment-`/`#reply-`-Anker auflösen (`src/features/permalink-tools.js`)
- **Plattform-Plugin-Registry:** Host-/Plattformprofil (Routen, Locale/Währung, Selektoren, URL-Muster) in `src/platforms/mydealz.js`; der Core bleibt domainfrei (`docs/porting-pepper.md`)
- **Message-Registry:** alle `chrome.runtime`-Nachrichtentypen in `src/core/message-types.js`, geprüft von `tests/message-audit.test.js`

### Adblock & Privacy-Block (UC3 — digitale Selbstverteidigung)
- `adblock/adblock.js` (`run_at: document_start`) blendet Werbe-/Tracking-Boxen auf allen unterstützten Seiten aus (DOM + CSS)
- `adblock/rules.json` blockt Ad-/Tracker-Domains zusätzlich per `declarativeNetRequest` (Extension; im Userscript greift nur der DOM-Teil)
- Gleiche Ablage wie im Schwesterprojekt `MydealzExporter`: `adblock/adblock.js`, `adblock/rules.json`, `adblock/README.md`

### Entwickler-Features
- **Error-Log** im Settings-Modal (hinter Debug-Flag): alle `Logger.error()`-Aufrufe der aktuellen Session als durchsuchbare `<textarea>`
- **Schema-Versionierung** — Settings werden sauber migriert wenn Keys sich ändern
- **safeInit()** Error Boundary — optionale Features können abstürzen ohne den Filter zu beeinträchtigen

---

## Kompatibilität

Die Erweiterung läuft auf den aktiven Pepper-/Atolls-Domains mit derselben Seiten-Engine und GraphQL-Schnittstelle (live verifiziert am 2026-09-11; Details und inaktive Seiten siehe `docs/werkzeuge.md`). Aktiv gepflegt wird **mydealz.de**; Plattformwissen liegt im Plugin `src/platforms/mydealz.js`, der Core bleibt domainfrei. Wie ein Fork eine weitere Pepper-/Atolls-Domain als Plugin ergänzt, steht im [`docs/porting-pepper.md`](docs/porting-pepper.md):

| Land | Domain |
|---|---|
| Deutschland | [mydealz.de](https://www.mydealz.de) |
| Österreich | [preisjaeger.at](https://www.preisjaeger.at) |
| UK | [hotukdeals.com](https://www.hotukdeals.com) |
| Frankreich | [dealabs.com](https://www.dealabs.com) |
| Polen | [pepper.pl](https://www.pepper.pl) |
| Niederlande | [nl.pepper.com](https://nl.pepper.com) |
| Spanien | [chollometro.com](https://www.chollometro.com) |
| Schweden | [pepperdeals.se](https://www.pepperdeals.se) |

---

## Installation

### Als Browser Extension (empfohlen)

Kein Node.js, kein Build-Schritt. Fertige ZIPs werden automatisch bei jedem Release gebaut.

1. Zur [Releases-Seite](https://github.com/grapefruit89/mydealz-Managergpt/releases/latest) gehen
2. Unter **Assets** → `mydealz-manager-ext.zip` herunterladen
3. ZIP entpacken (normales Entpacken reicht)
4. Chrome/Edge/Brave öffnen: `chrome://extensions`
5. **Entwicklermodus** aktivieren (Toggle oben rechts)
6. **"Entpackte Erweiterung laden"** → den entpackten Ordner auswählen
7. Auf einer der unterstützten Seiten (z. B. mydealz.de) gehen — fertig ✓

> **Für Entwickler:** Wer den Quellcode selbst bauen will: `node build.js` (kein npm install nötig).

### Als Tampermonkey-Userscript

1. [Tampermonkey](https://www.tampermonkey.net/) installieren
2. `dist/userscript.js` aus dem Release-ZIP in Tampermonkey importieren

Das Userscript verwendet GM_setValue/GM_getValue statt chrome.storage — der Build ersetzt den Storage-Layer automatisch per Shim. Der DOM-Adblock (`adblock/adblock.js`) ist im Userscript enthalten; die `declarativeNetRequest`-Netzwerkregeln (`adblock/rules.json`) funktionieren nur in der Browser-Extension.

---

## Benutzung

### Settings öffnen
- Klick auf den **⚙-Button** der auf jedem Deal erscheint (bei Hover sichtbar)
- Oder über das **Extension-Popup** in der Browser-Toolbar

### Deal manuell ausblenden
- **✕-Button** auf dem Deal anklicken — der Deal wird sofort ausgeblendet und die ID persistiert

### Debug-Modus
Settings → "Debug-Modus" aktivieren → auf jedem ausgeblendeten Deal erscheint ein grünes Badge mit dem Grund (z.B. "Wort: apple", "Preis: Tier C", "Cold-Vote")

---

## Filtersyntax

Jeder Eintrag im Feld "Wörter ausblenden" ist ein eigenständiger Ausdruck. Mehrere Einträge sind durch Komma getrennt.

| Syntax | Bedeutung | Beispiel |
|--------|-----------|---------|
| `wort` | Wortgrenze: trifft "Apple" aber nicht "pineapple" | `apple` |
| `wort1 wort2` | AND: beide Wörter müssen vorkommen | `apple watch` |
| `+wort` | explizites AND (identisch) | `+apple +iphone` |
| `-wort` | NOT: Deal wird NICHT ausgeblendet wenn Wort fehlt | `apple -zubehör` |
| `*wort*` | Wildcard: Substring-Match | `*pro`, `*case*` |
| `"exakte phrase"` | Muss exakt so vorkommen (Groß/Kleinschreibung egal) | `"passend für"` |

**Wortgrenzen-Details:** Unicode-aware, kennt deutsche Umlaute (ä/ö/ü/ß). "zubehör" trifft "Apple Zubehör" aber nicht "Fahrradzubehör".

**Prüffelder:** Titel + Beschreibung des Deals (kombinierter Suchtext).

**Whitelist** hat Vorrang — ein Whitelist-Wort hebt alle Ausblend-Regeln auf.

---

## Preis-Tier-System

```
0 €          Tier A Max        Tier B Max       ∞
|────────────────|──────────────────|─────────────|
     🟢 A              🟡 B               🔴 C
  immer sichtbar      gedimmt         ausgeblendet
```

- Tier A-Grenze: 50 €–950 € (Slider, 50 €-Schritte)
- Tier B-Grenze: Tier A + 50 € bis 2000 € (Slider, 50 €-Schritte)
- Deals ohne Preis (Gratis-Deals, kein Preisfeld) → immer sichtbar
- Das Tier-System ist ein Master-Toggle und kann deaktiviert werden

---

## Projektstruktur

```
mydealz-manager-ext/
│
├── manifest.json              # MV3 Extension-Manifest (inkl. DNR-Regelsatz + Adblock-Script)
├── background.js              # Service Worker: Message-Relay, Tab-Sync, Permalink-Weiterleitung
├── build.js                   # Concatenation-Bundler (kein npm nötig)
│
├── popup/
│   ├── popup.html             # Extension-Toolbar-Popup (Settings, KI-Key, Permalink-Übersetzer)
│   └── popup.js               # Popup-Logik (KEYS/DEFAULTS aus MdmSchema)
│
├── sidepanel/
│   ├── sidepanel.html         # KI-Export-Ergebnis als Sidebar
│   └── sidepanel.js           # Status/Countdown, Prompt-Stufen, Kopieren/Download
│
├── adblock/
│   ├── adblock.js             # UC3: DOM-Hide + CSS (auch im Userscript)
│   ├── rules.json             # UC3: DNR-Regeln (Tracker/Ads) nur Extension
│   └── README.md              # UC3: API, Grenzen, Regeln erweitern
│
├── tools/
│   └── health-check.mjs       # Offline-/Live-Drift-Gate (State/GraphQL/data-vue3)
│
├── dist/                      # Build-Output (nicht committet)
│   ├── content.js             # Gebündeltes Content Script
│   ├── userscript.js          # Tampermonkey-Build (mit GM-Shim, inkl. DOM-Adblock)
│   ├── settings-schema.js     # Settings-Schema für popup.html (Shared-Bundle)
│   └── content.css            # Minimales CSS (Styles leben in JS)
│
├── src/
│   ├── content.js             # Entry Point: Bootstrap, Observer, processDeals()
│   ├── _template.js           # Vorlage für neue Module (IIFE + module.exports Guard)
│   │
│   ├── core/                  # Infrastruktur — keine Feature-Logik
│   │   ├── logger.js          # Logger mit _history, getHistory(), clearHistory()
│   │   ├── message-types.js   # SSOT: chrome.runtime-Nachrichtentypen
│   │   ├── platform-registry.js # Plugin-Registry für Host-/Plattformprofile
│   │   ├── storage.js         # chrome.storage.local Wrapper (StorageApi)
│   │   ├── settings-schema.js # SSOT: Keys/Defaults/UI-Zugehörigkeit/Reset-Regeln
│   │   ├── settings-store.js  # Settings-Cache, Getter/Setter, Schema-Migration
│   │   ├── deal-parser.js     # DOM/State → DealData (synchron, netzfrei)
│   │   ├── deal-normalizer.js # SSOT: GQL-Thread-Normalisierung
│   │   ├── comment-normalizer.js # SSOT: CommentData-Contract
│   │   ├── export-payload.js  # SSOT: ExportPayload-Contract (mdm-export@1)
│   │   ├── prompt-levels.js   # SSOT: Prompt-Stufen des Exporters
│   │   ├── prompt-builder.js  # SSOT: Prompt-Text-Erzeugung (pure)
│   │   ├── graphql-client.js  # Verifizierte GQL-Shapes, Retry/Backoff, 200+HTML, Countdown/Skip
│   │   └── settings-modal.js  # Settings-Modal: CSS, HTML, Speichern, Error-Log
│   │
│   ├── platforms/
│   │   └── mydealz.js         # Aktiv gepflegtes Plattformprofil
│   │
│   └── features/              # Optionale Feature-Module (laufen durch safeInit)
│       ├── deal-filter-engine.js  # Pure Filterbewertung: evaluate(deal, settings)
│       ├── deal-filter-ui.js      # CSS-Vars, ✕/⚙-Buttons, ghost/hidden States
│       ├── exporter.js            # Dünner KI-Kontext-Export (Detailseiten)
│       ├── collector.js           # Dünner Listing-Markdown-Export
│       ├── sort-memory.js         # Sortierpräferenz merken (opt-in)
│       └── permalink-tools.js     # Alte Kommentar-URLs auflösen
│
├── docs/                      # BLUEPRINT, LEARNINGS, ROADMAP, porting-pepper, ADR, …
│
└── tests/                     # Zero-Dep-VM-Harness: node tests/run-tests.js
    ├── run-tests.js
    ├── harness.js
    ├── README.md
    └── *.test.js              # 12 Suiten inkl. rate-limit + message-audit
```

---

## Architektur

### Ladereihenfolge (build.js MODULE_ORDER)

```
core/logger.js            → immer zuerst (alle Module nutzen Logger)
core/message-types.js     → SSOT für chrome.runtime-Nachrichtentypen
core/platform-registry.js → Plugin-Registry für Host-/Plattformprofile
core/storage.js           → chrome.storage Wrapper
core/settings-schema.js   → SSOT für Keys/Defaults (VOR settings-store)
core/prompt-levels.js     → Prompt-Stufen (VOR exporter)
core/settings-store.js    → Settings laden, cachen, migrieren
core/deal-parser.js       → DOM lesen
core/deal-normalizer.js   → GQL-Thread-Normalisierung (VOR graphql-client)
core/comment-normalizer.js → CommentData-Contract (VOR prompt-builder)
core/export-payload.js    → ExportPayload-Contract
core/prompt-builder.js    → Prompt-Text-Erzeugung (pure)
core/graphql-client.js    → API-Zugriff + Retry/Backoff/Countdown
core/settings-modal.js    → UI-Schicht für Settings
platforms/mydealz.js      → Plattformprofil mydealz.de
features/deal-filter-engine.js → pure Filterlogik
features/deal-filter-ui.js     → Deal-Karten UI
features/exporter.js           → optionaler KI-Kontext-Export
features/collector.js          → optionaler Listing-Export
features/sort-memory.js        → Sortier-Gedächtnis
features/permalink-tools.js    → Permalink-Übersetzer
content.js                     → Entry Point (zuletzt)
```

### Module-Kommunikation

Alle Module sind IIFEs die globale Variablen exponieren (`Logger`, `SettingsStore`, `DealParser`, etc.). Kein Import/Export — das Content Script läuft als einzelnes konkateniertes Script im Seiten-Kontext.

```
content.js
  ↓ await SettingsStore.init()          # Settings laden + Migration
  ↓ safeInit(() => Exporter.init())     # Optionale Features
  ↓ safeInit(() => Collector.init())
  ↓ UiController.init({...})            # Core UI — kein safeInit
  ↓ processDeals()                      # Ersten Pass starten
  ↓ _startObserver()                    # MutationObserver aktivieren
```

### Error Boundary (safeInit)

```js
safeInit('Exporter', () => Exporter.init());
//  ↑ kapselt optionale Features in try/catch
//  ↑ Absturz wird geloggt (Logger.error → _history)
//  ↑ Core-Features (Filter, UI) laufen unberührt weiter
```

### Performance

- **requestIdleCallback Chunking:** processDeals() verarbeitet Deals in Idle-Slots, gibt nach 2ms Remaining zurück und setzt im nächsten Slot fort
- **_processGen Generationszähler:** Wenn Settings gespeichert werden, bekommt der neue processDeals()-Aufruf eine neue ID — veraltete Chunks brechen ab
- **Smart MutationObserver:** Feuert nur wenn `article[data-t="thread"]` tatsächlich hinzugefügt wurden (kein reprocess bei Hover-Effekten, Ads, Tooltips)
- **120ms Debounce** auf dem Observer gegen Scroll-Bursts

---

## Build-System

```bash
node build.js
```

Kein npm, keine node_modules, keine Abhängigkeiten. Produziert:

| Datei | Inhalt |
|-------|--------|
| `dist/content.js` | Alles konkateniert, in IIFE gewrappt (~142 KB) |
| `dist/userscript.js` | Wie content.js, aber mit GM_*-Shim statt chrome.storage; inkl. DOM-Adblock (`adblock/adblock.js`, ohne DNR) |
| `dist/settings-schema.js` | Settings-Schema für popup.html (Shared-Bundle) |
| `dist/content.css` | Placeholder (Styles leben in JS) |
| `tools/health-check.mjs` | Drift-Gate: statische Verträge, AJAX-`data-vue3`, optional read-only State/GraphQL im Debug-Browser |

`build.js` macht zwei Dinge:
1. Dateien in `MODULE_ORDER` lesen und konkatenieren
2. `if (typeof module !== 'undefined') module.exports = ...` Zeilen herausfiltern (damit Node.js-Tests möglich sind, ohne dass der Browser `module` kennen muss)

Warum kein ES-Module-Setup? → Siehe [`docs/adr-001-build-system.md`](docs/adr-001-build-system.md)

### Health-Check & Drift-Gate

```bash
node tools/health-check.mjs --offline   # Manifest, Adblock-/Privacy-Regeln, Registry, Quell-Syntax
node tools/health-check.mjs             # + öffentlicher AJAX-Drift + optionaler Debug-Browser
```

Der Live-Check nutzt öffentlich die AJAX-Folgeseite (`data-vue3`/`ThreadMainListItemNormalizer`) und optional einen bereits offenen mydealz-Tab im Chrome-Debug-Browser (CDP `http://127.0.0.1:9333`, per `MDE_CDP_URL` überschreibbar). Er öffnet/schließt keine Tabs, klickt nichts und exportiert nichts. Im Browser prüft er read-only:

- Detail-/Listing-Erkennung (`__INITIAL_STATE__.threadDetail`, `#main[data-t-d]`, `data-vue3`-IDs)
- den GraphQL-Vertrag direkt aus `src/core/graphql-client.js` (`THREAD_FIELDS`/`COMMENT_FIELDS`, `repliesPreview`)
- den Abgleich `__INITIAL_STATE__.threadDetail` gegen GraphQL (Titel, Preis, UVP, Temperatur, Händler, Kommentarzahl, Ersteller)

Ohne erreichbaren Debug-Browser werden nur die Browser-Prüfungen übersprungen. Optional ist eine Thread-ID als Argument möglich (`node tools/health-check.mjs 2867793`).

---

## Entwicklung

### Neues Core-Modul anlegen

1. Datei nach `src/core/mein-modul.js` kopieren (Vorlage: `src/_template.js`)
2. IIFE-Pattern beibehalten: `const MeinModul = (() => { ... return { ... }; })();`
3. `module.exports`-Guard ans Ende: `if (typeof module !== 'undefined') module.exports = { MeinModul };`
4. In `build.js` → `MODULE_ORDER` an der richtigen Stelle eintragen (vor den Modulen die es nutzen)
5. `node build.js` ausführen

### Neues Feature-Modul anlegen

Wie Core, aber nach `src/features/mein-feature.js`. Namenskonvention: Präfix statt Ordner bei Mehrdatei-Features (z. B. `deal-filter-engine.js` + `deal-filter-ui.js`). In `content.js` dann:
```js
if (typeof MeinFeature !== 'undefined') safeInit('MeinFeature', () => MeinFeature.init());
```

### Experimentelles Feature (Sandbox)

Konvention siehe [`docs/SANDBOX.md`](docs/SANDBOX.md): experimenteller Code liegt in `src/` mit Dateiname `x-experiment.js` o. ä. und wird **nicht** in `MODULE_ORDER` eingetragen — er landet nie im Build. Perfekt für riskante Ideen ohne Auswirkung auf den Filter.

### Tests laufen

```bash
node tests/run-tests.js        # alle Suiten
node tests/filter-engine.test.js  # einzelne Suite
```

### Settings erweitern

1. In `src/core/settings-store.js`:
   - Key zu `STORAGE_KEYS` hinzufügen
   - Default zu `DEFAULTS` hinzufügen
   - Getter + Setter hinzufügen
2. In `src/core/settings-modal.js` → `_buildHTML()`: UI-Element hinzufügen
3. In `src/core/settings-modal.js` → `_save()`: Wert auslesen und via Setter speichern
4. `MDM_SCHEMA_VERSION` in `settings-store.js` hochzählen + Migration in `_migrate()` eintragen

### Debug

In der Browser-Konsole auf mydealz.de:
```js
localStorage.setItem('mdm_debug_override', '1'); location.reload();
// → Debug-Modus aktiv ohne Settings-Modal
```

Oder in Settings → "Debug-Modus" aktivieren → ausgeblendete Deals zeigen den Grund.  
Fehler-Log erscheint unten im Settings-Modal (nur bei aktivem Debug und wenn Fehler aufgetreten sind).

---

## Technische Entscheidungen

| Entscheidung | Gewählt | Warum |
|---|---|---|
| Build-System | Eigenes `build.js` (Concatenation) | MV3 Content Scripts unterstützen kein `type=module`; externer Bundler überdimensioniert für die Modulzahl. Details: [ADR 001](docs/adr-001-build-system.md) |
| Fetch/Retry | Eine zentrale Route in `core/graphql-client.js` | Kein zweiter Retry-Mechanismus; persistenter Export-Modus mit Countdown/Skip und `Retry-After`-Vorrang |
| Plattformwissen | Plugin-Registry + `src/platforms/mydealz.js` | Core bleibt domainfrei; weitere Pepper-/Atolls-Domains als Plugin ergänzbar |
| CSS | CSS Custom Properties (`--mdm-*`) in `@layer mdm` | Cascade-Isolation gegen mydealz-eigene Styles; kein Shadow DOM nötig |
| Storage | `chrome.storage.local` | Überlebt Seiten-Reloads, synchronisiert zwischen Tabs via Background Worker |
| DOM-Selektion | `data-t`-Attribute bevorzugt | Stabile Analytics-Attribute, überleben CSS-Framework-Updates |
| Farben | Hex + CSS Custom Properties | FUTURE: Migration auf `oklch()` + `light-dark()` geplant, sobald ES-Module-Migration abgeschlossen |

---

## Autoren

- **Flo** (9jS2PL5T) — Original-Userscript-Autor
- **Moritz Baumeister** ([grapefruit89](https://github.com/grapefruit89)) — Komplettumbau als MV3 Extension

---

## Lizenz

Private Repository. Keine öffentliche Lizenz.
