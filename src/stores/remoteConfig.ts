import { BUILTIN_STORE_IDS, type BuiltinStoreId, type StoreId } from '../types/cart';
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

export interface DynamicStoreDefinition extends StoreSelectorConfig {
  id: string;
  displayName: string;
  shortName: string;
  brandColor: string;
  brandBg: string;
  domains: string[];
  shortDomains?: string[];
  homeUrl: string;
  loginUrl: string;
  cartUrl: string;
  appDeepLinkUrl: string;
  appSchemeUrl?: string;
  productUrlRegex?: string;
  cartUrlRegex?: string;
  loginUrlRegex?: string;
}

export interface RemoteAdaptersConfig {
  schemaVersion: number;
  version: string;
  updatedAt: string;
  stores: Record<BuiltinStoreId, StoreSelectorConfig>;
  dynamicStores: Record<string, DynamicStoreDefinition>;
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

const TRENDYOL_SHARED_SELECTORS = {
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
};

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
      ...TRENDYOL_SHARED_SELECTORS,
    },
    trendyolmilla: {
      basketItemsApiUrl:
        'https://apigw.trendyol-milla.com/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items?channelId=8',
      deleteItemApiBaseUrl:
        'https://apigw.trendyol-milla.com/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items',
      addItemApiUrl:
        'https://apigw.trendyol-milla.com/discovery-sfint-checkout-service/api/sd-basket/v1/basket/items?language=tr&storefrontId=1&countryCode=TR&channelId=8',
      productDetailApiUrl:
        'https://apigw.trendyol-milla.com/discovery-storefront-trproductgw-service/api/product-detail/content',
      ...TRENDYOL_SHARED_SELECTORS,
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
  dynamicStores: {},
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

const BUILTIN_STORE_ID_SET = new Set<string>(BUILTIN_STORE_IDS);
const DYNAMIC_STORE_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const DOMAIN_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/i;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const APP_SCHEME_URL_RE = /^[a-z][a-z0-9+.-]*:\/\/\S+$/i;
const DISALLOWED_SCHEMES_RE = /^(?:javascript|data|file|vbscript):/i;

const DEFAULT_DYNAMIC_SELECTORS: StoreSelectorConfig = {
  cartRowSelectors: [
    '[class*="cart-item"]',
    '[class*="basket-item"]',
    '[data-testid*="cart-item"]',
    '[class*="sepet-item"]',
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
    'button[data-testid*="add-to-cart" i]',
    'button[class*="add-to-cart" i]',
    'button[class*="add-to-basket" i]',
    'button[class*="sepete-ekle" i]',
    'button.add-to-cart',
    'button.add-to-basket',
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
};

const listeners = new Set<() => void>();

function notifyRemoteConfigListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function subscribeRemoteConfig(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function sanitizeSelectorList(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned = raw
    .filter((entry): entry is string => typeof entry === 'string')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 200);
  return cleaned.length > 0 ? cleaned : fallback;
}

const ALLOWED_API_HOST_SUFFIXES: Record<BuiltinStoreId, string[]> = {
  trendyol: ['trendyol.com'],
  trendyolmilla: ['trendyol-milla.com'],
  hepsiburada: ['hepsiburada.com'],
  gratis: ['gratis.com', 'gratis.retter.io'],
  watsons: ['watsons.com.tr'],
  amazon: ['amazon.com.tr'],
};

const SAFE_FIELD_NAME_RE = /^[A-Za-z_][A-Za-z0-9_.-]{0,48}$/;
const SAFE_EXTRA_HEADER_RE = /^x-[a-z0-9-]{1,40}$/i;

function sanitizeHttpsUrlForDomains(raw: unknown, domains: string[]): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const allowed = domains.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
    return allowed ? trimmed : null;
  } catch {
    return null;
  }
}

function sanitizeDomainList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const cleaned = entry.trim().toLowerCase();
    if (
      cleaned.length > 0 &&
      cleaned.length <= 120 &&
      DOMAIN_RE.test(cleaned) &&
      !cleaned.startsWith('.') &&
      !cleaned.endsWith('.') &&
      !cleaned.includes('..') &&
      !out.includes(cleaned)
    ) {
      out.push(cleaned);
    }
  }
  return out;
}

function sanitizeOptionalRegex(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 120) return undefined;
  try {
    new RegExp(trimmed, 'i');
    return trimmed;
  } catch {
    return undefined;
  }
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function sanitizeAppSchemeUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 250) return undefined;
  if (DISALLOWED_SCHEMES_RE.test(trimmed)) return undefined;
  return APP_SCHEME_URL_RE.test(trimmed) ? trimmed : undefined;
}

function sanitizeDynamicStoreDefinition(
  rawId: string,
  raw: unknown
): DynamicStoreDefinition | null {
  const id = rawId.trim();
  if (!DYNAMIC_STORE_ID_RE.test(id) || BUILTIN_STORE_ID_SET.has(id)) {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const displayName =
    typeof obj.displayName === 'string' ? obj.displayName.trim().slice(0, 60) : '';
  if (!displayName) return null;

  const domains = sanitizeDomainList(obj.domains);
  if (domains.length === 0) return null;

  const homeUrl = sanitizeHttpsUrlForDomains(obj.homeUrl, domains);
  const loginUrl = sanitizeHttpsUrlForDomains(obj.loginUrl, domains);
  const cartUrl = sanitizeHttpsUrlForDomains(obj.cartUrl, domains);
  if (!homeUrl || !loginUrl || !cartUrl) return null;

  let appDeepLinkUrl = cartUrl;
  if (obj.appDeepLinkUrl !== undefined && obj.appDeepLinkUrl !== null) {
    const validatedDeepLink = sanitizeHttpsUrlForDomains(obj.appDeepLinkUrl, domains);
    if (!validatedDeepLink) return null;
    appDeepLinkUrl = validatedDeepLink;
  }

  const rawShortName = typeof obj.shortName === 'string' ? obj.shortName.trim() : '';
  const shortName = (rawShortName || displayName.slice(0, 3)).slice(0, 6).toUpperCase();
  const shortDomains = sanitizeDomainList(obj.shortDomains);

  return {
    id,
    displayName,
    shortName,
    brandColor: sanitizeHexColor(obj.brandColor, '#111827'),
    brandBg: sanitizeHexColor(obj.brandBg, '#F3F4F6'),
    domains,
    shortDomains: shortDomains.length > 0 ? shortDomains : undefined,
    homeUrl,
    loginUrl,
    cartUrl,
    appDeepLinkUrl,
    appSchemeUrl: sanitizeAppSchemeUrl(obj.appSchemeUrl),
    productUrlRegex: sanitizeOptionalRegex(obj.productUrlRegex),
    cartUrlRegex: sanitizeOptionalRegex(obj.cartUrlRegex),
    loginUrlRegex: sanitizeOptionalRegex(obj.loginUrlRegex),
    cartRowSelectors: sanitizeSelectorList(
      obj.cartRowSelectors,
      DEFAULT_DYNAMIC_SELECTORS.cartRowSelectors
    ),
    removeButtonSelectors: sanitizeSelectorList(
      obj.removeButtonSelectors,
      DEFAULT_DYNAMIC_SELECTORS.removeButtonSelectors
    ),
    addToCartSelectors: sanitizeSelectorList(
      obj.addToCartSelectors,
      DEFAULT_DYNAMIC_SELECTORS.addToCartSelectors
    ),
    promoHideSelectors: sanitizeSelectorList(
      obj.promoHideSelectors,
      DEFAULT_DYNAMIC_SELECTORS.promoHideSelectors
    ),
    basketItemsApiUrl: sanitizeHttpsUrlForDomains(obj.basketItemsApiUrl, domains),
    deleteItemApiBaseUrl: sanitizeHttpsUrlForDomains(obj.deleteItemApiBaseUrl, domains),
    addItemApiUrl: sanitizeHttpsUrlForDomains(obj.addItemApiUrl, domains),
    productDetailApiUrl: sanitizeHttpsUrlForDomains(obj.productDetailApiUrl, domains),
    cartApiBaseUrl: sanitizeHttpsUrlForDomains(obj.cartApiBaseUrl, domains),
  };
}

function sanitizeOptionalStoreHttpsUrl(
  store: BuiltinStoreId,
  raw: unknown,
  fallback?: string | null
): string | null {
  if (raw === null) return null;
  if (typeof raw !== 'string') return fallback ?? null;
  const validated = sanitizeHttpsUrlForDomains(raw, ALLOWED_API_HOST_SUFFIXES[store]);
  return validated ?? (fallback ?? null);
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
  store: BuiltinStoreId,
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
  const dynamicStores: Record<string, DynamicStoreDefinition> = {};

  for (const [key, value] of Object.entries(storesObj)) {
    if (BUILTIN_STORE_ID_SET.has(key)) continue;
    const sanitized = sanitizeDynamicStoreDefinition(key, value);
    if (sanitized) {
      dynamicStores[sanitized.id] = sanitized;
    }
  }

  if (obj.dynamicStores && typeof obj.dynamicStores === 'object') {
    for (const [key, value] of Object.entries(obj.dynamicStores as Record<string, unknown>)) {
      const sanitized = sanitizeDynamicStoreDefinition(key, value);
      if (sanitized) {
        dynamicStores[sanitized.id] = sanitized;
      }
    }
  }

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
      trendyolmilla: mergeStoreSelectors(
        'trendyolmilla',
        storesObj.trendyolmilla,
        BUILTIN_ADAPTERS_CONFIG.stores.trendyolmilla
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
    dynamicStores,
  };
}

export function getStoreSelectorConfig(store: StoreId): StoreSelectorConfig {
  if (BUILTIN_STORE_ID_SET.has(store)) {
    const key = store as BuiltinStoreId;
    return activeConfig.stores[key] ?? BUILTIN_ADAPTERS_CONFIG.stores[key];
  }
  return activeConfig.dynamicStores[store] ?? DEFAULT_DYNAMIC_SELECTORS;
}

export function getDynamicStoreConfigs(): DynamicStoreDefinition[] {
  return Object.values(activeConfig.dynamicStores);
}

export function getDynamicStoreConfig(storeId: string): DynamicStoreDefinition | null {
  return Object.prototype.hasOwnProperty.call(activeConfig.dynamicStores, storeId)
    ? activeConfig.dynamicStores[storeId]
    : null;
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
  notifyRemoteConfigListeners();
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
        notifyRemoteConfigListeners();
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
    notifyRemoteConfigListeners();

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
