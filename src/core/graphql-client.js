/**
 * graphql-client.js
 * GraphQL access layer for mydealz / preisjaeger.at — VERIFIED SHAPES ONLY.
 *
 * Quelle: /home/moritz/repos/MydealzExporter/data_insights.md + content/listing.js
 * (live verifiziert am 2026-09-09 gegen mydealz.de, eingeloggte Session nötig —
 * anonyme Queries antworten mit { message: "Whiiiiiiieeee" }).
 *
 * Verifizierte Grundregeln (nicht mehr raten!):
 *   - Thread:  thread(threadId: { eq: <id> })  + 24-Feld-Inventar (THREAD_FIELDS)
 *   - Batching: Alias-Trick `t<id>: thread(...)`, 30 Threads pro Request
 *   - Kommentare: comments(filter: CommentFilter) mit threadId { eq }
 *   - Replies: Composite-Key mainCommentId + threadId (ohne threadId antwortet
 *     die API still gar nicht!), 30 Parents pro Request via Aliase
 *   - repliesPreview: Root-Kommentare enthalten die meisten Replies bereits —
 *     oft braucht es gar keine Extra-Calls
 *   - Throttling: mydealz liefert gelegentlich HTTP 200 + HTML statt JSON —
 *     wird als erkannter Fehler geworfen, nie als SyntaxError
 *
 * Persisted query hashes are NOT used — dynamic POST queries only.
 */

const GraphQLClient = (() => {
  const GQL_ENDPOINT = '/graphql';

  // ── Robustheit (Muster PepperDealsScraper, verifiziert im MydealzExporter) ──
  const RETRY_STATUS        = new Set([408, 429, 500, 502, 503, 504]); // nur transiente Fehler
  const RETRY_MAX_ATTEMPTS  = 2;      // zusätzlich zum ersten Versuch
  const RETRY_BASE_DELAY_MS = 800;    // exponentiell: 800 → 1600 ms
  const BATCH_CHUNK_SIZE    = 30;     // Aliase pro Request (Threads UND Replies)
  const PAUSE_BETWEEN_BATCHES_MS = 400; // Höflichkeitspause zwischen Chunks (300–700-Band)

  // Persistent-Export: adaptive 10 s × 1,25^k, Hard-Cap 5 Versuche;
  // Retry-After schlägt Eigen-Backoff. Countdown + Skip über WAIT_STATE.
  const PERSISTENT_ATTEMPTS = 5;
  const TIMING = {
    retryBaseDelayMs:    RETRY_BASE_DELAY_MS,
    persistentDelayMs:   10_000,
    persistentFactor:    1.25,
    tickMs:              1000,
  };
  const WAIT_STATE = { active: false, skip: false };

  function _pause(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  function isWaiting() {
    return WAIT_STATE.active;
  }

  /** Fordert den sofortigen Retry an, solange ein Countdown läuft. */
  function skipWait() {
    if (!WAIT_STATE.active) return false;
    WAIT_STATE.skip = true;
    return true;
  }

  async function _waitWithCountdown(delayMs, { attempt, maxAttempts, onWait, persistent }) {
    if (typeof onWait !== 'function') {
      await _pause(delayMs);
      return;
    }
    WAIT_STATE.active = true;
    WAIT_STATE.skip = false;
    let remainingMs = Math.max(0, delayMs);
    try {
      while (remainingMs > 0 && !WAIT_STATE.skip) {
        onWait({
          attempt,
          maxAttempts,
          remainingSec: Math.max(1, Math.ceil(remainingMs / 1000)),
          totalSec: Math.max(1, Math.ceil(delayMs / 1000)),
          persistent: !!persistent,
          canSkip: true,
        });
        const step = Math.min(TIMING.tickMs, remainingMs);
        await _pause(step);
        remainingMs -= step;
      }
      if (WAIT_STATE.skip) {
        onWait({ attempt, maxAttempts, remainingSec: 0, persistent: !!persistent, skipped: true, canSkip: false });
      }
    } finally {
      WAIT_STATE.active = false;
      WAIT_STATE.skip = false;
    }
  }

  // ── CSRF token (Meta-Tag → xsrf_t-Cookie mit Unquoting) ─────────────────────
  // Wichtig: der Cookie-Wert ist oft URI-kodiert UND in Quotes — ohne Unquote
  // wird der Token still ungültig.

  function _getCsrfToken() {
    // 1. Meta tag (most reliable)
    const meta = document.querySelector('meta[name="csrf-token"]');
    if (meta?.content) return meta.content;

    // 2. Cookie fallback
    const m = document.cookie?.match(/xsrf_t=([^;]+)/);
    if (!m) return null;
    let val = decodeURIComponent(m[1]);
    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
    return val;
  }

  // ── Core fetch mit Retry/Backoff ────────────────────────────────────────────

  /**
   * Fetch mit Pepper-Retry-Politik:
   *   - nur transiente Fehler wiederholen (408/429/5xx, Netzwerkfehler)
   *   - 403/404 sofort werfen (Session weg / nicht gefunden — Retrying hilft nie)
   *   - Retry-After-Header schlägt eigenes Backoff
   */
  async function _fetchWithRetry(bodyObj, opts = {}) {
    const persistent = !!opts.persistent;
    const onWait = typeof opts.onWait === 'function' ? opts.onWait : null;
    const maxAttempts = persistent ? PERSISTENT_ATTEMPTS : 1 + RETRY_MAX_ATTEMPTS;

    const options = {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type':     'application/json',
        'X-CSRF-TOKEN':     _getCsrfToken() ?? '',
        'x-requested-with': 'XMLHttpRequest',
      },
      body: JSON.stringify(bodyObj),
    };

    let lastRes = null;
    let lastErr = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (attempt > 0) {
        const retryAfter = parseInt(lastRes?.headers?.get('Retry-After') || '', 10);
        let delay;
        if (persistent) {
          delay = Math.round(TIMING.persistentDelayMs * Math.pow(TIMING.persistentFactor, attempt - 1));
        } else {
          delay = TIMING.retryBaseDelayMs * Math.pow(2, attempt - 1);
        }
        if (retryAfter > 0) delay = Math.max(delay, retryAfter * 1000);
        const seconds = Math.max(1, Math.round(delay / 1000));
        if (typeof Logger !== 'undefined') {
          Logger.warn('GraphQLClient', `Retry ${attempt}/${maxAttempts - 1} in ${seconds}s${persistent ? ' (persistent)' : ''}`);
        }
        await _waitWithCountdown(delay, {
          attempt,
          maxAttempts: maxAttempts - 1,
          onWait,
          persistent,
        });
      }

      let res;
      try {
        res = await fetch(GQL_ENDPOINT, options);
      } catch (err) {
        lastErr = err; // Netzwerkfehler → Retry
        continue;
      }
      lastRes = res;

      if (!res.ok) {
        if (RETRY_STATUS.has(res.status) && attempt < maxAttempts - 1) continue;
        throw new Error(`[MDM GQL] HTTP ${res.status} ${res.statusText}`);
      }

      // 200 + HTML statt JSON = Throttle/Block → innerhalb der Retry-Schleife behandeln
      const contentType = res.headers.get('content-type') ?? '';
      const text = await res.text();
      if (!contentType.includes('json') && !text.trimStart().startsWith('{')) {
        lastErr = new Error('[MDM GQL] Rate-Limit vermutet: Server lieferte HTML statt JSON (HTTP 200)');
        if (attempt < maxAttempts - 1) continue;
        throw lastErr;
      }
      try {
        return JSON.parse(text);
      } catch {
        lastErr = new Error('[MDM GQL] Antwort war kein gültiges JSON (Drosselung oder Deploy?)');
        if (attempt < maxAttempts - 1) continue;
        throw lastErr;
      }
    }

    throw lastErr || new Error('[MDM GQL] Fetch fehlgeschlagen');
  }

  /**
   * Execute a GraphQL query via POST.
   * @param {string} queryStr    – GraphQL query string
   * @param {Object} variables   – variables object
   * @returns {Promise<Object>}  – parsed { data, errors }
   */
  async function query(queryStr, variables = {}, opts = {}) {
    const json = await _fetchWithRetry({ query: queryStr, variables }, opts);
    if (json.errors?.length) {
      // GQL-Fehler sind oft "Hinweise" (ein ungültiges Alias leert nur dessen Antwort)
      if (typeof Logger !== 'undefined') {
        Logger.warn('GraphQLClient', `GQL errors: ${json.errors.map(e => e.message ?? JSON.stringify(e)).join(' | ')}`);
      }
    }
    return json;
  }

  // ── Thread-Batch (verifiziert: Alias-Trick, 30 Threads pro Request) ─────────
  // Alle Feldnamen live verifiziert (MydealzExporter THREAD_FIELDS, 2026-09-09).

  const THREAD_FIELDS = `
    title
    price
    displayPrice
    nextBestPrice
    priceOff
    priceDiscount
    description
    url
    shareableLink
    temperature
    commentCount
    isExpired
    publishedAt
    createdAt
    user { username userId }
    merchant { merchantId merchantName }
    mainImage { uid path }
    mainGroup { threadGroupId threadGroupName threadGroupUrlName }
    groupsPath { threadGroupId threadGroupName threadGroupUrlName }
    shipping { isFree price }
    updatedAt
    voucherCode
    temperatureLevel
    type
    selectedLocations { isNational }
  `.trim();
  // ACHTUNG (live verifiziert 2026-09-11): `keywordNames` wirft
  // "Internal server error" und leert DAMIT das GESAMTE Alias-Ergebnis
  // (methodik.md §1: ein abgelehntes Feld killt den ganzen Batch).
  // Nicht wieder einbauen — falls nötig, in einen separaten Einzel-Query.

  /**
   * Holt Threads per Alias-Batching (30er-Chunks, Höflichkeitspausen).
   * @param {string[]|number[]} ids        – Thread-IDs
   * @param {Object} [opts]
   * @param {number} [opts.chunkSize]      – Aliase pro Request (default 30)
   * @param {Function} [opts.onProgress]   – (done, total, label) callback
   * @returns {Promise<Object[]>} – normalisierte Thread-Objekte; fehlende IDs
   *                                kommen NICHT im Ergebnis vor.
   */
  async function fetchThreadBatch(ids, { chunkSize = BATCH_CHUNK_SIZE, onProgress, onWait, persistent = false } = {}) {
    if (!ids?.length) return [];
    const out = [];
    const totalChunks = Math.ceil(ids.length / chunkSize);

    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const chunkNum = Math.floor(i / chunkSize) + 1;

      if (totalChunks > 1) onProgress?.(i, ids.length, `Batch ${chunkNum}/${totalChunks}…`);

      const aliases = chunk
        .map(id => `t${id}: thread(threadId: { eq: ${id} }) { ${THREAD_FIELDS} }`)
        .join('\n');

      const json = await query(`query { ${aliases} }`, {}, { onWait, persistent });

      for (const id of chunk) {
        const d = json.data?.[`t${id}`];
        if (!d) continue; // nicht gefunden / gelöscht → überspringen
        out.push(_normalizeGqlThread(d, String(id)));
      }

      if (i + chunkSize < ids.length) await _pause(PAUSE_BETWEEN_BATCHES_MS);
    }
    return out;
  }

  /**
   * Normalisiert ein verifiziertes GQL-Thread-Objekt in ein einheitliches Feldset.
   * Feldprinzip: alle Felder existieren, fehlende Werte sind null.
   */
  function _normalizeGqlThread(d, id) {
    return DealNormalizer.normalizeThread(d, id);
  }

  // ── Kommentar-Queries (verifiziert, inkl. repliesPreview) ───────────────────
  // Composite-Key-Pflicht: replies NUR mit mainCommentId UND threadId.

  const COMMENT_FIELDS = `
    commentId mainCommentId threadId
    preparedHtmlContent createdAt createdAtTs
    deletedBy { username }
    replyCount
    user { username userId }
    reactionCounts { type count }
  `.trim();

  const Q_COMMENTS = `
    query($filter: CommentFilter!, $limit: Int, $page: Int) {
      comments(filter: $filter, limit: $limit, page: $page) {
        items { ${COMMENT_FIELDS} repliesPreview { ${COMMENT_FIELDS} } }
        pagination { last count current }
      }
    }
  `;

  /**
   * Fetch one page of top-level comments for a thread.
   * items[].repliesPreview enthält die Replies bereits — parseReplyTree()
   * baut daraus den kompletten Baum ohne Extra-Calls.
   * @param {string|number} threadId
   * @param {number} page    – 1-based
   * @param {number} limit
   */
  async function fetchComments(threadId, page = 1, limit = 100, opts = {}) {
    const variables = {
      filter: {
        threadId: { eq: String(threadId) },
        order:    { direction: 'Ascending' },
      },
      limit,
      page,
    };
    const result = await query(Q_COMMENTS, variables, opts);
    return result?.data?.comments ?? null;
  }

  /**
   * Fetch all comment pages for a thread (politeness pauses between pages).
   * @param {string|number} threadId
   * @param {Function}      onProgress – optional (page, lastPage) callback
   */
  async function fetchAllComments(threadId, onProgress, opts = {}) {
    const all = [];
    let page  = 1;
    let last  = 1;

    do {
      const batch = await fetchComments(threadId, page, 100, opts);
      if (!batch) break;
      all.push(...(batch.items ?? []));
      last = batch.pagination?.last ?? page;
      onProgress?.(page, last);
      page++;
      if (page <= last) await _pause(PAUSE_BETWEEN_BATCHES_MS);
    } while (page <= last);

    return all;
  }

  /**
   * Batched Reply-Fetch: bis zu 30 Parents per Request via Alias-Trick.
   * WICHTIG (mydealz-Absonderheit): ohne threadId im Filter liefert der
   * Endpunkt still nichts — der Composite-Key mainCommentId + threadId ist
   * Pflicht (data_insights.md §1).
   * @param {string|number} threadId
   * @param {string[]|number[]} parentIds
   * @param {Object} [opts]
   * @returns {Promise<Object>} – Map parentId → replies[]
   */
  async function fetchRepliesBatch(threadId, parentIds, { chunkSize = BATCH_CHUNK_SIZE, onProgress, onWait, persistent = false } = {}) {
    if (!parentIds?.length) return {};
    const result = {};
    const chunks = [];
    for (let i = 0; i < parentIds.length; i += chunkSize) chunks.push(parentIds.slice(i, i + chunkSize));

    for (let c = 0; c < chunks.length; c++) {
      const aliases = chunks[c].map(pid =>
        `r${pid}: comments(filter: { threadId: { eq: ${String(threadId)} }, mainCommentId: ${pid} }, limit: 100) {
           items { ${COMMENT_FIELDS} }
         }`
      ).join('\n');

      const json = await query(`query { ${aliases} }`, {}, { onWait, persistent });
      const data = json.data || {};
      for (const pid of chunks[c]) {
        result[pid] = (data[`r${pid}`]?.items || []);
      }

      onProgress?.(Math.min((c + 1) * chunkSize, parentIds.length), parentIds.length);
      if (c < chunks.length - 1) await _pause(PAUSE_BETWEEN_BATCHES_MS);
    }
    return result;
  }

  /**
   * Fetch replies to a single top-level comment.
   * @param {string} mainCommentId
   * @param {string|number} threadId
   */
  async function fetchReplies(mainCommentId, threadId) {
    const map = await fetchRepliesBatch(threadId, [mainCommentId]);
    return map[mainCommentId] ?? [];
  }

  /**
   * Normalise a comment item to a simpler shape.
   */
  function normaliseComment(item) {
    return {
      id:        item.commentId,
      parentId:  item.mainCommentId || null,
      user:      item.user?.username ?? 'unknown',
      userId:    item.user?.userId ?? '',
      deletedBy: item.deletedBy?.username ?? null,
      // createdAtTs is a unix timestamp; convert to ISO date string
      date:      item.createdAtTs
                   ? new Date(item.createdAtTs * 1000).toISOString().split('T')[0]
                   : (item.createdAt ?? ''),
      // preparedHtmlContent is HTML; strip tags for plain-text access
      textHtml:  item.preparedHtmlContent ?? '',
      text:      (item.preparedHtmlContent ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      votes:     item.voteScore ?? 0,
      replyCount:item.replyCount ?? 0,
      replies:   [],
    };
  }

  /**
   * Kommentar-ID → vollständige Thread-URL (inkl. #comment-/#reply-Anker).
   * Verifizierte Query (live 2026-09-11, Quelle: mydealz-Diskussion „Neue
   * Link-Struktur von Mydealz", Thread 2462696) — löst das alt-Format
   * `/comments/permalink/<id>` auf das neue Format auf:
   *   { url: "https://…/deals/<slug>-<id>#comment-<commentId>", commentId }
   * Anwendungsfall: Permalink-Übersetzung (alte Link-Sammlungen reparieren),
   * verdeckte-Deals-Liste via Kommentar-IDs.
   * @param {string|number} commentId
   * @returns {Promise<{url: string, commentId: string}|null>}
   */
  async function fetchCommentUrl(commentId) {
    const result = await query(
      'query getComment($id: ID!) { comment(id: $id) { url commentId } }',
      { id: String(commentId) },
    );
    return result?.data?.comment ?? null;
  }

  return {
    query,
    fetchThreadBatch,
    fetchComments,
    fetchAllComments,
    fetchRepliesBatch,
    fetchReplies,
    fetchCommentUrl,
    normaliseComment,
    getCsrfToken: _getCsrfToken,
    isWaiting,
    skipWait,
    _test: {
      setTiming(patch = {}) { Object.assign(TIMING, patch); },
    },
  };
})();

if (typeof module !== 'undefined') module.exports = { GraphQLClient };
