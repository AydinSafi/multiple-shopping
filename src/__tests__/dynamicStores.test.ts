import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Linking: {
    openURL: vi.fn(async () => true),
  },
}));

import { CartRepository, isValidStoreId } from '../storage/cartRepository';
import { createMemoryStorage } from '../storage/storageDriver';
import {
  getDynamicStoreConfig,
  getDynamicStoreConfigs,
  parseRemoteAdaptersConfig,
  refreshRemoteAdapterConfig,
  resetRemoteConfigForTests,
  subscribeRemoteConfig,
} from '../stores/remoteConfig';
import { getStoreAdapter, getStoreList } from '../stores/registry';
import { parseProductUrl } from '../stores/urlParser';
import type { CartItem } from '../types/cart';

const SAMPLE_MIGROS_STORE = {
  displayName: 'Migros',
  shortName: 'MGR',
  brandColor: '#FF7900',
  brandBg: '#FFF4E6',
  domains: ['migros.com.tr'],
  shortDomains: ['mgrs.co'],
  homeUrl: 'https://www.migros.com.tr',
  loginUrl: 'https://www.migros.com.tr/giris',
  cartUrl: 'https://www.migros.com.tr/sepetim',
  appDeepLinkUrl: 'https://www.migros.com.tr/sepetim',
  appSchemeUrl: 'migros://sepetim',
  productUrlRegex: '-p-([a-z0-9]+)',
  cartUrlRegex: '/sepetim',
  loginUrlRegex: '/giris',
  cartRowSelectors: ['.cart-item-row'],
  removeButtonSelectors: ['button.remove-item'],
  addToCartSelectors: ['button.add-to-cart-btn'],
  promoHideSelectors: ['.app-download-banner'],
};

const SAMPLE_CART_ITEM: CartItem = {
  id: 'item-1',
  store: 'migros',
  productUrl: 'https://www.migros.com.tr/sut-p-12345',
  productId: '12345',
  title: 'Süt 1L',
  quantity: 2,
  addedAt: '2026-12-21T00:00:00Z',
};

describe('dynamic stores engine', () => {
  beforeEach(() => {
    resetRemoteConfigForTests();
  });

  it('loads a brand-new store (migros) via refreshRemoteAdapterConfig and integrates with registry, urlParser, and script builders', async () => {
    const storage = createMemoryStorage();
    let notifications = 0;
    const unsubscribe = subscribeRemoteConfig(() => {
      notifications += 1;
    });

    const mockFetch = (async () => ({
      ok: true,
      json: async () => ({
        schemaVersion: 1,
        version: '2026.12.21-dynamic',
        updatedAt: '2026-12-21T20:00:00Z',
        stores: {
          migros: SAMPLE_MIGROS_STORE,
        },
      }),
    })) as unknown as typeof fetch;

    const status = await refreshRemoteAdapterConfig({
      storage,
      fetchImpl: mockFetch,
      url: 'https://example.test/adapters.json',
    });
    unsubscribe();

    expect(status.source).toBe('remote');
    expect(notifications).toBeGreaterThanOrEqual(1);

    // Appears in getStoreList() alongside all 6 built-in stores
    const list = getStoreList();
    expect(list.length).toBe(7);
    expect(list.some((s) => s.id === 'migros' && s.displayName === 'Migros')).toBe(true);
    expect(getDynamicStoreConfigs().map((d) => d.id)).toEqual(['migros']);
    expect(getDynamicStoreConfig('migros')?.brandColor).toBe('#FF7900');

    // URL parsing works for full URLs and short domains
    const parsed = parseProductUrl('https://www.migros.com.tr/sut-p-12345?utm_source=test');
    expect(parsed).not.toBeNull();
    expect(parsed?.store).toBe('migros');
    expect(parsed?.productId).toBe('12345');
    expect(parsed?.isShortLink).toBe(false);

    const shortParsed = parseProductUrl('https://mgrs.co/abc123');
    expect(shortParsed?.store).toBe('migros');
    expect(shortParsed?.isShortLink).toBe(true);

    // Adapter matchers & all 6 scripts compile cleanly via new Function(script)
    const adapter = getStoreAdapter('migros');
    expect(adapter.meta.id).toBe('migros');
    expect(adapter.isCartPageUrl('https://www.migros.com.tr/sepetim')).toBe(true);
    expect(adapter.isCartPageUrl('https://evil.com/sepetim')).toBe(false);
    expect(adapter.isProductPageUrl('https://www.migros.com.tr/sut-p-12345')).toBe(true);
    expect(adapter.isLoginOrAuthUrl('https://www.migros.com.tr/giris')).toBe(true);

    const scripts = [
      adapter.buildCheckAuthScript(),
      adapter.buildReadCartScript(),
      adapter.buildReadProductScript(),
      adapter.buildClearCartStepScript(),
      adapter.buildAddToCartScript(SAMPLE_CART_ITEM),
      adapter.buildCleanUiScript(),
    ];

    for (const script of scripts) {
      expect(script.trim().endsWith('true;')).toBe(true);
      expect(() => new Function(script)).not.toThrow();
    }
  });

  it('supports optional top-level dynamicStores map as well', () => {
    const parsed = parseRemoteAdaptersConfig({
      schemaVersion: 1,
      version: '2026.12.21-dynmap',
      updatedAt: '2026-12-21T20:05:00Z',
      stores: {},
      dynamicStores: {
        lcw: {
          displayName: 'LC Waikiki',
          shortName: 'LCW',
          domains: ['lcw.com', 'lcwaikiki.com'],
          homeUrl: 'https://www.lcw.com',
          loginUrl: 'https://www.lcw.com/giris',
          cartUrl: 'https://www.lcw.com/sepetim',
        },
      },
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.dynamicStores.lcw?.displayName).toBe('LC Waikiki');
    expect(parsed?.dynamicStores.lcw?.brandColor).toBe('#111827');
    expect(parsed?.dynamicStores.lcw?.brandBg).toBe('#F3F4F6');
    expect(parsed?.dynamicStores.lcw?.appDeepLinkUrl).toBe('https://www.lcw.com/sepetim');
  });

  it('rejects malicious dynamic stores with cross-domain URLs, http:// URLs, or empty domains', () => {
    const parsed = parseRemoteAdaptersConfig({
      schemaVersion: 1,
      version: '2026.12.21-sec',
      updatedAt: '2026-12-21T20:10:00Z',
      stores: {
        crossdomain: {
          ...SAMPLE_MIGROS_STORE,
          displayName: 'Evil Cross Domain',
          cartUrl: 'https://attacker.example.com/phish',
        },
        httpstore: {
          ...SAMPLE_MIGROS_STORE,
          displayName: 'Insecure HTTP',
          cartUrl: 'http://www.migros.com.tr/sepetim',
        },
        nodomains: {
          ...SAMPLE_MIGROS_STORE,
          displayName: 'No Domains',
          domains: [],
        },
        '../bad-id': {
          ...SAMPLE_MIGROS_STORE,
          displayName: 'Bad ID',
        },
      },
    });

    expect(parsed).not.toBeNull();
    expect(Object.keys(parsed!.dynamicStores)).toEqual([]);
  });

  it('provides a safe offline fallback adapter for unknown store IDs without crashing', async () => {
    const fallback = getStoreAdapter('unknown-store');
    expect(fallback.meta.id).toBe('unknown-store');
    expect(fallback.meta.displayName).toBe('Unknown Store');
    expect(fallback.isCartPageUrl('https://unknown-store.com/sepet')).toBe(false);
    expect(fallback.isProductPageUrl('https://unknown-store.com/p/123')).toBe(false);
    expect(fallback.isLoginOrAuthUrl('https://unknown-store.com/login')).toBe(false);

    const scripts = [
      fallback.buildCheckAuthScript(),
      fallback.buildReadCartScript(),
      fallback.buildReadProductScript(),
      fallback.buildClearCartStepScript(),
      fallback.buildAddToCartScript({ ...SAMPLE_CART_ITEM, store: 'unknown-store' }),
      fallback.buildCleanUiScript(),
    ];

    for (const script of scripts) {
      expect(script.trim().endsWith('true;')).toBe(true);
      expect(() => new Function(script)).not.toThrow();
    }

    // CartRepository validates and persists custom store IDs safely
    expect(isValidStoreId('migros')).toBe(true);
    expect(isValidStoreId('unknown-store')).toBe(true);
    expect(isValidStoreId('INVALID!')).toBe(false);
    expect(isValidStoreId('a')).toBe(false);

    const repo = new CartRepository(createMemoryStorage());
    const cart = await repo.createCart({ name: 'Migros Haftalık', store: 'migros' });
    const loaded = await repo.listCarts();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe(cart.id);
    expect(loaded[0].store).toBe('migros');
  });
});
