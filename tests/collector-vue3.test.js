/**
 * tests/collector-vue3.test.js
 * Collector-Fallback: Thread-IDs aus data-vue3, wenn (noch) keine DOM-Artikel da sind.
 * Run: node tests/collector-vue3.test.js
 */

const { loadBundle, assert, moduleOrder } = require('./harness.js');

const { GraphQLClient, Collector } = loadBundle(moduleOrder(), {
  expose: ['GraphQLClient', 'Collector'],
  setup() {
    global.window = {
      location: { href: 'https://www.mydealz.de/deals', hostname: 'www.mydealz.de', pathname: '/deals', search: '?page=1' },
      __INITIAL_STATE__: { feeds: { main: { ids: [] } } }
    };
    global.location = global.window.location;
    const vue3El = {
      getAttribute: (name) => name === 'data-vue3'
        ? JSON.stringify({ name: 'ThreadMainListItemNormalizer', props: { thread: { threadId: '2810000' } } })
        : null
    };
    global.document = {
      createElement: () => ({
        style: {}, appendChild: () => {}, addEventListener: () => {},
        innerHTML: '',
        get innerText() { return this.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); },
        get textContent() { return this.innerText; },
      }),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: (sel) => {
        if (sel === 'article[id^="thread_"]') return [];
        if (sel === '[data-vue3]') return [vue3El];
        return [];
      },
      body: { appendChild: () => {} },
    };
    global.DOMParser = class { parseFromString() { return { querySelectorAll: () => [] }; } };

    global.fetch = async (url) => {
      if (url.includes('/graphql')) {
        return {
          ok: true, status: 200,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({
            data: {
              t2810000: {
                title: 'Vue3-Fallback-Deal', price: 12.5, displayPrice: '12,50€', nextBestPrice: 20,
                priceDiscount: null, temperature: 100, commentCount: 3, isExpired: false,
                publishedAt: 1725148800, description: '<b>Text</b>', url: '/deals/vue3-fallback-2810000',
                user: { username: 'poster1', userId: '7' },
                merchant: { merchantName: 'Testmarkt', merchantId: 15 },
                mainImage: { uid: 'abc123', path: 'images' },
                shipping: { isFree: true, price: 0 },
              },
            },
          }),
        };
      }
      return { ok: true, headers: { get: () => 'application/json' }, text: async () => '<html></html>' };
    };
  },
});

(async () => {
  console.log('collector-vue3.test.js — data-vue3-Fallback');
  const { deals, total } = await Collector.collect({ limit: 100, onProgress: () => {} });
  assert(total === 1 && deals.length === 1, 'data-vue3-Thread-ID wird ohne DOM-Artikel gefunden');
  assert(deals[0].title === 'Vue3-Fallback-Deal', 'GQL-Deal zur data-vue3-ID geladen');
  console.log('collector-vue3.test.js PASSED');
})().catch(e => { console.error(e.message); process.exit(1); });
