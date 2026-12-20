#!/usr/bin/env node
/**
 * tools/health-check.mjs — Live-Drift- & Vertrags-Gate für mydealz Manager.
 *
 * Konzepttransfer (nativ für die Manager-Architektur):
 *   1. Statische Verträge: Manifest, Adblock-/Privacy-Regeln, Quell-Syntax,
 *      Plattform-Registry/Plugin (mydealz.de).
 *   2. Öffentlicher Listing-AJAX-Drift: data-vue3-Payloads mit
 *      ThreadMainListItemNormalizer (Collector-Fallback).
 *   3. Optional read-only Debug-Browser (Chrome CDP, Default 9333):
 *      Seiten-Detektoren (Detail-State / Listing-IDs), GraphQL-Schema-Vertrag
 *      aus src/core/graphql-client.js sowie State-vs-GraphQL-Abgleich.
 *
 * Es werden keine Tabs geöffnet/geschlossen, keine Buttons geklickt und keine
 * Exporte ausgelöst. Bei fehlendem Debug-Browser wird nur der Browser-Teil
 * übersprungen (öffentlicher AJAX-Check läuft weiter).
 *
 * Nutzung:
 *   node tools/health-check.mjs --offline
 *   node tools/health-check.mjs [threadId]     (Default 2867793)
 *   MDE_CDP_URL=http://127.0.0.1:9333 node tools/health-check.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const DEFAULT_THREAD_ID = 2867793;
const DEFAULT_CDP_URL = 'http://127.0.0.1:9333';

// ── Exportierte Pure-Helfer (auch von tests/health-check.test.js genutzt) ────

/** Parst data-vue3-Attribute aus HTML (Single-/Double-Quote + HTML-Entities). */
export function parseVue3Payloads(html) {
  const out = [];
  const re = /\bdata-vue3=(['"])([\s\S]*?)\1/g;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const raw = m[2]
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;/g, "'")
      .replace(/&amp;/g, '&');
    try { out.push(JSON.parse(raw)); } catch { /* defektes Payload überspringen */ }
  }
  return out;
}

/** Extrahiert deduplizierte numerische Thread-IDs aus data-vue3-Payloads. */
export function extractThreadIdsFromPayloads(payloads) {
  const ids = [];
  const seen = new Set();
  for (const data of payloads || []) {
    const id = data?.props?.thread?.threadId;
    if (id == null) continue;
    const s = String(id);
    if (!/^\d+$/.test(s) || seen.has(s)) continue;
    seen.add(s);
    ids.push(s);
  }
  return ids;
}

/** Liest die GraphQL-Feldverträge direkt aus dem Manager-Client (SSOT). */
export function extractGraphqlFieldContracts(source) {
  const grab = name => {
    const pattern = 'const\\s+' + name + '\\s*=\\s*`([\\s\\S]*?)`\\.trim\\(\\)';
    const re = new RegExp(pattern);
    const m = String(source || '').match(re);
    return m ? m[1].trim() : null;
  };
  const threadFields = grab('THREAD_FIELDS');
  const commentFields = grab('COMMENT_FIELDS');
  if (!threadFields || !commentFields) {
    throw new Error('THREAD_FIELDS/COMMENT_FIELDS konnten nicht aus graphql-client.js gelesen werden');
  }
  return { threadFields, commentFields };
}

/** Vergleicht Deal-Metadaten aus __INITIAL_STATE__.threadDetail mit GraphQL. */
export function compareStateAndGql(stateMeta, thread) {
  const mismatches = [];
  const normText = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  const normNum = (v, digits = 2) => {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? Number(n.toFixed(digits)) : null;
  };
  const cmp = (label, a, b) => {
    if (a !== b) mismatches.push(`${label}: State=${JSON.stringify(a)} GQL=${JSON.stringify(b)}`);
  };

  cmp('Titel', normText(stateMeta?.title), normText(thread?.title));
  cmp('Preis', normNum(stateMeta?.price), normNum(thread?.price));
  cmp('UVP', normNum(stateMeta?.nextBestPrice), normNum(thread?.nextBestPrice));
  cmp('Temperatur', normNum(stateMeta?.temperature), normNum(thread?.temperature));
  cmp('Händler', normText(stateMeta?.merchantName), normText(thread?.merchant?.merchantName));
  cmp('Kommentarzahl', normNum(stateMeta?.commentCount, 0), normNum(thread?.commentCount, 0));
  if (stateMeta?.username != null || thread?.user?.username != null) {
    cmp('Ersteller', normText(stateMeta?.username), normText(thread?.user?.username));
  }
  return mismatches;
}

// ── Prüf-Rahmen ──────────────────────────────────────────────────────────────

function createReport() {
  const rows = [];
  const add = (ok, title, detail = '') => {
    rows.push({ ok, title, detail });
    const mark = ok === true ? '✓' : ok === false ? '✗' : 'ℹ';
    console.log(`  ${mark} ${title}${detail ? ` — ${detail}` : ''}`);
  };
  return {
    pass: (title, detail) => add(true, title, detail),
    fail: (title, detail) => add(false, title, detail),
    info: (title, detail) => add(null, title, detail),
    summary() {
      const failed = rows.filter(r => r.ok === false).length;
      const passed = rows.filter(r => r.ok === true).length;
      console.log(`\nErgebnis: ${passed} bestanden, ${failed} Fehler.`);
      return failed === 0;
    },
  };
}

function listSourceJs(dir = ROOT) {
  const out = [];
  const skip = new Set(['.git', 'node_modules', 'dist', '_old', '_metadata', '.agents']);
  const walk = abs => {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!skip.has(entry.name)) walk(path.join(abs, entry.name));
      } else if (entry.isFile() && entry.name.endsWith('.js')) {
        out.push(path.relative(ROOT, path.join(abs, entry.name)));
      }
    }
  };
  walk(dir);
  return out.sort();
}

function loadPlatformHosts() {
  const registrySrc = fs.readFileSync(path.join(ROOT, 'src/core/platform-registry.js'), 'utf8');
  const pluginSrc = fs.readFileSync(path.join(ROOT, 'src/platforms/mydealz.js'), 'utf8');
  const sandbox = { module: { exports: {} }, exports: {} };
  return vm.runInNewContext(`${registrySrc}\n${pluginSrc}\nPlatformRegistry.listHosts();`, sandbox);
}

// ── Statische Verträge ───────────────────────────────────────────────────────

function runStaticChecks(report) {
  console.log('\n1. Statische Verträge');
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    if (!manifest.content_scripts?.length) throw new Error('content_scripts fehlt');
    const entries = manifest.content_scripts.flatMap(e => e.js || []);
    if (!entries.includes('adblock/adblock.js')) throw new Error('adblock/adblock.js nicht im Manifest');
    if (!entries.some(f => f.startsWith('dist/'))) throw new Error('dist-Content-Script nicht im Manifest');
    report.pass('Manifest V3 valide', `v${manifest.version}, ${entries.length} Script-Einträge`);

    const dnr = manifest.declarative_net_request?.rule_resources || [];
    if (!dnr.some(r => r.path === 'adblock/rules.json')) throw new Error('adblock/rules.json nicht als DNR-Regelsatz referenziert');
    const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'adblock/rules.json'), 'utf8'));
    if (!Array.isArray(rules) || rules.length === 0 || new Set(rules.map(r => r.id)).size !== rules.length) {
      throw new Error('Adblock-Regeln leer oder IDs nicht eindeutig');
    }
    if (rules.some(r => /privacymanager\.io/i.test(r.condition?.urlFilter || ''))) {
      throw new Error('Consent-Manager (privacymanager.io) darf nicht blockiert werden');
    }
    report.pass('Adblock-/Privacy-Regeln valide', `${rules.length} DNR-Regeln, Consent-Manager frei`);

    const hosts = loadPlatformHosts();
    if (!hosts.includes('mydealz.de')) throw new Error('mydealz.de nicht in PlatformRegistry registriert');
    report.pass('Plattform-Registry geladen', hosts.join(', '));

    const jsFiles = listSourceJs();
    for (const rel of jsFiles) {
      execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], { stdio: 'pipe' });
    }
    report.pass('Quell-Syntax fehlerfrei', `${jsFiles.length} JS-Dateien (node --check)`);

    const distContent = path.join(ROOT, 'dist/content.js');
    if (fs.existsSync(distContent)) {
      execFileSync(process.execPath, ['--check', distContent], { stdio: 'pipe' });
      report.pass('Build-Output syntaktisch valide', 'dist/content.js');
    } else {
      report.info('Build-Output noch nicht vorhanden', 'node build.js ausführen');
    }
  } catch (err) {
    report.fail('Statische Verträge', err.message);
  }
}

// ── Öffentlicher AJAX-/Listing-Drift ─────────────────────────────────────────

async function runAjaxCheck(report) {
  console.log('\n2. Öffentlicher Listing-AJAX-Drift (data-vue3)');
  try {
    const url = 'https://www.mydealz.de/deals?page=2&ajax=true&layout=horizontal';
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36',
        'x-requested-with': 'XMLHttpRequest'
      }
    });
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const content = json?.data?.content || '';
    const payloads = parseVue3Payloads(content);
    const ids = extractThreadIdsFromPayloads(payloads);
    const normalizers = payloads.filter(p => p?.name === 'ThreadMainListItemNormalizer').length;
    if (!ids.length) throw new Error('Keine Thread-IDs in data-vue3-Payloads');
    report.pass('AJAX-Folgeseite liefert Thread-IDs', `${ids.length} IDs, ${normalizers} Normalizer, ${payloads.length} Payloads`);
  } catch (err) {
    report.fail('AJAX-/data-vue3-Drift', err.message);
  }
}

// ── Debug-Browser (CDP, read-only) ───────────────────────────────────────────

function normalizeHost(hostname) {
  return String(hostname || '').trim().toLowerCase().replace(/^www\./, '');
}

async function findSupportedPage(cdpUrl, hosts) {
  const res = await fetch(`${cdpUrl}/json/list`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) return null;
  const pages = (await res.json()).filter(t => t.type === 'page' && t.webSocketDebuggerUrl);
  const normalizedHosts = new Set(hosts.map(normalizeHost));
  for (const page of pages) {
    try {
      if (normalizedHosts.has(normalizeHost(new URL(page.url).hostname))) return page;
    } catch { /* ungültige URL überspringen */ }
  }
  return null;
}

function cdpEvaluate(wsUrl, expression, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch { /* ignore */ }
      reject(new Error('CDP-Timeout'));
    }, timeoutMs);
    ws.onopen = () => ws.send(JSON.stringify({
      id: 1,
      method: 'Runtime.evaluate',
      params: { expression, returnByValue: true, awaitPromise: true }
    }));
    ws.onmessage = event => {
      const data = JSON.parse(event.data);
      if (data.id !== 1) return;
      clearTimeout(timer);
      ws.close();
      if (data.error) return reject(new Error(data.error.message));
      if (data.result?.exceptionDetails) return reject(new Error(data.result.exceptionDetails.text || 'Runtime-Fehler'));
      resolve(data.result?.result?.value);
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('CDP-WebSocket-Fehler'));
    };
  });
}

async function runBrowserChecks(report, { cdpUrl, testThreadId }) {
  console.log('\n3. Debug-Browser (read-only, State/GraphQL/DOM)');
  let page = null;
  try {
    const hosts = loadPlatformHosts();
    page = await findSupportedPage(cdpUrl, hosts);
  } catch {
    page = null;
  }
  if (!page) {
    report.info('Kein passender Debug-Browser-Tab gefunden', `${cdpUrl} (Live-Browser-Teil übersprungen)`);
    return;
  }
  report.pass('Debug-Browser-Tab erkannt', page.title?.slice(0, 55) || page.url);

  let facts = null;
  try {
    facts = await cdpEvaluate(page.webSocketDebuggerUrl, `(() => {
      const st = window.__INITIAL_STATE__ || {};
      const td = st.threadDetail || null;
      let tD = null;
      try {
        const main = document.getElementById('main');
        tD = main?.dataset?.tD ? JSON.parse(main.dataset.tD.replace(/&quot;/g, '"')) : null;
      } catch { /* ignore */ }
      const ids = [];
      const seen = new Set();
      const add = id => {
        const s = String(id || '');
        if (!/^\\d+$/.test(s) || seen.has(s)) return;
        seen.add(s);
        ids.push(s);
      };
      for (const el of document.querySelectorAll('article[id^="thread_"]')) add(el.id.replace('thread_', ''));
      for (const el of document.querySelectorAll('[data-vue3]')) {
        try { add(JSON.parse(el.getAttribute('data-vue3'))?.props?.thread?.threadId); } catch { /* ignore */ }
      }
      return {
        url: location.href,
        stateThreadId: td?.threadId != null ? String(td.threadId) : null,
        stateMeta: td ? {
          title: td.title ?? null,
          price: td.price ?? null,
          nextBestPrice: td.nextBestPrice ?? null,
          temperature: td.temperature ?? null,
          merchantName: td.merchant?.merchantName ?? null,
          commentCount: td.commentCount ?? null,
          username: td.user?.username ?? null
        } : null,
        mainThreadId: tD?.threadId != null ? String(tD.threadId) : null,
        articles: document.querySelectorAll('article[id^="thread_"]').length,
        articlesDataT: document.querySelectorAll('article[data-t="thread"]').length,
        vue3Count: document.querySelectorAll('[data-vue3]').length,
        listingIds: ids
      };
    })()`);
  } catch (err) {
    report.fail('Browser-Seitenprobe', err.message);
    return;
  }

  const isDetail = !!facts.stateThreadId;
  const isListing = facts.listingIds.length > 0;
  if (isDetail) {
    report.pass('Detailseite über __INITIAL_STATE__.threadDetail erkannt', `Thread #${facts.stateThreadId}`);
    if (facts.mainThreadId === facts.stateThreadId) {
      report.pass('#main[data-t-d] stimmt mit State überein', facts.stateThreadId);
    } else {
      report.fail('#main[data-t-d]-Abgleich', `State=${facts.stateThreadId} DOM=${facts.mainThreadId}`);
    }
  } else if (isListing) {
    report.pass('Listing-IDs extrahierbar', `${facts.articles} Artikel, ${facts.vue3Count} data-vue3, ${facts.listingIds.length} IDs`);
  } else {
    report.info('Aktuelle Seite ist weder Detail noch Listing', facts.url);
  }

  // GraphQL-Vertrag direkt aus dem Manager-Client ableiten
  let contract;
  try {
    contract = extractGraphqlFieldContracts(fs.readFileSync(path.join(ROOT, 'src/core/graphql-client.js'), 'utf8'));
  } catch (err) {
    report.fail('GraphQL-Feldverträge', err.message);
    return;
  }

  const targetId = Number(facts.stateThreadId || testThreadId);
  const query = `query {
    t: thread(threadId: { eq: ${targetId} }) { ${contract.threadFields} }
    c: comments(filter: { threadId: { eq: ${targetId} } }, limit: 2, page: 1) {
      items { ${contract.commentFields} repliesPreview { ${contract.commentFields} } }
      pagination { last count current }
    }
  }`;
  let gql;
  try {
    gql = await cdpEvaluate(page.webSocketDebuggerUrl, `(async () => {
      const m = document.cookie.match(/xsrf_t=([^;]+)/);
      let tok = m ? decodeURIComponent(m[1]) : '';
      if (tok.startsWith('"') && tok.endsWith('"')) tok = tok.slice(1, -1);
      const res = await fetch('/graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': tok, 'x-requested-with': 'XMLHttpRequest' },
        body: JSON.stringify({ query: ${JSON.stringify(query)} })
      });
      const text = await res.text();
      let json = null, parseError = false;
      try { json = JSON.parse(text); } catch { parseError = true; }
      const items = json?.data?.c?.items;
      return {
        status: res.status,
        contentType: res.headers.get('content-type'),
        parseError,
        errors: (json?.errors || []).map(e => e.message || String(e)),
        thread: json?.data?.t || null,
        comments: items ? {
          count: items.length,
          pagination: json?.data?.c?.pagination || null,
          allHaveRepliesPreview: items.every(i => Array.isArray(i.repliesPreview))
        } : null
      };
    })()`);
  } catch (err) {
    report.fail('Live-GraphQL-Probe', err.message);
    return;
  }

  if (gql.status !== 200 || gql.parseError) {
    report.fail('Live-GraphQL-Antwort', `HTTP ${gql.status}, JSON=${!gql.parseError}`);
  } else if (gql.errors?.length) {
    report.fail('GraphQL-Schema-Drift', gql.errors.join(' | '));
  } else if (!gql.thread) {
    report.fail('Thread-Query', `Kein Thread #${targetId} erhalten`);
  } else {
    report.pass('Thread-/Kommentar-Vertrag aus graphql-client.js live gültig', `Thread #${targetId}`);
    if (gql.comments) {
      if (gql.comments.allHaveRepliesPreview && gql.comments.pagination) {
        report.pass('Kommentar-Pagination + repliesPreview vorhanden', `${gql.comments.count} Stichproben`);
      } else {
        report.fail('Kommentar-Shape', 'repliesPreview oder pagination fehlt');
      }
    } else {
      report.fail('Kommentar-Shape', 'comments.items fehlt');
    }

    if (isDetail && facts.stateMeta) {
      const mismatches = compareStateAndGql(facts.stateMeta, gql.thread);
      if (mismatches.length) {
        report.fail('State-vs-GraphQL-Abgleich', mismatches.join('; '));
      } else {
        report.pass('State-vs-GraphQL-Abgleich', 'Titel/Preis/UVP/Temperatur/Händler/Kommentare/Ersteller MATCH');
      }
    }
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Nutzung: node tools/health-check.mjs [--offline] [threadId]');
    return;
  }
  const offline = args.includes('--offline');
  const customThread = args.find(a => /^\d+$/.test(a));
  const testThreadId = customThread ? Number(customThread) : DEFAULT_THREAD_ID;
  const cdpUrl = process.env.MDE_CDP_URL || DEFAULT_CDP_URL;

  console.log('mydealz Manager — Health-Check & Drift-Gate');
  const report = createReport();

  runStaticChecks(report);
  if (!offline) {
    await runAjaxCheck(report);
    await runBrowserChecks(report, { cdpUrl, testThreadId });
  } else {
    console.log('\n2./3. Live-Prüfungen übersprungen (--offline)');
  }

  process.exitCode = report.summary() ? 0 : 1;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch(err => {
    console.error(`Health-Check abgebrochen: ${err.message}`);
    process.exit(1);
  });
}
