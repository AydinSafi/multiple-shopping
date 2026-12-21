import type { CartItem, SavedCart } from '../types/cart';
import { getStoreSelectorConfig } from './remoteConfig';
import { fetchProductMetadata, parsePriceText, parseProductUrl } from './urlParser';

export const PRICE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const DEFAULT_TIMEOUT_MS = 4000;
const DEFAULT_CONCURRENCY = 3;

export interface ItemLivePriceResult {
  priceValue?: number | null;
  priceText?: string | null;
  inStock?: boolean | null;
  merchantId?: string | null;
  merchantName?: string | null;
}

export type LivePriceResult = ItemLivePriceResult;

export interface FetchPriceOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface FetchCartPricesBatchOptions extends FetchPriceOptions {
  concurrency?: number;
}

export function isCartPriceStale(cart: SavedCart, now: number = Date.now()): boolean {
  if (cart.items.length === 0) return false;
  if (!cart.lastPriceCheckedAt) return true;
  const checkedMs = new Date(cart.lastPriceCheckedAt).getTime();
  if (Number.isNaN(checkedMs)) return true;
  return now - checkedMs >= PRICE_CACHE_TTL_MS;
}

function formatPriceTextTRY(value: number): string {
  return `${value.toFixed(2).replace('.', ',')} TL`;
}

function extractPriceFromNode(node: unknown): {
  priceValue: number | null;
  priceText: string | null;
} {
  if (!node || typeof node !== 'object') {
    return { priceValue: null, priceText: null };
  }
  const obj = node as Record<string, unknown>;
  const rawVal = obj.value;
  const rawText = typeof obj.text === 'string' && obj.text.trim() ? obj.text.trim() : null;
  const parsedVal =
    typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 0
      ? rawVal
      : parsePriceText(rawText);

  if (parsedVal !== null && Number.isFinite(parsedVal) && parsedVal > 0) {
    return {
      priceValue: parsedVal,
      priceText: rawText ?? formatPriceTextTRY(parsedVal),
    };
  }
  return { priceValue: null, priceText: rawText };
}

function extractTrendyolPrice(priceContainer: unknown): {
  priceValue: number | null;
  priceText: string | null;
} {
  if (!priceContainer || typeof priceContainer !== 'object') {
    return { priceValue: null, priceText: null };
  }
  const container = priceContainer as Record<string, unknown>;
  for (const key of ['sellingPrice', 'discountedPrice', 'originalPrice']) {
    const extracted = extractPriceFromNode(container[key]);
    if (extracted.priceValue !== null) {
      return extracted;
    }
  }
  return { priceValue: null, priceText: null };
}

function extractQueryParam(url: string, key: string): string | null {
  try {
    return new URL(url).searchParams.get(key);
  } catch {
    return null;
  }
}

async function fetchTrendyolLivePrice(
  item: CartItem,
  timeoutMs: number,
  fetchFn: typeof fetch,
  storeId: 'trendyol' | 'trendyolmilla' = 'trendyol',
  channelId = 1
): Promise<ItemLivePriceResult | null> {
  const productId = item.productId || item.productUrl.match(/-p-(\d+)/i)?.[1] || null;
  if (!productId) return null;

  const baseUrl = getStoreSelectorConfig(storeId).productDetailApiUrl;
  if (!baseUrl) return null;

  const itemNumber = extractQueryParam(item.productUrl, 'itemNumber');
  const query = `contentId=${encodeURIComponent(productId)}${
    itemNumber ? `&itemNumber=${encodeURIComponent(itemNumber)}` : ''
  }&channelId=${channelId}`;
  const url = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}${query}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!response.ok) return null;

    const json = (await response.json()) as Record<string, unknown>;
    const result = (
      json?.result && typeof json.result === 'object' ? json.result : json
    ) as Record<string, unknown>;
    if (!result || typeof result !== 'object') return null;

    const merchantListing =
      result.merchantListing && typeof result.merchantListing === 'object'
        ? (result.merchantListing as Record<string, unknown>)
        : null;

    let inStock: boolean | null = typeof result.inStock === 'boolean' ? result.inStock : null;
    let priceValue: number | null = null;
    let priceText: string | null = null;

    const normalizedVariant = item.variantLabel?.trim().toLowerCase() || '';
    const variantsList = Array.isArray(merchantListing?.variants)
      ? (merchantListing.variants as Record<string, unknown>[])
      : [];
    let variantUnmatched = false;

    if (normalizedVariant && variantsList.length > 0) {
      const variantTokens = normalizedVariant
        .split(/[\/,|]/)
        .map((t) => t.trim())
        .filter(Boolean);
      const matchesExact = (v: Record<string, unknown>) => {
        if (!v || typeof v !== 'object') return false;
        const candidates = [v.value, v.attributeValue, v.variantValue, v.label];
        return candidates.some(
          (c) => typeof c === 'string' && c.trim().toLowerCase() === normalizedVariant
        );
      };
      const matchesToken = (v: Record<string, unknown>) => {
        if (!v || typeof v !== 'object') return false;
        const candidates = [v.value, v.attributeValue, v.variantValue, v.label];
        return candidates.some((c) => {
          if (typeof c !== 'string') return false;
          const normC = c.trim().toLowerCase();
          return normC.length > 0 && variantTokens.includes(normC);
        });
      };
      const exactMatch = variantsList.find(matchesExact);
      const tokenMatches = variantsList.filter(matchesToken);
      const matched =
        exactMatch ??
        tokenMatches.find((v) => v.inStock === false) ??
        tokenMatches[0];

      if (matched) {
        if (typeof matched.inStock === 'boolean') {
          inStock = matched.inStock;
        }
        const variantPrice = extractTrendyolPrice(matched.price);
        if (variantPrice.priceValue !== null) {
          priceValue = variantPrice.priceValue;
          priceText = variantPrice.priceText;
        }
      } else {
        variantUnmatched = true;
        inStock = null;
        priceValue = null;
        priceText = null;
      }
    }

    if (!variantUnmatched) {
      const winnerVariant =
        merchantListing?.winnerVariant && typeof merchantListing.winnerVariant === 'object'
          ? (merchantListing.winnerVariant as Record<string, unknown>)
          : null;

      if (inStock === null && typeof winnerVariant?.inStock === 'boolean') {
        inStock = winnerVariant.inStock;
      }

      if (priceValue === null) {
        const winnerPrice = extractTrendyolPrice(winnerVariant?.price);
        if (winnerPrice.priceValue !== null) {
          priceValue = winnerPrice.priceValue;
          priceText = winnerPrice.priceText;
        }
      }

      if (priceValue === null) {
        const topPrice = extractTrendyolPrice(result.price);
        if (topPrice.priceValue !== null) {
          priceValue = topPrice.priceValue;
          priceText = topPrice.priceText;
        }
      }
    }

    const merchantObj =
      merchantListing?.merchant && typeof merchantListing.merchant === 'object'
        ? (merchantListing.merchant as Record<string, unknown>)
        : result.merchant && typeof result.merchant === 'object'
          ? (result.merchant as Record<string, unknown>)
          : null;
    const merchantId =
      merchantObj &&
      (typeof merchantObj.id === 'number' || typeof merchantObj.id === 'string') &&
      String(merchantObj.id).trim().length > 0
        ? String(merchantObj.id).trim()
        : null;
    const merchantName =
      merchantObj && typeof merchantObj.name === 'string' && merchantObj.name.trim().length > 0
        ? merchantObj.name.trim()
        : null;

    if (priceValue === null && inStock === null && !merchantId && !merchantName) {
      return null;
    }

    return {
      priceValue,
      priceText,
      inStock,
      ...(merchantId ? { merchantId } : {}),
      ...(merchantName ? { merchantName } : {}),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWatsonsLivePrice(
  item: CartItem,
  timeoutMs: number,
  fetchFn: typeof fetch
): Promise<ItemLivePriceResult | null> {
  const productId = item.productId || item.productUrl.match(/\/p\/(?:BP_)?(\d+)/i)?.[1] || null;
  if (!productId) return null;

  const url = `https://api.watsons.com.tr/api/v2/wtctr-spa/products/${encodeURIComponent(
    productId
  )}?fields=FULL&lang=tr_TR&curr=TRY`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!response.ok) return null;

    const data = (await response.json()) as Record<string, unknown>;
    if (!data || typeof data !== 'object') return null;

    const priceObj =
      data.price && typeof data.price === 'object'
        ? (data.price as Record<string, unknown>)
        : null;
    const rawValue = priceObj?.value;
    const formattedValue =
      typeof priceObj?.formattedValue === 'string' && priceObj.formattedValue.trim()
        ? priceObj.formattedValue.trim()
        : null;
    const priceValue =
      typeof rawValue === 'number' && Number.isFinite(rawValue) && rawValue > 0
        ? rawValue
        : parsePriceText(formattedValue);
    const priceText = formattedValue ?? (priceValue !== null ? formatPriceTextTRY(priceValue) : null);

    const stockObj =
      data.stock && typeof data.stock === 'object'
        ? (data.stock as Record<string, unknown>)
        : null;
    const stockStatus = stockObj?.stockLevelStatus;
    const inStock =
      typeof stockStatus === 'string' && stockStatus.trim().length > 0
        ? stockStatus.trim().toLowerCase() !== 'outofstock'
        : null;

    if (priceValue === null && inStock === null) {
      return null;
    }

    return {
      priceValue,
      priceText,
      inStock,
      merchantName: 'Watsons',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchItemLivePrice(
  item: CartItem,
  options?: FetchPriceOptions
): Promise<ItemLivePriceResult | null> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchFn = options?.fetchImpl ?? fetch;

  try {
    if (item.store === 'trendyol') {
      return await fetchTrendyolLivePrice(item, timeoutMs, fetchFn, 'trendyol', 1);
    }

    if (item.store === 'trendyolmilla') {
      return await fetchTrendyolLivePrice(item, timeoutMs, fetchFn, 'trendyolmilla', 8);
    }

    if (item.store === 'watsons') {
      return await fetchWatsonsLivePrice(item, timeoutMs, fetchFn);
    }

    const parsed = parseProductUrl(item.productUrl);
    if (!parsed) return null;

    const meta = await fetchProductMetadata(parsed, timeoutMs, fetchFn);
    if (
      typeof meta.priceValue === 'number' &&
      Number.isFinite(meta.priceValue) &&
      meta.priceValue > 0
    ) {
      return {
        priceValue: meta.priceValue,
        priceText: meta.priceText ?? formatPriceTextTRY(meta.priceValue),
        inStock: null,
      };
    }

    return null;
  } catch {
    return null;
  }
}

export async function fetchCartPricesBatch(
  items: CartItem[],
  options?: FetchCartPricesBatchOptions
): Promise<Record<string, ItemLivePriceResult>> {
  const results: Record<string, ItemLivePriceResult> = {};
  if (items.length === 0) return results;

  const limit = Math.max(1, Math.min(options?.concurrency ?? DEFAULT_CONCURRENCY, items.length));
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      const item = items[idx];
      if (!item) continue;
      const res = await fetchItemLivePrice(item, {
        timeoutMs: options?.timeoutMs,
        fetchImpl: options?.fetchImpl,
      });
      if (res) {
        results[item.id] = res;
      }
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()));
  return results;
}
