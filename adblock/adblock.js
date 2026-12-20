/* =====================================================================
   MyDealz Adblock — eigenständiges Modul (Zero-Build, kein Import nötig)
   ---------------------------------------------------------------------
   Zweck: Werbe- und Tracking-Boxen auf mydealz erkennen und entfernen.
   Wiederverwendbar in einer künftigen mydealz-Extension: Datei einfach als
   erstes Content-Script laden; Konfiguration optional über
   `window.MDE_ADBLOCK_CONFIG` VOR dem Laden oder `MDEAdblock.config({...})`.

   Erkennung (zwei Wege, kombinierbar):
     1. Bekannte Ad-Slots  → slotSelectors (Google Ad Manager, native, sidebar)
     2. Label "Anzeige"/"Gesponsert"/"Werbung"/"Sponsored" → ganze Karte
        (vom Label nach oben zum nächsten cardSelector, z. B. .listLayout-box)

   API (global `MDEAdblock`):
     MDEAdblock.init(opts?)    startet Scan + MutationObserver
     MDEAdblock.refresh()      scannt die Seite erneut
     MDEAdblock.config(opts)   Konfiguration ändern (z. B. mode)
     MDEAdblock.reset()        Markierungen/Hide rückgängig machen
     MDEAdblock.count()        Anzahl erkannter/verarbeiteter Ads
     MDEAdblock.collect(root)  nur erkennen, nichts verändern

   Modi:
     mode: 'hide'       → setzt display:none (Standard, für den Betrieb)
     mode: 'highlight'  → legt rotes 40%-Overlay über die ganze Karte (Diagnose)
   ===================================================================== */
(function (global) {
  'use strict';

  const DEFAULTS = {
    mode: 'hide',
    labelRe: /^(anzeige|anzeigen|gesponsert|werbung|sponsored)$/i,
    slotSelectors: [
      '[id^="native-ad-"]',
      '[id^="ad-"]',
      '[data-google-query-id]'
    ],
    // Reihenfolge = Priorität: äußere Karte zuerst, damit nicht nur das Bild verschwindet.
    cardSelectors: [
      '.listLayout-box',
      '.slot',
      '.thread--type-list',
      '.thread--shadow',
      'article',
      '[data-id]'
    ],
    minWidth: 100,
    minHeight: 60,
    maxLabelDepth: 8,
    // Promo-/Widget-Kaesten (keine klassischen Ad-Slots, aber Werbeplaetze)
    promoSelectors: [
      '#exploreMoreRelatedWidget',
      '#exploreMoreTopWidgetPortal',
      '[id$="WidgetPortal"]',
      '#thread-inject',
      '[data-t="bannerAd"]',
      '[data-listing-slot]',
      '[data-t="listingSlot"]',
      '[data-t="leafletsWidget"]',
      '.leafletsWidget'
    ],
    // Keine Ads, aber Blend-Overlays: mydealz' NSFW-Blur über Bildern entfernen.
    cleanupSelectors: ['[class*="imgFrame-overlay--nsfw"]'],
    // Redaktionelle/interne Widgets, die NICHT als Werbung gelten.
    excludeSelectors: ['[data-t="internalLinking"]', '.internalLinking'],
    observe: true,
    debounce: 300
  };

  let cfg = Object.assign({}, DEFAULTS, global.MDE_ADBLOCK_CONFIG || {});
  let observer = null;
  let timer = null;

  const norm = s => (s || '').replace(/\s+/g, ' ').trim();
  const done = el => el.getAttribute('data-mde-adblock') === 'done';

  function sizeOk(el) {
    const r = el.getBoundingClientRect();
    return r.width >= cfg.minWidth && r.height >= cfg.minHeight;
  }

  /* Vom Treffer (Label oder Ad-Slot) zur ganzen Karte hochziehen.
     Priorität = cardSelectors-Reihenfolge: die äußerste passende Karte gewinnt. */
  function cardFor(el) {
    const chain = [];
    let cur = el;
    for (let i = 0; i < cfg.maxLabelDepth && cur && cur !== document.body; i++) {
      chain.push(cur);
      cur = cur.parentElement;
    }
    for (const sel of cfg.cardSelectors) {
      for (const node of chain) {
        if (node.matches && node.matches(sel) && sizeOk(node)) return node;
      }
    }
    return null;
  }

  function collect(root) {
    const found = new Set();

    // 1) bekannte Ad-Slots → möglichst die ganze Karte (auch wenn (noch) 0×0)
    for (const sel of cfg.slotSelectors) {
      for (const el of root.querySelectorAll(sel)) {
        found.add(cardFor(el) || el);
      }
    }

    // 1b) Promo-/Widget-Kaesten markieren (Beste Auswahl, Newsletter, Merchants, …)
    for (const sel of cfg.promoSelectors) {
      for (const el of root.querySelectorAll(sel)) found.add(el);
    }

    // 2) "Anzeige"-Labels → ganze Karte (auch kleine/leere Slots)
    for (const el of root.querySelectorAll('span, div, a, p')) {
      if (el.childElementCount > 2) continue;
      const t = norm(el.textContent);
      if (t.length > 24 || !cfg.labelRe.test(t)) continue;
      let card = cardFor(el);
      if (!card) {
        // Kleine/leere Ad-Karten: Karten-Container ohne Größenprüfung nehmen.
        card = el.closest('.slot, .listLayout-box, .thread--type-list, .thread--shadow') || el.parentElement;
      }
      if (card) found.add(card);
    }

    // verschachtelte Treffer entfernen: nur die äußerste Karte behalten;
    // redaktionelle Widgets (internalLinking) ausnehmen.
    const ex = cfg.excludeSelectors || [];
    const list = [...found];
    return list
      .filter(el => !ex.some(sel => el.matches && el.matches(sel) || (el.querySelector && el.querySelector(sel))))
      .filter(el => !list.some(other => other !== el && other.contains(el)));
  }

  function apply(el) {
    if (!el) return false;
    const had = done(el);
    el.setAttribute('data-mde-adblock', 'done');
    if (cfg.mode === 'highlight') {
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      // Overlay bei jedem Scan wiederherstellen, falls die Seite es entfernt hat.
      if (!el.querySelector(':scope > .mde-adblock-overlay')) {
        const ov = document.createElement('div');
        ov.className = 'mde-adblock-overlay';
        ov.style.cssText =
          'position:absolute;inset:0;background:rgba(255,0,0,.4);' +
          'border:2px solid rgba(255,0,0,.9);pointer-events:none;' +
          'z-index:2147483000;box-sizing:border-box;';
        el.appendChild(ov);
        return true;
      }
    } else {
      el.style.setProperty('display', 'none', 'important');
    }
    return !had;
  }

  /* CSS, das schon vor dem ersten Paint greift (gegen FOUC). */
  function hideCss() {
    const ex = '[data-t="internalLinking"]';
    const sels = [
      ...cfg.slotSelectors,
      ...cfg.promoSelectors,
      ...cfg.cleanupSelectors,
      '.slot:has(.slot-label)'
    ];
    return sels.map(s => `${s}:not(:has(${ex}))`).join(',') + '{display:none!important}';
  }

  function injectStyle() {
    const existing = document.getElementById('mde-adblock-style');
    if (cfg.mode !== 'hide') { if (existing) existing.remove(); return; }
    if (existing) { existing.textContent = hideCss(); return; }
    const root = document.head || document.documentElement;
    if (!root) return;
    const st = document.createElement('style');
    st.id = 'mde-adblock-style';
    st.textContent = hideCss();
    root.appendChild(st);
  }

  function scan(root) {
    let n = 0;
    injectStyle();
    unexclude();
    for (const el of collect(root || document)) if (apply(el)) n++;
    // Zusätzliche Aufräum-Selektoren (keine Ads, z. B. NSFW-Blur-Overlays)
    const scope = root || document;
    for (const sel of cfg.cleanupSelectors) {
      for (const el of scope.querySelectorAll(sel)) {
        if (el.getAttribute('data-mde-clean') === 'done') continue;
        el.setAttribute('data-mde-clean', 'done');
        el.style.setProperty('display', 'none', 'important');
        n++;
      }
    }
    return n;
  }

  function reset() {
    document.querySelectorAll('[data-mde-adblock]').forEach(el => {
      el.removeAttribute('data-mde-adblock');
      el.style.removeProperty('display');
      const ov = el.querySelector(':scope > .mde-adblock-overlay');
      if (ov) ov.remove();
    });
    document.querySelectorAll('[data-mde-clean]').forEach(el => {
      el.removeAttribute('data-mde-clean');
      el.style.removeProperty('display');
    });
  }

  /* Markierung loesen, wenn ein Container inzwischen redaktionellen Inhalt hat. */
  function unexclude() {
    const ex = cfg.excludeSelectors || [];
    if (!ex.length) return;
    document.querySelectorAll('[data-mde-adblock]').forEach(el => {
      if (ex.some(sel => (el.matches && el.matches(sel)) || (el.querySelector && el.querySelector(sel)))) {
        el.removeAttribute('data-mde-adblock');
        el.style.removeProperty('display');
        const ov = el.querySelector(':scope > .mde-adblock-overlay');
        if (ov) ov.remove();
      }
    });
  }

  function start() {
    scan(document);
    if (cfg.observe && !observer) {
      observer = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(() => { try { scan(document); } catch (_) {} }, cfg.debounce);
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    return api;
  }

  const api = {
    init: start,
    refresh: () => scan(document),
    config: opts => { cfg = Object.assign(cfg, opts || {}); injectStyle(); return cfg; },
    reset,
    count: () => document.querySelectorAll('[data-mde-adblock="done"]').length,
    collect
  };

  // Sofort (bei document_start) die Hide-CSS setzen, damit nichts aufblitzt.
  injectStyle();
  start();

  global.MDEAdblock = api;
})(window);
