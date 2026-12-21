import vm from 'node:vm';
import { beforeEach, describe, expect, it } from 'vitest';
import { amazonAdapter } from '../stores/adapters/amazon';
import { gratisAdapter } from '../stores/adapters/gratis';
import { hepsiburadaAdapter } from '../stores/adapters/hepsiburada';
import { trendyolAdapter, trendyolMillaAdapter } from '../stores/adapters/trendyol';
import { watsonsAdapter } from '../stores/adapters/watsons';
import { resetRemoteConfigForTests } from '../stores/remoteConfig';
import type { WebViewBridgeMessage } from '../stores/types';
import type { CartItem } from '../types/cart';

interface MockFetchCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

interface MockFetchResponse {
  status?: number;
  ok?: boolean;
  json?: unknown;
  text?: string;
}

interface MockDomElement {
  tagName?: string;
  id?: string;
  className?: string;
  innerText?: string;
  textContent?: string;
  value?: string;
  alt?: string;
  currentSrc?: string;
  disabled?: boolean;
  attributes?: Record<string, string>;
  visible?: boolean;
  children?: Record<string, MockDomElement[]>;
  closestMap?: Record<string, MockDomElement | null>;
  onClick?: () => void;
}

interface SandboxOptions {
  url: string;
  title?: string;
  bodyText?: string;
  cookie?: string;
  localStorage?: Record<string, string>;
  performanceResources?: Array<{ name: string }>;
  querySelector?: (selector: string) => unknown;
  querySelectorAll?: (selector: string) => unknown[];
  fetchHandler?: (
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string }
  ) => MockFetchResponse | Promise<MockFetchResponse>;
  runTimers?: boolean;
}

function makeMockElement(spec: MockDomElement) {
  const attrs = spec.attributes ?? {};
  const visible = spec.visible ?? true;
  const el = {
    tagName: (spec.tagName ?? 'DIV').toUpperCase(),
    id: spec.id ?? '',
    className: spec.className ?? '',
    innerText: spec.innerText ?? spec.textContent ?? '',
    textContent: spec.textContent ?? spec.innerText ?? '',
    value: spec.value ?? '',
    alt: spec.alt ?? '',
    currentSrc: spec.currentSrc ?? '',
    disabled: spec.disabled ?? false,
    clicked: false,
    getAttribute(name: string): string | null {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    getBoundingClientRect() {
      return visible ? { width: 120, height: 40, top: 10, left: 10 } : { width: 0, height: 0, top: 0, left: 0 };
    },
    querySelector(sel: string): unknown {
      const list = el.querySelectorAll(sel);
      return list.length > 0 ? list[0] : null;
    },
    querySelectorAll(sel: string): unknown[] {
      if (!spec.children) return [];
      const exact = spec.children[sel];
      if (exact) return exact.map((c) => (typeof (c as { getAttribute?: unknown }).getAttribute === 'function' ? c : makeMockElement(c)));
      const parts = sel.split(',').map((s) => s.trim());
      const out: unknown[] = [];
      for (const part of parts) {
        const matched = spec.children[part];
        if (matched) {
          for (const c of matched) {
            out.push(typeof (c as { getAttribute?: unknown }).getAttribute === 'function' ? c : makeMockElement(c));
          }
        }
      }
      return out;
    },
    closest(sel: string): unknown {
      if (!spec.closestMap) return null;
      if (Object.prototype.hasOwnProperty.call(spec.closestMap, sel)) {
        return spec.closestMap[sel];
      }
      for (const [key, val] of Object.entries(spec.closestMap)) {
        if (sel.includes(key)) return val;
      }
      return null;
    },
    click() {
      el.clicked = true;
      if (spec.onClick) spec.onClick();
    },
  };
  return el;
}

async function flushMicrotasks(rounds = 32): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
}

async function runInjectedScript(
  script: string,
  options: SandboxOptions
): Promise<{ messages: WebViewBridgeMessage[]; fetchCalls: MockFetchCall[] }> {
  const messages: WebViewBridgeMessage[] = [];
  const fetchCalls: MockFetchCall[] = [];
  const timers: Array<() => void> = [];

  const parsedUrl = new URL(options.url);
  const lsData = options.localStorage ?? {};
  const lsKeys = Object.keys(lsData);
  const mockLocalStorage = {
    get length() {
      return lsKeys.length;
    },
    key(index: number) {
      return lsKeys[index] ?? null;
    },
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(lsData, key) ? lsData[key] : null;
    },
  };

  const mockFetch = async (
    rawUrl: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string }
  ) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers: Record<string, string> = {};
    if (init?.headers && typeof init.headers === 'object') {
      for (const [k, v] of Object.entries(init.headers)) {
        headers[k] = String(v);
      }
    }
    const body = typeof init?.body === 'string' ? init.body : null;
    fetchCalls.push({ url: String(rawUrl), method, headers, body });

    if (!options.fetchHandler) {
      throw new Error(`Unexpected fetch: ${method} ${rawUrl}`);
    }
    const res = await options.fetchHandler(String(rawUrl), init);
    const status = res.status ?? 200;
    const ok = res.ok ?? (status >= 200 && status < 300);
    return {
      status,
      ok,
      json: async () => res.json,
      text: async () => res.text ?? JSON.stringify(res.json ?? {}),
    };
  };

  const mockDocument = {
    title: options.title ?? '',
    cookie: options.cookie ?? '',
    body: {
      innerText: options.bodyText ?? '',
      style: { overflow: '' },
    },
    head: null,
    documentElement: null,
    querySelector: options.querySelector ?? (() => null),
    querySelectorAll: options.querySelectorAll ?? (() => []),
  };

  const mockWindow: Record<string, unknown> = {
    location: {
      href: options.url,
      origin: parsedUrl.origin,
      hostname: parsedUrl.hostname,
      pathname: parsedUrl.pathname,
    },
    innerWidth: 390,
    innerHeight: 844,
    localStorage: mockLocalStorage,
    performance: {
      getEntriesByType(type: string) {
        return type === 'resource' ? (options.performanceResources ?? []) : [];
      },
    },
    ReactNativeWebView: {
      postMessage(raw: string) {
        messages.push(JSON.parse(raw) as WebViewBridgeMessage);
      },
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', position: 'static' }),
    addEventListener: () => undefined,
  };

  const sandbox = {
    window: mockWindow,
    document: mockDocument,
    fetch: mockFetch,
    URL,
    setTimeout: (fn: () => void) => {
      timers.push(fn);
      return timers.length;
    },
    clearTimeout: () => undefined,
    console,
  };

  const context = vm.createContext(sandbox);
  const ret = vm.runInContext(script, context);
  expect(ret).toBe(true);

  await flushMicrotasks();

  if (options.runTimers) {
    let guard = 0;
    while (timers.length > 0 && guard < 20) {
      guard += 1;
      const fn = timers.shift();
      if (fn) fn();
      await flushMicrotasks();
    }
  }

  return { messages, fetchCalls };
}

function makeCartItem(overrides: Partial<CartItem> = {}): CartItem {
  return {
    id: 'item_1',
    store: 'trendyol',
    productUrl: 'https://www.trendyol.com/marka/urun-p-123456?merchantId=968&boutiqueId=61',
    productId: '123456',
    merchantId: '968',
    merchantName: 'Resmi Mağaza',
    listingId: 'listing-abc-1',
    campaignId: 61,
    title: 'Test Ürün',
    quantity: 2,
    addedAt: '2026-12-21T00:00:00.000Z',
    ...overrides,
  };
}

describe('adapter runtime contract tests (vm sandbox)', () => {
  beforeEach(() => {
    resetRemoteConfigForTests();
  });

  describe.each([
    {
      name: 'Trendyol',
      adapter: trendyolAdapter,
      storeId: 'trendyol' as const,
      origin: 'https://www.trendyol.com',
      apiHost: 'apigw.trendyol.com',
      channelId: 1,
    },
    {
      name: 'TrendyolMilla',
      adapter: trendyolMillaAdapter,
      storeId: 'trendyolmilla' as const,
      origin: 'https://www.trendyol-milla.com',
      apiHost: 'apigw.trendyol-milla.com',
      channelId: 8,
    },
  ])('$name (channelId=$channelId)', ({ adapter, storeId, origin, apiHost, channelId }) => {
    it('check_auth reports loggedIn: true on hydrated cart and false on /giris', async () => {
      const authScript = adapter.buildCheckAuthScript();

      const loggedInRun = await runInjectedScript(authScript, {
        url: `${origin}/sepetim`,
        bodyText: 'Sepetim',
        querySelectorAll: (sel) => (sel.includes('pb-basket-item') ? [{}] : []),
      });
      expect(loggedInRun.messages).toEqual([
        { type: 'auth_status', loggedIn: true, url: `${origin}/sepetim` },
      ]);

      const loginPageRun = await runInjectedScript(authScript, {
        url: `${origin}/giris`,
      });
      expect(loginPageRun.messages).toEqual([
        { type: 'auth_status', loggedIn: false, url: `${origin}/giris` },
      ]);
    });

    it('read_cart maps items, merchantName, listingId, campaignId, and variantLabel from basket API', async () => {
      const script = adapter.buildReadCartScript();
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: `${origin}/sepetim`,
        fetchHandler: () => ({
          status: 200,
          json: {
            data: {
              items: [
                {
                  id: 'basket-key-1',
                  productContentId: 998877,
                  brand: { name: 'TRENDYOLMİLLA' },
                  name: 'Siyah Midi Elbise',
                  productUrl: '/trendyolmilla/siyah-midi-elbise-p-998877?merchantId=968',
                  merchant: { id: 968, name: 'TrendyolMilla Resmi' },
                  listingId: 'lst-998877-m',
                  campaign: { id: 61 },
                  variantAttributes: [{ value: 'Siyah' }, { value: 'M' }],
                  price: {
                    mainPrice: { rawPrice: 549.9, withCurrency: '549,90 TL' },
                  },
                  images: ['https://cdn.dsmcdn.com/ty1/product/elbise.jpg'],
                  quantity: 2,
                },
              ],
            },
          },
        }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('GET');
      expect(fetchCalls[0].url).toContain(apiHost);
      expect(fetchCalls[0].url).toContain(`channelId=${channelId}`);

      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({
        type: 'cart_items',
        url: `${origin}/sepetim`,
        items: [
          {
            productUrl: `${origin}/trendyolmilla/siyah-midi-elbise-p-998877?merchantId=968`,
            productId: '998877',
            merchantId: '968',
            merchantName: 'TrendyolMilla Resmi',
            listingId: 'lst-998877-m',
            campaignId: 61,
            variantLabel: 'Siyah / M',
            title: 'TRENDYOLMİLLA Siyah Midi Elbise',
            imageUrl: 'https://cdn.dsmcdn.com/ty1/product/elbise.jpg',
            priceText: '549,90 TL',
            priceValue: 549.9,
            quantity: 2,
          },
        ],
      });
    });

    it('clear_cart_step issues parallel DELETE calls with the store channelId', async () => {
      const script = adapter.buildClearCartStepScript();
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: `${origin}/sepetim`,
        fetchHandler: (_url, init) => {
          if ((init?.method ?? 'GET') === 'GET') {
            return {
              status: 200,
              json: { data: { items: [{ id: 'key-a' }, { id: 'key-b' }] } },
            };
          }
          return { status: 204 };
        },
      });

      expect(fetchCalls).toHaveLength(3);
      expect(fetchCalls[0].method).toBe('GET');
      expect(fetchCalls[0].url).toContain(`channelId=${channelId}`);

      const deleteCalls = fetchCalls.slice(1);
      expect(deleteCalls.map((c) => c.method)).toEqual(['DELETE', 'DELETE']);
      expect(deleteCalls[0].url).toContain(`https://${apiHost}/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items/key-a?channelId=${channelId}`);
      expect(deleteCalls[1].url).toContain(`https://${apiHost}/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items/key-b?channelId=${channelId}`);

      expect(messages).toEqual([
        {
          type: 'clear_cart_step',
          remainingCount: 0,
          clickedRemove: true,
          done: true,
        },
      ]);
    });

    it('fast_add_to_cart posts expected JSON payload with direct listingId', async () => {
      const item = makeCartItem({
        store: storeId,
        productUrl: `${origin}/marka/urun-p-123456?merchantId=968&boutiqueId=61`,
        productId: '123456',
        merchantId: '968',
        listingId: 'lst-direct-1',
        campaignId: 61,
        quantity: 3,
      });
      const script = adapter.buildFastAddToCartScript!(item);

      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: `${origin}/sepetim`,
        fetchHandler: () => ({ status: 200, json: { isSuccess: true } }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('POST');
      expect(fetchCalls[0].url).toContain(apiHost);
      expect(fetchCalls[0].url).toContain(`channelId=${channelId}`);
      expect(fetchCalls[0].headers['x-web-req-source']).toBe('StorefrontProductGateway');
      expect(JSON.parse(fetchCalls[0].body!)).toEqual({
        contentId: 123456,
        campaignId: 61,
        listingId: 'lst-direct-1',
        merchantId: 968,
        quantity: 3,
      });
      expect(messages).toEqual([
        {
          type: 'add_to_cart_result',
          success: true,
          addedAllQuantity: true,
          message: 'Hızlı aktarımla sepete eklendi (3 adet)',
        },
      ]);
    });

    it('fast_add_to_cart rejects when product-detail reports inStock: false', async () => {
      const item = makeCartItem({
        store: storeId,
        productUrl: `${origin}/marka/urun-p-555111?merchantId=968`,
        productId: '555111',
        merchantId: '968',
        listingId: null,
      });
      const script = adapter.buildFastAddToCartScript!(item);

      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: `${origin}/sepetim`,
        fetchHandler: () => ({
          status: 200,
          json: { result: { inStock: false } },
        }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('GET');
      expect(fetchCalls[0].url).toContain(`channelId=${channelId}`);
      expect(messages).toEqual([
        {
          type: 'add_to_cart_result',
          success: false,
          message: 'Ürün tükenmiş (stokta yok)',
        },
      ]);
    });

    it('fast_add_to_cart rejects when merchant changed and allowDifferentMerchant is false', async () => {
      const item = makeCartItem({
        store: storeId,
        productUrl: `${origin}/marka/urun-p-555222?merchantId=968`,
        productId: '555222',
        merchantId: '968',
        listingId: null,
        allowDifferentMerchant: false,
      });
      const script = adapter.buildFastAddToCartScript!(item);

      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: `${origin}/sepetim`,
        fetchHandler: () => ({
          status: 200,
          json: {
            result: {
              inStock: true,
              merchantListing: {
                merchant: { id: 7777, name: 'Farklı Satıcı AŞ' },
                winnerVariant: { listingId: 'lst-other' },
              },
            },
          },
        }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('GET');
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({
        type: 'add_to_cart_result',
        success: false,
      });
      expect((messages[0] as { message?: string }).message).toContain('Farklı Satıcı AŞ');
      expect((messages[0] as { message?: string }).message).toContain('Farklı satıcı izni kapalı');
    });
  });

  describe('Hepsiburada', () => {
    it('check_auth reports loggedIn: true on /sepetim with cart rows and false on giris subdomain', async () => {
      const authScript = hepsiburadaAdapter.buildCheckAuthScript();

      const loggedIn = await runInjectedScript(authScript, {
        url: 'https://checkout.hepsiburada.com/sepetim',
        querySelectorAll: (sel) => (sel.includes('basket_item') ? [{}] : []),
      });
      expect(loggedIn.messages).toEqual([
        { type: 'auth_status', loggedIn: true, url: 'https://checkout.hepsiburada.com/sepetim' },
      ]);

      const loggedOut = await runInjectedScript(authScript, {
        url: 'https://giris.hepsiburada.com/',
      });
      expect(loggedOut.messages).toEqual([
        { type: 'auth_status', loggedIn: false, url: 'https://giris.hepsiburada.com/' },
      ]);
    });

    it('read_cart maps items from /web/api/v1/basket/all', async () => {
      const script = hepsiburadaAdapter.buildReadCartScript();
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: 'https://checkout.hepsiburada.com/sepetim',
        fetchHandler: () => ({
          status: 200,
          json: {
            data: {
              items: [
                {
                  sku: 'hbcv00001abc',
                  listingId: 'hb-list-42',
                  productName: 'Apple AirPods Pro 2',
                  productPageUrl: 'https://www.hepsiburada.com/apple-airpods-pro-2-p-HBCV00001ABC',
                  productImageUrl: 'https://productimages.hepsiburada.net/s/1/{size}/123.jpg',
                  price: { amount: 8999.9, text: '8.999,90 TL' },
                  merchantId: 'hb-m-1',
                  merchantName: 'Hepsiburada',
                  quantity: 1,
                },
              ],
            },
          },
        }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].url).toBe('https://checkout.hepsiburada.com/web/api/v1/basket/all');
      expect(messages).toMatchObject([
        {
          type: 'cart_items',
          items: [
            {
              productId: 'HBCV00001ABC',
              listingId: 'hb-list-42',
              merchantId: 'hb-m-1',
              merchantName: 'Hepsiburada',
              title: 'Apple AirPods Pro 2',
              imageUrl: 'https://productimages.hepsiburada.net/s/1/500/123.jpg',
              priceValue: 8999.9,
              priceText: '8.999,90 TL',
              quantity: 1,
            },
          ],
        },
      ]);
    });

    it('clear_cart_step issues DELETE /web/api/v1/basket/all', async () => {
      const script = hepsiburadaAdapter.buildClearCartStepScript();
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: 'https://checkout.hepsiburada.com/sepetim',
        fetchHandler: () => ({ status: 204 }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('DELETE');
      expect(fetchCalls[0].url).toBe('https://checkout.hepsiburada.com/web/api/v1/basket/all');
      expect(messages).toEqual([
        { type: 'clear_cart_step', remainingCount: 0, clickedRemove: true, done: true },
      ]);
    });

    it('fast_add_to_cart issues PUT /api/basket with expected metadata payload', async () => {
      const item = makeCartItem({
        store: 'hepsiburada',
        productUrl: 'https://www.hepsiburada.com/urun-p-HBCV00001ABC',
        productId: 'HBCV00001ABC',
        listingId: 'hb-list-42',
        imageUrl: 'https://productimages.hepsiburada.net/s/1/500/123.jpg',
        title: 'AirPods Pro',
        quantity: 2,
      });
      const script = hepsiburadaAdapter.buildFastAddToCartScript!(item);
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: 'https://checkout.hepsiburada.com/sepetim',
        fetchHandler: () => ({ status: 200, json: { success: true } }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('PUT');
      expect(fetchCalls[0].url).toBe('https://checkout.hepsiburada.com/api/basket');
      expect(JSON.parse(fetchCalls[0].body!)).toEqual({
        product: {
          metadata: {
            sku: 'HBCV00001ABC',
            listingId: 'hb-list-42',
            imageUrl: 'https://productimages.hepsiburada.net/s/1/500/123.jpg',
            name: 'AirPods Pro',
          },
          quantity: 2,
          origin: 'SfProductDetail',
        },
      });
      expect(messages).toEqual([
        {
          type: 'add_to_cart_result',
          success: true,
          addedAllQuantity: true,
          message: 'Hızlı aktarımla sepete eklendi (2 adet)',
        },
      ]);
    });
  });

  describe('Gratis', () => {
    const CART_ID = 'abc123def456ghi789jk';
    const GRATIS_RESOURCE = `https://api.gratis.retter.io/1oakekr4e/CALL/Cart/cartSummary/${CART_ID}?__culture=tr_TR`;

    it('check_auth reports loggedIn: true when account signal is present', async () => {
      const authScript = gratisAdapter.buildCheckAuthScript();
      const res = await runInjectedScript(authScript, {
        url: 'https://www.gratis.com/cart',
        querySelector: (sel) => (sel.includes('header') ? { innerText: 'Hesabım Siparişlerim' } : null),
      });
      expect(res.messages).toEqual([
        { type: 'auth_status', loggedIn: true, url: 'https://www.gratis.com/cart' },
      ]);
    });

    it('read_cart discovers {cartId} from performance resources and converts kuruş to TL', async () => {
      const script = gratisAdapter.buildReadCartScript();
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: 'https://www.gratis.com/cart',
        performanceResources: [{ name: GRATIS_RESOURCE }],
        localStorage: { retter_auth_token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturetoken' },
        fetchHandler: () => ({
          status: 200,
          json: {
            cartSummary: {
              items: [
                {
                  id: '10002495',
                  qty: 2,
                  shareLink: 'https://www.gratis.com/maybelline-maskara-p-10002495',
                  price: { displayPrice: 24990 },
                  priceStr: { displayPrice: '249,90 TL' },
                  product: {
                    attributes: { displayName: 'Maybelline Lash Sensational Maskara' },
                    imageUrls: [{ fileUrl: 'https://cdn.gratis.com/img/maskara.jpg' }],
                  },
                },
              ],
            },
          },
        }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('POST');
      expect(fetchCalls[0].url).toBe(
        `https://api.gratis.retter.io/1oakekr4e/CALL/Cart/cartSummary/${CART_ID}?__culture=tr_TR&__platform=WEB`
      );
      expect(fetchCalls[0].headers.Authorization).toContain('Bearer eyJ');
      expect(messages).toMatchObject([
        {
          type: 'cart_items',
          items: [
            {
              productId: '10002495',
              productUrl: 'https://www.gratis.com/maybelline-maskara-p-10002495',
              title: 'Maybelline Lash Sensational Maskara',
              imageUrl: 'https://cdn.gratis.com/img/maskara.jpg',
              priceValue: 249.9,
              priceText: '249,90 TL',
              quantity: 2,
            },
          ],
        },
      ]);
    });

    it('clear_cart_step calls Cart/clear/{cartId}', async () => {
      const script = gratisAdapter.buildClearCartStepScript();
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: 'https://www.gratis.com/cart',
        performanceResources: [{ name: GRATIS_RESOURCE }],
        fetchHandler: () => ({ status: 200, json: {} }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('POST');
      expect(fetchCalls[0].url).toBe(
        `https://api.gratis.retter.io/1oakekr4e/CALL/Cart/clear/${CART_ID}?__culture=tr_TR&__platform=WEB`
      );
      expect(messages).toEqual([
        { type: 'clear_cart_step', remainingCount: 0, clickedRemove: true, done: true },
      ]);
    });

    it('fast_add_to_cart calls Cart/update/{cartId} with item id and qty', async () => {
      const item = makeCartItem({
        store: 'gratis',
        productUrl: 'https://www.gratis.com/maybelline-maskara-p-10002495',
        productId: '10002495',
        quantity: 3,
      });
      const script = gratisAdapter.buildFastAddToCartScript!(item);
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: 'https://www.gratis.com/cart',
        performanceResources: [{ name: GRATIS_RESOURCE }],
        fetchHandler: () => ({ status: 200, json: {} }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('POST');
      expect(fetchCalls[0].url).toBe(
        `https://api.gratis.retter.io/1oakekr4e/CALL/Cart/update/${CART_ID}?__culture=tr_TR&__platform=WEB`
      );
      expect(JSON.parse(fetchCalls[0].body!)).toEqual({
        items: [{ id: '10002495', qty: 3 }],
        advanced: false,
      });
      expect(messages).toEqual([
        {
          type: 'add_to_cart_result',
          success: true,
          addedAllQuantity: true,
          message: 'Hızlı aktarımla sepete eklendi (3 adet)',
        },
      ]);
    });
  });

  describe('Watsons', () => {
    const CART_CODE = '0009876543';
    const WATSONS_RESOURCE = `https://api.watsons.com.tr/api/v2/wtctr-spa/users/current/carts/${CART_CODE}?fields=FULL`;

    it('check_auth reports loggedIn: true when account signal is present', async () => {
      const authScript = watsonsAdapter.buildCheckAuthScript();
      const res = await runInjectedScript(authScript, {
        url: 'https://www.watsons.com.tr/cart',
        querySelector: (sel) => (sel.includes('header') ? { innerText: 'Hesabım' } : null),
      });
      expect(res.messages).toEqual([
        { type: 'auth_status', loggedIn: true, url: 'https://www.watsons.com.tr/cart' },
      ]);
    });

    it('read_cart discovers {cartCode} and maps entries', async () => {
      const script = watsonsAdapter.buildReadCartScript();
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: 'https://www.watsons.com.tr/cart',
        performanceResources: [{ name: WATSONS_RESOURCE }],
        localStorage: {
          spartacus_auth: JSON.stringify({ access_token: 'watsons_live_access_token_123456' }),
        },
        fetchHandler: () => ({
          status: 200,
          json: {
            entries: [
              {
                entryNumber: 0,
                quantity: 2,
                displayPrice: { value: 189.9, formattedValue: '189,90 TL' },
                product: {
                  code: 'BP_112233',
                  name: 'Loreal Telescopic Maskara',
                  url: '/loreal-telescopic-maskara/p/BP_112233',
                  images: [{ url: '/medias/maskara.jpg' }],
                },
              },
            ],
          },
        }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('GET');
      expect(fetchCalls[0].url).toBe(
        `https://api.watsons.com.tr/api/v2/wtctr-spa/users/current/carts/${CART_CODE}?fields=FULL&stocks=true&country=TR&lang=tr_TR&curr=TRY`
      );
      expect(fetchCalls[0].headers.Authorization).toBe('Bearer watsons_live_access_token_123456');
      expect(messages).toMatchObject([
        {
          type: 'cart_items',
          items: [
            {
              productId: '112233',
              productUrl: 'https://www.watsons.com.tr/loreal-telescopic-maskara/p/BP_112233',
              title: 'Loreal Telescopic Maskara',
              imageUrl: 'https://www.watsons.com.tr/medias/maskara.jpg',
              priceValue: 189.9,
              priceText: '189,90 TL',
              quantity: 2,
            },
          ],
        },
      ]);
    });

    it('clear_cart_step deletes entries strictly in descending entryNumber order', async () => {
      const script = watsonsAdapter.buildClearCartStepScript();
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: 'https://www.watsons.com.tr/cart',
        performanceResources: [{ name: WATSONS_RESOURCE }],
        fetchHandler: (_url, init) => {
          if ((init?.method ?? 'GET') === 'GET') {
            return {
              status: 200,
              json: {
                entries: [{ entryNumber: 0 }, { entryNumber: 2 }, { entryNumber: 1 }],
              },
            };
          }
          return { status: 204 };
        },
      });

      expect(fetchCalls).toHaveLength(4);
      expect(fetchCalls[0].method).toBe('GET');
      const deleteUrls = fetchCalls.slice(1).map((c) => c.url);
      expect(fetchCalls.slice(1).map((c) => c.method)).toEqual(['DELETE', 'DELETE', 'DELETE']);
      expect(deleteUrls).toEqual([
        `https://api.watsons.com.tr/api/v2/wtctr-spa/users/current/carts/${CART_CODE}/entries/2?lang=tr_TR&curr=TRY`,
        `https://api.watsons.com.tr/api/v2/wtctr-spa/users/current/carts/${CART_CODE}/entries/1?lang=tr_TR&curr=TRY`,
        `https://api.watsons.com.tr/api/v2/wtctr-spa/users/current/carts/${CART_CODE}/entries/0?lang=tr_TR&curr=TRY`,
      ]);
      expect(messages).toEqual([
        { type: 'clear_cart_step', remainingCount: 0, clickedRemove: true, done: true },
      ]);
    });

    it('fast_add_to_cart posts product code and quantity to /entries', async () => {
      const item = makeCartItem({
        store: 'watsons',
        productUrl: 'https://www.watsons.com.tr/loreal-telescopic-maskara/p/BP_112233',
        productId: 'BP_112233',
        quantity: 2,
      });
      const script = watsonsAdapter.buildFastAddToCartScript!(item);
      const { messages, fetchCalls } = await runInjectedScript(script, {
        url: 'https://www.watsons.com.tr/cart',
        performanceResources: [{ name: WATSONS_RESOURCE }],
        fetchHandler: () => ({ status: 200, json: { statusCode: 'success' } }),
      });

      expect(fetchCalls).toHaveLength(1);
      expect(fetchCalls[0].method).toBe('POST');
      expect(fetchCalls[0].url).toBe(
        `https://api.watsons.com.tr/api/v2/wtctr-spa/users/current/carts/${CART_CODE}/entries?country=TR&lang=tr_TR&curr=TRY`
      );
      expect(JSON.parse(fetchCalls[0].body!)).toEqual({
        quantity: 2,
        product: { code: '112233' },
        multiGwp: false,
      });
      expect(messages).toEqual([
        {
          type: 'add_to_cart_result',
          success: true,
          addedAllQuantity: true,
          message: 'Hızlı aktarımla sepete eklendi (2 adet)',
        },
      ]);
    });
  });

  describe('Amazon TR', () => {
    it('check_auth reports loggedIn: true when greeting shows user name and false on /ap/signin', async () => {
      const authScript = amazonAdapter.buildCheckAuthScript();

      const loggedIn = await runInjectedScript(authScript, {
        url: 'https://www.amazon.com.tr/gp/cart/view.html',
        querySelector: (sel) =>
          sel.includes('#nav-link-accountList') ? { innerText: 'Merhaba, Aydın' } : null,
      });
      expect(loggedIn.messages).toEqual([
        { type: 'auth_status', loggedIn: true, url: 'https://www.amazon.com.tr/gp/cart/view.html' },
      ]);

      const loggedOut = await runInjectedScript(authScript, {
        url: 'https://www.amazon.com.tr/ap/signin',
      });
      expect(loggedOut.messages).toEqual([
        { type: 'auth_status', loggedIn: false, url: 'https://www.amazon.com.tr/ap/signin' },
      ]);
    });

    it('read_cart reads #sc-active-cart rows only and ignores recommendation cards', async () => {
      const activeRow = makeMockElement({
        attributes: {
          'data-asin': 'B0CHWRXH8B',
          'data-itemid': 'item-amz-1',
          'data-quantity': '2',
          'data-price': '7499.00',
        },
        innerText: 'Apple AirPods Pro 2 Satıcı: Amazon.com.tr',
        children: {
          'input[data-action="delete"]': [makeMockElement({ tagName: 'INPUT' })],
          'a[href*="/dp/"]': [makeMockElement({ attributes: { href: '/Apple-AirPods-Pro/dp/B0CHWRXH8B' } })],
          '.sc-product-title': [makeMockElement({ textContent: 'Apple AirPods Pro 2' })],
          'img': [makeMockElement({ attributes: { src: 'https://m.media-amazon.com/images/I/airpods.jpg' } })],
          '.sc-product-price': [makeMockElement({ textContent: '7.499,00 TL' })],
        },
      });

      const recRowInsideActive = makeMockElement({
        attributes: { 'data-asin': 'B099999999', 'data-itemid': 'rec-1' },
        closestMap: { '#sc-rec-right': makeMockElement({ id: 'sc-rec-right' }) },
        children: {
          'input[data-action="delete"]': [makeMockElement({ tagName: 'INPUT' })],
          '.sc-product-title': [makeMockElement({ textContent: 'Önerilen Ürün' })],
        },
      });

      const activeCartRoot = makeMockElement({
        id: 'sc-active-cart',
        children: {
          'div[data-asin].sc-list-item[data-itemid]': [activeRow, recRowInsideActive],
        },
      });

      const script = amazonAdapter.buildReadCartScript();
      const { messages } = await runInjectedScript(script, {
        url: 'https://www.amazon.com.tr/gp/cart/view.html',
        querySelector: (sel) => (sel === '#sc-active-cart' ? activeCartRoot : null),
      });

      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({
        type: 'cart_items',
        items: [
          {
            productUrl: 'https://www.amazon.com.tr/dp/B0CHWRXH8B',
            productId: 'B0CHWRXH8B',
            merchantName: 'Amazon.com.tr',
            title: 'Apple AirPods Pro 2',
            imageUrl: 'https://m.media-amazon.com/images/I/airpods.jpg',
            priceText: '7.499,00 TL',
            priceValue: 7499,
            quantity: 2,
          },
        ],
      });
    });

    it('clear_cart_step clicks delete strictly inside #sc-active-cart', async () => {
      let deleted = false;
      const outsideDeleteBtn = makeMockElement({ tagName: 'INPUT' });
      const activeDeleteBtn = makeMockElement({
        tagName: 'INPUT',
        onClick: () => {
          deleted = true;
        },
      });

      const activeCartRoot = {
        querySelectorAll(sel: string) {
          if (sel === 'input[data-action="delete"]') {
            return deleted ? [] : [activeDeleteBtn];
          }
          return [];
        },
      };

      const script = amazonAdapter.buildClearCartStepScript();
      const { messages } = await runInjectedScript(script, {
        url: 'https://www.amazon.com.tr/gp/cart/view.html',
        querySelector: (sel) => (sel === '#sc-active-cart' ? activeCartRoot : null),
        querySelectorAll: () => [outsideDeleteBtn],
        runTimers: true,
      });

      expect(activeDeleteBtn.clicked).toBe(true);
      expect(outsideDeleteBtn.clicked).toBe(false);
      expect(messages).toEqual([
        {
          type: 'clear_cart_step',
          remainingCount: 0,
          clickedRemove: true,
          done: true,
        },
      ]);
    });
  });
});
