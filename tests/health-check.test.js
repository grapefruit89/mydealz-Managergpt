/**
 * tests/health-check.test.js
 * Health-Check-/Drift-Konzept: pure Helfer + Offline-Gate.
 * Run: node tests/health-check.test.js
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
let checks = 0;
const assert = (cond, msg) => {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
  console.log('  ok: ' + msg);
  checks++;
};

(async () => {
  console.log('health-check.test.js — Drift-/Vertrags-Helfer');
  const hc = await import('../tools/health-check.mjs');

  const html = [
    `<div data-vue3='{"name":"ThreadMainListItemNormalizer","props":{"thread":{"threadId":"123"}}}'></div>`,
    `<div data-vue3="{&quot;name&quot;:&quot;ThreadMainListItemNormalizer&quot;,&quot;props&quot;:{&quot;thread&quot;:{&quot;threadId&quot;:456}}}"></div>`,
    `<div data-vue3='{"props":{"thread":{"threadId":"123"}}}'></div>`,
    `<div data-vue3='{defekt'></div>`
  ].join('');
  const payloads = hc.parseVue3Payloads(html);
  const ids = hc.extractThreadIdsFromPayloads(payloads);
  assert(payloads.length === 3, 'data-vue3: Single-/Double-Quote + Entities + defektes Payload übersprungen');
  assert(ids.join(',') === '123,456', 'Thread-IDs dedupliziert und numerisch gefiltert');

  const gqlSource = fs.readFileSync(path.join(ROOT, 'src/core/graphql-client.js'), 'utf8');
  const contract = hc.extractGraphqlFieldContracts(gqlSource);
  assert(contract.threadFields.includes('selectedLocations { isNational }'), 'GraphQL-Vertrag: THREAD_FIELDS aus SSOT gelesen');
  assert(contract.commentFields.includes('preparedHtmlContent') && contract.commentFields.includes('replyCount'), 'GraphQL-Vertrag: COMMENT_FIELDS aus SSOT gelesen');

  const stateMeta = {
    title: '  Test   Deal ', price: 10, nextBestPrice: 20, temperature: 5.55,
    merchantName: 'Markt', commentCount: 3, username: 'poster'
  };
  const thread = {
    title: 'Test Deal', price: '10', nextBestPrice: 20, temperature: 5.55,
    merchant: { merchantName: 'Markt' }, commentCount: 3, user: { username: 'poster' }
  };
  assert(hc.compareStateAndGql(stateMeta, thread).length === 0, 'State-vs-GraphQL: normalisierte Werte MATCH');
  assert(hc.compareStateAndGql({ ...stateMeta, price: 11 }, thread).length === 1, 'State-vs-GraphQL: Abweichung wird erkannt');

  const run = spawnSync(process.execPath, [path.join(ROOT, 'tools/health-check.mjs'), '--offline'], { encoding: 'utf8' });
  assert(run.status === 0, `Offline-Gate exit 0${run.status === 0 ? '' : ` (stderr: ${run.stderr.slice(0, 120)})`}`);
  assert(/Health-Check & Drift-Gate/.test(run.stdout) && /0 Fehler/.test(run.stdout), 'Offline-Gate meldet 0 Fehler');

  console.log(`health-check.test.js PASSED (${checks} Checks)`);
})().catch(e => { console.error(e.message); process.exit(1); });
