import type { StoreId } from '../types/cart';
import { asyncStorageDriver, type KeyValueStorage } from '../storage/storageDriver';

export interface StoreSelectorConfig {
  cartRowSelectors: string[];
  removeButtonSelectors: string[];
  addToCartSelectors: string[];
  promoHideSelectors: string[];
  addItemApiUrl?: string | null;
  productDetailApiUrl?: string | null;
}

export interface RemoteAdaptersConfig {
  schemaVersion: number;
  version: string;
  updatedAt: string;
  stores: Record<StoreId, StoreSelectorConfig>;
}

export interface RemoteConfigStatus {
  version: string;
  updatedAt: string;
  source: 'builtin' | 'cache' | 'remote';
  lastCheckedAt: string | null;
}

export const DEFAULT_REMOTE_CONFIG_URL =
  'https://raw.githubusercontent.com/AydinSafi/multiple-shopping/master/remote-config/adapters.json';

const CACHE_KEY = '@multipleshopping/remote_adapter_config_v1';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const FETCH_TIMEOUT_MS = 3500;

export const BUILTIN_ADAPTERS_CONFIG: RemoteAdaptersConfig = {
  schemaVersion: 1,
  version: 'builtin-1',
  updatedAt: '2026-12-20T15:15:00+03:00',
  stores: {
    trendyol: {
      addItemApiUrl:
        'https://apigw.trendyol.com/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items?language=tr&storefrontId=1&countryCode=TR&channelId=1',
      productDetailApiUrl:
        'https://apigw.trendyol.com/discovery-storefront-trproductgw-service/api/product-detail/content',
      cartRowSelectors: [
        '.product-details-container',
        '[class*="pb-basket-item"]',
        '[class*="basket-item-wrapper"]',
      ],
      removeButtonSelectors: [
        'button[aria-label*="Sil" i]',
        'button[class*="trash" i]',
        'button[class*="delete" i]',
        'button[class*="remove" i]',
        'button[data-testid*="delete" i]',
        'button[data-testid*="remove" i]',
        '[class*="trash-icon" i]',
        '[class*="delete-icon" i]',
        '[class*="remove-item" i]',
        '.i-trash',
        '[aria-label*="Sil" i]',
        '[data-testid*="trash" i]',
      ],
      addToCartSelectors: [
        'button.add-to-basket',
        '[data-testid="add-to-cart-button"]',
        'button[class*="add-to-basket"]',
      ],
      promoHideSelectors: [
        '[class*="app-banner"]',
        '[class*="smart-banner"]',
        '[class*="smartbanner"]',
        '[class*="download-app"]',
        '[class*="open-in-app"]',
        '[id*="app-banner"]',
        '[id*="smart-banner"]',
        '[data-testid*="app-banner"]',
        '[class*="mobile-app-popup"]',
        '[class*="app-install"]',
        '[class*="banner-app"]',
      ],
    },
    hepsiburada: {
      cartRowSelectors: [
        '[class*="basket_item"]',
        '[data-test-id*="cart-item"]',
        'li[id*="product"]',
      ],
      removeButtonSelectors: [
        'a[aria-label*="Ürünü Sil"]',
        'button[aria-label*="Ürünü Sil"]',
        'button[aria-label*="Sil"]',
        'a[aria-label*="Sil"]',
        '[data-test-id*="delete-button"]',
        '[class*="delete_product"]',
      ],
      addToCartSelectors: ['[data-test-id="addToCart"]', '#addToCart'],
      promoHideSelectors: [
        '[class*="app-banner"]',
        '[class*="smart-banner"]',
        '[class*="smartbanner"]',
        '[class*="download-app"]',
        '[class*="open-in-app"]',
        '[class*="appBanner"]',
        '[class*="mobileApp"]',
        '[data-test-id*="app-banner"]',
        '[id*="smartbanner"]',
        '[id*="app-banner"]',
      ],
    },
  },
};

interface CachedRemotePayload {
  config: RemoteAdaptersConfig;
  fetchedAt: number;
}

let activeConfig: RemoteAdaptersConfig = BUILTIN_ADAPTERS_CONFIG;
let activeStatus: RemoteConfigStatus = {
  version: BUILTIN_ADAPTERS_CONFIG.version,
  updatedAt: BUILTIN_ADAPTERS_CONFIG.updatedAt,
  source: 'builtin',
  lastCheckedAt: null,
};

function sanitizeSelectorList(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned = raw
    .filter((entry): entry is string => typeof entry === 'string')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 200);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeOptionalHttpsUrl(raw: unknown, fallback?: string | null): string | null {
  if (typeof raw !== 'string') return fallback ?? null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('https://')) return fallback ?? null;
  return trimmed;
}

function mergeStoreSelectors(
  rawStore: unknown,
  fallback: StoreSelectorConfig
): StoreSelectorConfig {
  if (!rawStore || typeof rawStore !== 'object') return fallback;
  const obj = rawStore as Record<string, unknown>;
  return {
    cartRowSelectors: sanitizeSelectorList(obj.cartRowSelectors, fallback.cartRowSelectors),
    removeButtonSelectors: sanitizeSelectorList(
      obj.removeButtonSelectors,
      fallback.removeButtonSelectors
    ),
    addToCartSelectors: sanitizeSelectorList(obj.addToCartSelectors, fallback.addToCartSelectors),
    promoHideSelectors: sanitizeSelectorList(obj.promoHideSelectors, fallback.promoHideSelectors),
    addItemApiUrl: sanitizeOptionalHttpsUrl(obj.addItemApiUrl, fallback.addItemApiUrl),
    productDetailApiUrl: sanitizeOptionalHttpsUrl(
      obj.productDetailApiUrl,
      fallback.productDetailApiUrl
    ),
  };
}

/**
 * Validates and safely merges untrusted remote JSON against built-in defaults.
 * Returns null if the top-level JSON structure is invalid.
 */
export function parseRemoteAdaptersConfig(raw: unknown): RemoteAdaptersConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) return null;
  if (typeof obj.version !== 'string' || !obj.version.trim()) return null;
  if (!obj.stores || typeof obj.stores !== 'object') return null;

  const storesObj = obj.stores as Record<string, unknown>;
  return {
    schemaVersion: 1,
    version: obj.version.trim(),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : BUILTIN_ADAPTERS_CONFIG.updatedAt,
    stores: {
      trendyol: mergeStoreSelectors(storesObj.trendyol, BUILTIN_ADAPTERS_CONFIG.stores.trendyol),
      hepsiburada: mergeStoreSelectors(
        storesObj.hepsiburada,
        BUILTIN_ADAPTERS_CONFIG.stores.hepsiburada
      ),
    },
  };
}

export function getStoreSelectorConfig(store: StoreId): StoreSelectorConfig {
  return activeConfig.stores[store] ?? BUILTIN_ADAPTERS_CONFIG.stores[store];
}

export function getRemoteConfigStatus(): RemoteConfigStatus {
  return { ...activeStatus };
}

export function resetRemoteConfigForTests(): void {
  activeConfig = BUILTIN_ADAPTERS_CONFIG;
  activeStatus = {
    version: BUILTIN_ADAPTERS_CONFIG.version,
    updatedAt: BUILTIN_ADAPTERS_CONFIG.updatedAt,
    source: 'builtin',
    lastCheckedAt: null,
  };
}

export async function refreshRemoteAdapterConfig(options?: {
  force?: boolean;
  url?: string;
  storage?: KeyValueStorage;
  fetchImpl?: typeof fetch;
}): Promise<RemoteConfigStatus> {
  const storage = options?.storage ?? asyncStorageDriver;
  const fetchFn = options?.fetchImpl ?? fetch;
  const url = options?.url ?? DEFAULT_REMOTE_CONFIG_URL;
  const force = options?.force ?? false;

  // 1. Hydrate from local cache first so UI/adapters never wait on network
  let cacheFresh = false;
  try {
    const rawCache = await storage.getItem(CACHE_KEY);
    if (rawCache) {
      const parsedCache = JSON.parse(rawCache) as CachedRemotePayload;
      const validated = parseRemoteAdaptersConfig(parsedCache?.config);
      if (validated) {
        activeConfig = validated;
        activeStatus = {
          version: validated.version,
          updatedAt: validated.updatedAt,
          source: 'cache',
          lastCheckedAt:
            typeof parsedCache.fetchedAt === 'number'
              ? new Date(parsedCache.fetchedAt).toISOString()
              : null,
        };
        if (
          !force &&
          typeof parsedCache.fetchedAt === 'number' &&
          Date.now() - parsedCache.fetchedAt < CACHE_TTL_MS
        ) {
          cacheFresh = true;
        }
      }
    }
  } catch {
    // Ignore malformed cache and fall back to built-in config
  }

  if (cacheFresh) {
    return getRemoteConfigStatus();
  }

  // 2. Fetch remote JSON with a strict timeout so startup is never blocked
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchFn(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
      },
    });
    if (!response.ok) {
      return getRemoteConfigStatus();
    }
    const json: unknown = await response.json();
    const validated = parseRemoteAdaptersConfig(json);
    if (!validated) {
      return getRemoteConfigStatus();
    }

    const now = Date.now();
    activeConfig = validated;
    activeStatus = {
      version: validated.version,
      updatedAt: validated.updatedAt,
      source: 'remote',
      lastCheckedAt: new Date(now).toISOString(),
    };

    const cachePayload: CachedRemotePayload = { config: validated, fetchedAt: now };
    await storage.setItem(CACHE_KEY, JSON.stringify(cachePayload));
    return getRemoteConfigStatus();
  } catch {
    // Fail soft: keep cached or built-in selectors
    return getRemoteConfigStatus();
  } finally {
    clearTimeout(timer);
  }
}
