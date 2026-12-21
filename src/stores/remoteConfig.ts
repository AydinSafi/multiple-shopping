import type { StoreId } from '../types/cart';
import { asyncStorageDriver, type KeyValueStorage } from '../storage/storageDriver';

export interface AddItemPayloadFieldMap {
  contentId: string;
  campaignId: string;
  listingId: string;
  merchantId: string;
  quantity: string;
}

export interface StoreSelectorConfig {
  cartRowSelectors: string[];
  removeButtonSelectors: string[];
  addToCartSelectors: string[];
  promoHideSelectors: string[];
  basketItemsApiUrl?: string | null;
  deleteItemApiBaseUrl?: string | null;
  addItemApiUrl?: string | null;
  productDetailApiUrl?: string | null;
  cartApiBaseUrl?: string | null;
  defaultCampaignId?: number;
  addItemPayloadFields?: AddItemPayloadFieldMap;
  addItemExtraHeaders?: Record<string, string>;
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
      basketItemsApiUrl:
        'https://apigw.trendyol.com/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items?channelId=1',
      deleteItemApiBaseUrl:
        'https://apigw.trendyol.com/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items',
      addItemApiUrl:
        'https://apigw.trendyol.com/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items?language=tr&storefrontId=1&countryCode=TR&channelId=1',
      productDetailApiUrl:
        'https://apigw.trendyol.com/discovery-storefront-trproductgw-service/api/product-detail/content',
      defaultCampaignId: 61,
      addItemPayloadFields: {
        contentId: 'contentId',
        campaignId: 'campaignId',
        listingId: 'listingId',
        merchantId: 'merchantId',
        quantity: 'quantity',
      },
      addItemExtraHeaders: {
        'x-web-req-source': 'StorefrontProductGateway',
      },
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
      basketItemsApiUrl: 'https://checkout.hepsiburada.com/web/api/v1/basket/all',
      deleteItemApiBaseUrl: 'https://checkout.hepsiburada.com/web/api/v1/basket/all',
      addItemApiUrl: 'https://checkout.hepsiburada.com/api/basket',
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
    gratis: {
      cartApiBaseUrl: 'https://api.gratis.retter.io/1oakekr4e/CALL/Cart',
      cartRowSelectors: [
        '[class*="cart-item"]',
        '[class*="basket-item"]',
        '[data-testid*="cart-item"]',
        'app-cart-item',
      ],
      removeButtonSelectors: [
        'button[aria-label*="Sil" i]',
        'button[aria-label*="Kaldır" i]',
        'button[class*="delete" i]',
        'button[class*="remove" i]',
        'button[class*="trash" i]',
        '[data-testid*="delete" i]',
        '[data-testid*="remove" i]',
      ],
      addToCartSelectors: [
        'button[data-testid="add-to-cart"]',
        'button[class*="add-to-cart" i]',
        'button[class*="add-to-basket" i]',
        'button.add-to-cart',
      ],
      promoHideSelectors: [
        '[class*="app-banner"]',
        '[class*="smart-banner"]',
        '[class*="smartbanner"]',
        '[class*="download-app"]',
        '[class*="open-in-app"]',
        '[id*="app-banner"]',
        '[id*="smart-banner"]',
      ],
    },
    watsons: {
      cartApiBaseUrl: 'https://api.watsons.com.tr/api/v2/wtctr-spa/users/current/carts',
      cartRowSelectors: [
        '[class*="cart-item"]',
        '[class*="cx-cart-item"]',
        'e2-cart-item',
        '[data-testid*="cart-item"]',
      ],
      removeButtonSelectors: [
        'button[aria-label*="Sil" i]',
        'button[aria-label*="Kaldır" i]',
        'button[class*="delete" i]',
        'button[class*="remove" i]',
        'button[class*="trash" i]',
        '[data-testid*="delete" i]',
        '[data-testid*="remove" i]',
      ],
      addToCartSelectors: [
        'button[data-testid="add-to-cart"]',
        'button[class*="add-to-cart" i]',
        'button[class*="add-to-bag" i]',
        'button.add-to-cart',
      ],
      promoHideSelectors: [
        '[class*="app-banner"]',
        '[class*="smart-banner"]',
        '[class*="smartbanner"]',
        '[class*="download-app"]',
        '[class*="open-in-app"]',
        '[id*="app-banner"]',
        '[id*="smart-banner"]',
      ],
    },
    amazon: {
      cartRowSelectors: [
        'div[data-asin].sc-list-item[data-itemid]',
        'div.sc-list-item[data-asin]',
      ],
      removeButtonSelectors: [
        'input[data-action="delete"]',
        '[data-action="delete"] input',
        'button[data-action="delete"]',
      ],
      addToCartSelectors: [
        '#add-to-cart-button',
        'input[name="submit.add-to-cart"]',
        '#add-to-cart-button-ubb',
      ],
      promoHideSelectors: [
        '#nav-smartbanner',
        '[class*="smart-banner"]',
        '[class*="smartbanner"]',
        '[id*="app-banner"]',
        '[class*="app-banner"]',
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

const ALLOWED_API_HOST_SUFFIXES: Record<StoreId, string[]> = {
  trendyol: ['trendyol.com'],
  hepsiburada: ['hepsiburada.com'],
  gratis: ['gratis.com', 'gratis.retter.io'],
  watsons: ['watsons.com.tr'],
  amazon: ['amazon.com.tr'],
};

const SAFE_FIELD_NAME_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,48}$/;
const SAFE_EXTRA_HEADER_RE = /^x-[a-z0-9-]{1,40}$/i;

function sanitizeOptionalStoreHttpsUrl(
  store: StoreId,
  raw: unknown,
  fallback?: string | null
): string | null {
  if (raw === null) return null;
  if (typeof raw !== 'string') return fallback ?? null;
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return fallback ?? null;
    const host = parsed.hostname.toLowerCase();
    const allowed = ALLOWED_API_HOST_SUFFIXES[store].some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
    return allowed ? trimmed : (fallback ?? null);
  } catch {
    return fallback ?? null;
  }
}

function sanitizePayloadFields(
  raw: unknown,
  fallback?: AddItemPayloadFieldMap
): AddItemPayloadFieldMap | undefined {
  if (!fallback) return undefined;
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  const pick = (key: keyof AddItemPayloadFieldMap): string => {
    const val = obj[key];
    return typeof val === 'string' && SAFE_FIELD_NAME_RE.test(val.trim())
      ? val.trim()
      : fallback[key];
  };
  return {
    contentId: pick('contentId'),
    campaignId: pick('campaignId'),
    listingId: pick('listingId'),
    merchantId: pick('merchantId'),
    quantity: pick('quantity'),
  };
}

function sanitizeExtraHeaders(
  raw: unknown,
  fallback?: Record<string, string>
): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object') return fallback;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (
      SAFE_EXTRA_HEADER_RE.test(k) &&
      typeof v === 'string' &&
      v.trim().length > 0 &&
      v.trim().length <= 120
    ) {
      out[k] = v.trim();
    }
  }
  return Object.keys(out).length > 0 ? out : fallback;
}

function mergeStoreSelectors(
  store: StoreId,
  rawStore: unknown,
  fallback: StoreSelectorConfig
): StoreSelectorConfig {
  if (!rawStore || typeof rawStore !== 'object') return fallback;
  const obj = rawStore as Record<string, unknown>;
  const rawCamp = obj.defaultCampaignId;
  const defaultCampaignId =
    typeof rawCamp === 'number' && Number.isInteger(rawCamp) && rawCamp > 0
      ? rawCamp
      : fallback.defaultCampaignId;
  return {
    cartRowSelectors: sanitizeSelectorList(obj.cartRowSelectors, fallback.cartRowSelectors),
    removeButtonSelectors: sanitizeSelectorList(
      obj.removeButtonSelectors,
      fallback.removeButtonSelectors
    ),
    addToCartSelectors: sanitizeSelectorList(obj.addToCartSelectors, fallback.addToCartSelectors),
    promoHideSelectors: sanitizeSelectorList(obj.promoHideSelectors, fallback.promoHideSelectors),
    basketItemsApiUrl: sanitizeOptionalStoreHttpsUrl(
      store,
      obj.basketItemsApiUrl,
      fallback.basketItemsApiUrl
    ),
    deleteItemApiBaseUrl: sanitizeOptionalStoreHttpsUrl(
      store,
      obj.deleteItemApiBaseUrl,
      fallback.deleteItemApiBaseUrl
    ),
    addItemApiUrl: sanitizeOptionalStoreHttpsUrl(store, obj.addItemApiUrl, fallback.addItemApiUrl),
    productDetailApiUrl: sanitizeOptionalStoreHttpsUrl(
      store,
      obj.productDetailApiUrl,
      fallback.productDetailApiUrl
    ),
    cartApiBaseUrl: sanitizeOptionalStoreHttpsUrl(
      store,
      obj.cartApiBaseUrl,
      fallback.cartApiBaseUrl
    ),
    defaultCampaignId,
    addItemPayloadFields: sanitizePayloadFields(
      obj.addItemPayloadFields,
      fallback.addItemPayloadFields
    ),
    addItemExtraHeaders: sanitizeExtraHeaders(
      obj.addItemExtraHeaders,
      fallback.addItemExtraHeaders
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
      trendyol: mergeStoreSelectors(
        'trendyol',
        storesObj.trendyol,
        BUILTIN_ADAPTERS_CONFIG.stores.trendyol
      ),
      hepsiburada: mergeStoreSelectors(
        'hepsiburada',
        storesObj.hepsiburada,
        BUILTIN_ADAPTERS_CONFIG.stores.hepsiburada
      ),
      gratis: mergeStoreSelectors(
        'gratis',
        storesObj.gratis,
        BUILTIN_ADAPTERS_CONFIG.stores.gratis
      ),
      watsons: mergeStoreSelectors(
        'watsons',
        storesObj.watsons,
        BUILTIN_ADAPTERS_CONFIG.stores.watsons
      ),
      amazon: mergeStoreSelectors(
        'amazon',
        storesObj.amazon,
        BUILTIN_ADAPTERS_CONFIG.stores.amazon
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
