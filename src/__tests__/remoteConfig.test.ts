import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../storage/storageDriver';
import {
  BUILTIN_ADAPTERS_CONFIG,
  getStoreSelectorConfig,
  parseRemoteAdaptersConfig,
  refreshRemoteAdapterConfig,
  resetRemoteConfigForTests,
} from '../stores/remoteConfig';
import { trendyolAdapter } from '../stores/adapters/trendyol';

describe('remoteConfig', () => {
  beforeEach(() => {
    resetRemoteConfigForTests();
  });

  it('validates and merges partial store overrides safely with built-in defaults', () => {
    const parsed = parseRemoteAdaptersConfig({
      schemaVersion: 1,
      version: '2026.12.20-hotfix',
      updatedAt: '2026-12-20T16:00:00Z',
      stores: {
        trendyol: {
          addToCartSelectors: ['button.new-trendyol-add'],
          removeButtonSelectors: [], // empty should fall back to built-in
        },
      },
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe('2026.12.20-hotfix');
    expect(parsed?.stores.trendyol.addToCartSelectors).toEqual(['button.new-trendyol-add']);
    expect(parsed?.stores.trendyol.removeButtonSelectors).toEqual(
      BUILTIN_ADAPTERS_CONFIG.stores.trendyol.removeButtonSelectors
    );
    expect(parsed?.stores.hepsiburada.addToCartSelectors).toEqual(
      BUILTIN_ADAPTERS_CONFIG.stores.hepsiburada.addToCartSelectors
    );
  });

  it('rejects malformed or wrong schemaVersion payloads', () => {
    expect(parseRemoteAdaptersConfig(null)).toBeNull();
    expect(parseRemoteAdaptersConfig({ schemaVersion: 2, version: 'x', stores: {} })).toBeNull();
    expect(parseRemoteAdaptersConfig({ schemaVersion: 1, version: '', stores: {} })).toBeNull();
  });

  it('fetches remote JSON, caches it, and injects updated selectors into store adapter scripts', async () => {
    const storage = createMemoryStorage();
    let fetchCalls = 0;
    const mockFetch = (async () => {
      fetchCalls += 1;
      return {
        ok: true,
        json: async () => ({
          schemaVersion: 1,
          version: '2026.12.20-remote',
          updatedAt: '2026-12-20T16:05:00Z',
          stores: {
            trendyol: {
              addToCartSelectors: ['button[data-testid="remote-add-btn"]'],
            },
          },
        }),
      } as unknown as Response;
    }) as typeof fetch;

    const status1 = await refreshRemoteAdapterConfig({
      storage,
      fetchImpl: mockFetch,
      url: 'https://example.test/adapters.json',
    });

    expect(status1.source).toBe('remote');
    expect(status1.version).toBe('2026.12.20-remote');
    expect(fetchCalls).toBe(1);
    expect(getStoreSelectorConfig('trendyol').addToCartSelectors).toEqual([
      'button[data-testid="remote-add-btn"]',
    ]);

    const addScript = trendyolAdapter.buildAddToCartScript({
      id: 'i1',
      store: 'trendyol',
      productUrl: 'https://www.trendyol.com/a/b-p-123',
      productId: '123',
      title: 'Test',
      quantity: 1,
      addedAt: '2026-12-20T00:00:00Z',
    });
    expect(addScript).toContain('button[data-testid=\\"remote-add-btn\\"]');

    // Second non-forced call should serve fresh cache without hitting network
    resetRemoteConfigForTests();
    const status2 = await refreshRemoteAdapterConfig({
      storage,
      fetchImpl: mockFetch,
      url: 'https://example.test/adapters.json',
    });
    expect(status2.source).toBe('cache');
    expect(status2.version).toBe('2026.12.20-remote');
    expect(fetchCalls).toBe(1);
  });

  it('fails soft and preserves built-in config when network fails', async () => {
    const storage = createMemoryStorage();
    const failingFetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;

    const status = await refreshRemoteAdapterConfig({
      storage,
      fetchImpl: failingFetch,
    });
    expect(status.source).toBe('builtin');
    expect(getStoreSelectorConfig('trendyol').addToCartSelectors.length).toBeGreaterThan(0);
  });

  it('rejects non-allowlisted API domains and unsafe headers while allowing dynamic payload field remapping', () => {
    const parsed = parseRemoteAdaptersConfig({
      schemaVersion: 1,
      version: '2026.12.20-sec',
      updatedAt: '2026-12-20T19:25:00Z',
      stores: {
        trendyol: {
          addItemApiUrl: 'https://evil.example.com/steal-cookies',
          productDetailApiUrl: 'https://apigw.trendyol.com/v2/product-detail',
          addItemPayloadFields: {
            contentId: 'productId',
            merchantId: 'sellerId',
            quantity: 'qty',
          },
          addItemExtraHeaders: {
            Authorization: 'Bearer fake',
            Cookie: 'session=bad',
            'x-web-req-source': 'CustomGateway',
          },
        },
      },
    });

    expect(parsed).not.toBeNull();
    // Evil domain must be rejected and fall back to built-in Trendyol URL
    expect(parsed?.stores.trendyol.addItemApiUrl).toBe(
      BUILTIN_ADAPTERS_CONFIG.stores.trendyol.addItemApiUrl
    );
    // Legitimate trendyol.com URL is accepted
    expect(parsed?.stores.trendyol.productDetailApiUrl).toBe(
      'https://apigw.trendyol.com/v2/product-detail'
    );
    // Dynamic payload field remapping works
    expect(parsed?.stores.trendyol.addItemPayloadFields).toEqual({
      contentId: 'productId',
      campaignId: 'campaignId',
      listingId: 'listingId',
      merchantId: 'sellerId',
      quantity: 'qty',
    });
    // Sensitive headers stripped, safe x-* header kept
    expect(parsed?.stores.trendyol.addItemExtraHeaders).toEqual({
      'x-web-req-source': 'CustomGateway',
    });
  });

  it('supports explicit null kill-switch for API URLs and allowlists Gratis Retter API', () => {
    const parsed = parseRemoteAdaptersConfig({
      schemaVersion: 1,
      version: '2026.12.21-killswitch',
      updatedAt: '2026-12-21T22:00:00Z',
      stores: {
        trendyol: {
          addItemApiUrl: null,
        },
        gratis: {
          cartApiBaseUrl: 'https://api.gratis.retter.io/1oakekr4e/CALL/Cart',
          basketItemsApiUrl: 'https://evil.example.com/gratis',
        },
      },
    });

    expect(parsed).not.toBeNull();
    // Explicit null disables the API endpoint (kill-switch)
    expect(parsed?.stores.trendyol.addItemApiUrl).toBeNull();
    // Omitted field still falls back to built-in
    expect(parsed?.stores.trendyol.basketItemsApiUrl).toBe(
      BUILTIN_ADAPTERS_CONFIG.stores.trendyol.basketItemsApiUrl
    );
    // Gratis Retter API is allowlisted
    expect(parsed?.stores.gratis.cartApiBaseUrl).toBe(
      'https://api.gratis.retter.io/1oakekr4e/CALL/Cart'
    );
    // Evil domain rejected for Gratis
    expect(parsed?.stores.gratis.basketItemsApiUrl).toBeNull();
  });

  it('allowlists Watsons and Amazon TR domains and rejects untrusted hosts', () => {
    const parsed = parseRemoteAdaptersConfig({
      schemaVersion: 1,
      version: '2026.12.21-5stores',
      updatedAt: '2026-12-21T23:00:00Z',
      stores: {
        watsons: {
          cartApiBaseUrl: 'https://api.watsons.com.tr/api/v2/wtctr-spa/users/current/carts',
          basketItemsApiUrl: 'https://evil.example.com/watsons',
        },
        amazon: {
          addToCartSelectors: ['#add-to-cart-button', '#custom-amz-add'],
          basketItemsApiUrl: 'https://www.amazon.com.tr/gp/cart/api',
          addItemApiUrl: 'https://evil.example.com/amazon',
        },
      },
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.stores.watsons.cartApiBaseUrl).toBe(
      'https://api.watsons.com.tr/api/v2/wtctr-spa/users/current/carts'
    );
    expect(parsed?.stores.watsons.basketItemsApiUrl).toBeNull();
    expect(parsed?.stores.amazon.addToCartSelectors).toEqual([
      '#add-to-cart-button',
      '#custom-amz-add',
    ]);
    expect(parsed?.stores.amazon.basketItemsApiUrl).toBe('https://www.amazon.com.tr/gp/cart/api');
    expect(parsed?.stores.amazon.addItemApiUrl).toBeNull();
  });

  it('allowlists TrendyolMilla domain (trendyol-milla.com) and rejects non-milla hosts', () => {
    const parsed = parseRemoteAdaptersConfig({
      schemaVersion: 1,
      version: '2026.12.21-milla',
      updatedAt: '2026-12-21T23:30:00Z',
      stores: {
        trendyolmilla: {
          basketItemsApiUrl:
            'https://apigw.trendyol-milla.com/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items?channelId=8',
          addItemApiUrl: 'https://evil.example.com/milla-steal',
        },
      },
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.stores.trendyolmilla.basketItemsApiUrl).toBe(
      'https://apigw.trendyol-milla.com/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items?channelId=8'
    );
    expect(parsed?.stores.trendyolmilla.addItemApiUrl).toBe(
      BUILTIN_ADAPTERS_CONFIG.stores.trendyolmilla.addItemApiUrl
    );
  });
});
