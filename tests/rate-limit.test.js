/**
 * tests/rate-limit.test.js
 * Rate-Limit-Robustheit: Retry bei 429/Netz/200+HTML, Retry-After/Backoff,
 * persistenter Countdown + Skip-State.
 * Run: node tests/rate-limit.test.js
 */

const { loadBundle, assert } = require('./harness.js');

let calls = 0;
let queue = [];
function response(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 429 ? 'Too Many Requests' : 'Error',
    headers: { get: name => headers[name] ?? null },
    text: async () => body,
  };
}

const { GraphQLClient } = loadBundle(['src/core/logger.js', 'src/core/graphql-client.js'], {
  expose: ['GraphQLClient'],
  setup() {
    global.document = { querySelector: () => null, cookie: '' };
    global.fetch = async () => {
      const r = queue[calls++];
      if (!r) throw new Error('unerwarteter Fetch');
      if (r instanceof Error) throw r;
      return r;
    };
  },
});

(async () => {
  console.log('rate-limit.test.js — Retry, 200+HTML, persistent Countdown/Skip');
  GraphQLClient._test.setTiming({
    retryBaseDelayMs: 5,
    persistentDelayMs: 20,
    persistentFactor: 1.25,
    tickMs: 5,
  });

  // 1. Persistent: 429 + 200-HTML werden wiederholt, JSON kommt durch; Countdown gemeldet
  const waits = [];
  calls = 0;
  queue = [
    response(429, '', { 'Retry-After': '0' }),
    response(200, '<html>gedrosselt</html>', { 'content-type': 'text/html' }),
    response(200, JSON.stringify({ data: { ok: true } }), { 'content-type': 'application/json' }),
  ];
  const json = await GraphQLClient.query('query { ok }', {}, {
    persistent: true,
    onWait: info => waits.push(info),
  });
  assert(calls === 3, '429 + 200+HTML wurden wiederholt (3 Fetch-Versuche)');
  assert(json.data?.ok === true, 'JSON-Antwort nach Retries durchgereicht');
  assert(waits.length > 0 && waits.every(w => typeof w.remainingSec === 'number'), 'persistenter Countdown meldet Sekunden');

  // 2. Skip: Klick/Force-Retry beendet den 5-s-Countdown sofort
  GraphQLClient._test.setTiming({ persistentDelayMs: 5000, tickMs: 10 });
  calls = 0;
  queue = [
    response(429, ''),
    response(200, JSON.stringify({ data: { ok: true } }), { 'content-type': 'application/json' }),
  ];
  let waitingWas = false, skipAccepted = false, skipScheduled = false;
  const started = Date.now();
  const result = await GraphQLClient.query('query { ok }', {}, {
    persistent: true,
    onWait: info => {
      if (!skipScheduled && info.canSkip) {
        skipScheduled = true;
        setTimeout(() => {
          waitingWas = GraphQLClient.isWaiting();
          skipAccepted = GraphQLClient.skipWait();
        }, 15);
      }
    },
  });
  const elapsed = Date.now() - started;
  assert(result.data?.ok === true && calls === 2, 'Skip: Retry läuft nach Force-Trigger durch');
  assert(waitingWas && skipAccepted, 'skipWait(): aktiver Countdown wird erkannt und abgebrochen');
  assert(elapsed < 1000, `Skip beendet Countdown sofort (${elapsed} ms statt 5000 ms)`);
  assert(GraphQLClient.isWaiting() === false && GraphQLClient.skipWait() === false, 'Wait-State nach Retry sauber zurückgesetzt');

  // 3. 403/404 sind nicht transient → sofortiger Fehler, kein Retry
  calls = 0;
  queue = [response(403, '', { 'content-type': 'application/json' })];
  let err = null;
  try { await GraphQLClient.query('query { forbidden }'); } catch (e) { err = e; }
  assert(err && /HTTP 403/.test(err.message) && calls === 1, 'HTTP 403 wird sofort geworfen (kein Retry)');

  console.log('rate-limit.test.js PASSED');
})().catch(e => { console.error(e.message); process.exit(1); });
