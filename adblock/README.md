# MyDealz Adblock (eigenständiges Modul, UC3 — digitale Selbstverteidigung)

Entfernt Werbe- und Tracking-Boxen auf mydealz. Bewusst **nicht** im
`content/`-Main-Code, damit es unverändert in eine künftige mydealz-Extension
übernommen werden kann.

## Einbinden

Als **erstes** Content-Script vor dem eigentlichen Bundle laden (eigener
Isolated-World-Global, kein Import nötig):

```json
"content_scripts": [{
  "matches": ["https://www.mydealz.de/*"],
  "js": ["adblock/adblock.js"],
  "run_at": "document_start"
}]
```

`run_at: document_start` ist wichtig: Das Modul setzt die Hide-CSS sofort, bevor
die Seite zum ersten Mal zeichnet — sonst blitzen die Ads kurz auf (FOUC).

Das Modul startet sich selbst und scannt auch nach SPA-Navigation erneut
(MutationObserver, debounced). Es läuft auf **allen** mydealz-Seiten
(auch Startseite), unabhängig vom Deal-/Listing-Bundle.

## Reuse in einer anderen Extension

1. Ordner `adblock/` unverändert kopieren.
2. In `manifest.json` als Content-Script eintragen.
3. Optional vor dem Laden konfigurieren:

```js
window.MDE_ADBLOCK_CONFIG = {
  mode: 'hide',              // 'hide' | 'highlight'
  slotSelectors: ['[id^="native-ad-"]', '[id^="ad-"]', '[data-google-query-id]'],
  cardSelectors: ['.listLayout-box', '.slot', 'article'],
  cleanupSelectors: ['[class*="imgFrame-overlay--nsfw"]'],
  labelRe: /^(anzeige|gesponsert|werbung|sponsored)$/i
};
```

Oder zur Laufzeit:

```js
MDEAdblock.config({ mode: 'highlight' });
MDEAdblock.reset();
MDEAdblock.refresh();
```

## API

| Methode | Wirkung |
|---|---|
| `MDEAdblock.init(opts?)` | Scan + Observer starten |
| `MDEAdblock.refresh()` | erneut scannen |
| `MDEAdblock.config(opts)` | Konfiguration ändern |
| `MDEAdblock.reset()` | Markierungen/Hide zurücknehmen |
| `MDEAdblock.count()` | Anzahl verarbeiteter Ads |
| `MDEAdblock.collect(root)` | nur erkennen, nichts ändern |

## Erkennung

- **Ad-Slots:** `[id^="native-ad-"]`, `[id^="ad-"]`, `[data-google-query-id]`
- **Promo-/Widget-Kästen:** `#exploreMoreRelatedWidget`,
  `#exploreMoreTopWidgetPortal`, `[id$="WidgetPortal"]`, `#thread-inject`,
  `[data-t="bannerAd"]`, `[data-listing-slot]`, `[data-t="leafletsWidget"]`,
  `.leafletsWidget` (z. B. „Beste Auswahl", Newsletter, Merchants, Prospekte,
  Deal-Banner) — konfigurierbar über `promoSelectors`.
- **Label-Karten:** Elemente, deren Text exakt „Anzeige/Gesponsert/Werbung/
  Sponsored" ist → vom Label nach oben zur nächsten Karte
  (Priorität: `.listLayout-box` → `.slot` → `.thread--type-list` →
  `.thread--shadow` → `article` → `[data-id]`).

Damit wird die **ganze Karte** getroffen, nicht nur das Bild.

## Aufräumen (NSFW-Blur)

`cleanupSelectors` blendet keine Ads, sondern störende Overlays aus. Default:
`[class*="imgFrame-overlay--nsfw"]` — entfernt mydealz' `backdrop-filter: blur(18px)`
über als NSFW markierten Deal-Bildern, sodass die Bilder sichtbar werden.

```js
MDEAdblock.config({ cleanupSelectors: [] });  // Blur-Entfernung abschalten
MDEAdblock.reset(); MDEAdblock.refresh();
```

## Ausschlüsse

`excludeSelectors` nimmt redaktionelle/interne Widgets von der Ad-Erkennung
aus. Default: `[data-t="internalLinking"]`, `.internalLinking` (z. B.
„Beste Auswahl"-Empfehlungen, die kein Ad sind).

## Modi

- `hide` (Standard): `display:none !important`
- `highlight` (Diagnose): rotes Overlay `rgba(255,0,0,.4)` über die ganze Karte

## Netzwerk-Blocking (Tracking/Ads)

DOM-Markieren allein stoppt kein Tracking. Zusätzlich blockt
`adblock/rules.json` per `declarativeNetRequest` die Ad-/Tracker-Domains
(Criteo, DoubleClick, Google Ads/Analytics, Taboola, Outbrain, Lotame,
OpenX, Smart, Amazon Ads, Facebook-Pixel u. a.).

```json
"permissions": ["declarativeNetRequest"],
"declarative_net_request": {
  "rule_resources": [{ "id": "ads_tracking", "enabled": true, "path": "adblock/rules.json" }]
}
```

Regeln erweitern: einfach weitere `{"urlFilter": "||domain.tld^", ...}`-Objekte
mit fortlaufender `id` in `rules.json` ergänzen (kein Code-Change nötig).

## Grenzen

- DOM-Markieren/Hide ist rein visuell; das eigentliche Tracking-Blocking
  übernimmt `rules.json` per declarativeNetRequest (siehe oben).
- Nur mydealz-Selektoren als Default; für andere Seiten `slotSelectors` /
  `cardSelectors` / `labelRe` überschreiben.
