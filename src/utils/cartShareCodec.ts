import { isValidStoreId } from '../storage/cartRepository';
import { getDynamicStoreConfig } from '../stores/remoteConfig';
import { parseProductUrl } from '../stores/urlParser';
import type { NewCartItemInput, SavedCart, StoreId } from '../types/cart';
import { formatCurrencyTRY, getCartEstimatedTotal } from './format';

export const SHARED_CART_TOKEN_PREFIX = 'SPT2:';
export const LEGACY_SHARED_CART_TOKEN_PREFIX = 'SPT1:';
export const SHARED_CART_DEEP_LINK_BASE = 'multipleshopping://import?c=';
export const SHARED_CART_WEB_LINK_BASE = 'https://aydinsafi.github.io/multiple-shopping/#';
const MAX_SHARED_ITEMS = 100;
const MAX_CART_NAME_LENGTH = 80;
const MAX_ITEM_TITLE_LENGTH = 140;
const MAX_V2_ITEM_TITLE_LENGTH = 45;
const MAX_ITEM_QUANTITY = 99;
const AMAZON_ASIN_RE = /^[A-Z0-9]{10}$/i;
const TRENDYOL_PRODUCT_ID_RE = /-p-(\d+)(?:\/|$)/i;
const HEPSIBURADA_PRODUCT_ID_RE = /-(p|pm)-([A-Za-z0-9]+)(?:\/|$)/i;
const COMPACT_TRENDYOL_RE = /^p:(\d{1,20})(?:\?([\s\S]*))?$/;
const COMPACT_HEPSIBURADA_RE = /^(p|pm):([A-Za-z0-9]{1,64})(?:\?([\s\S]*))?$/i;

const STORE_TO_SHORT_CODE: Record<string, string> = {
  trendyol: 'ty',
  trendyolmilla: 'tm',
  hepsiburada: 'hb',
  gratis: 'gr',
  watsons: 'wt',
  amazon: 'az',
};

const SHORT_CODE_TO_STORE: Record<string, StoreId> = {
  ty: 'trendyol',
  tm: 'trendyolmilla',
  hb: 'hepsiburada',
  gr: 'gratis',
  wt: 'watsons',
  az: 'amazon',
};

const STORE_CANONICAL_ORIGINS: Record<string, string> = {
  trendyol: 'https://www.trendyol.com',
  trendyolmilla: 'https://www.trendyol-milla.com',
  hepsiburada: 'https://www.hepsiburada.com',
  gratis: 'https://www.gratis.com',
  watsons: 'https://www.watsons.com.tr',
  amazon: 'https://www.amazon.com.tr',
};

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL_LOOKUP: Record<string, number> = (() => {
  const map: Record<string, number> = {};
  for (let i = 0; i < BASE64URL_ALPHABET.length; i += 1) {
    map[BASE64URL_ALPHABET[i]] = i;
  }
  return map;
})();

const BUILTIN_STORE_DISPLAY_NAMES: Record<string, string> = {
  trendyol: 'Trendyol',
  trendyolmilla: 'TrendyolMilla',
  hepsiburada: 'Hepsiburada',
  gratis: 'Gratis',
  watsons: 'Watsons',
  amazon: 'Amazon',
};

export interface DecodedSharedCart {
  name: string;
  store: StoreId;
  emoji?: string;
  items: NewCartItemInput[];
}

function utf8Encode(input: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        const cp = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i += 1;
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
      } else {
        bytes.push(0xef, 0xbf, 0xbd);
      }
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

function utf8Decode(bytes: Uint8Array): string | null {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0) {
      if (i + 1 >= bytes.length) return null;
      const b1 = bytes[++i];
      if ((b1 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
      if (cp < 0x80) return null;
      out += String.fromCharCode(cp);
    } else if ((b0 & 0xf0) === 0xe0) {
      if (i + 2 >= bytes.length) return null;
      const b1 = bytes[++i];
      const b2 = bytes[++i];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) return null;
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) return null;
      out += String.fromCharCode(cp);
    } else if ((b0 & 0xf8) === 0xf0) {
      if (i + 3 >= bytes.length) return null;
      const b1 = bytes[++i];
      const b2 = bytes[++i];
      const b3 = bytes[++i];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) {
        return null;
      }
      const cp =
        ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      if (cp < 0x10000 || cp > 0x10ffff) return null;
      const offset = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (offset >> 10), 0xdc00 + (offset & 0x3ff));
    } else {
      return null;
    }
  }
  return out;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;

    const triple = (b0 << 16) | (b1 << 8) | b2;
    result += BASE64URL_ALPHABET[(triple >> 18) & 0x3f];
    result += BASE64URL_ALPHABET[(triple >> 12) & 0x3f];
    if (hasB1) {
      result += BASE64URL_ALPHABET[(triple >> 6) & 0x3f];
    }
    if (hasB2) {
      result += BASE64URL_ALPHABET[triple & 0x3f];
    }
  }
  return result;
}

function base64UrlDecode(input: string): Uint8Array | null {
  const cleaned = input.replace(/=+$/, '');
  if (cleaned.length === 0 || cleaned.length % 4 === 1) {
    return null;
  }

  const outputLength = Math.floor((cleaned.length * 3) / 4);
  const bytes = new Uint8Array(outputLength);
  let byteIndex = 0;

  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = BASE64URL_LOOKUP[cleaned[i]];
    const c1 = BASE64URL_LOOKUP[cleaned[i + 1]];
    const hasC2 = i + 2 < cleaned.length;
    const hasC3 = i + 3 < cleaned.length;
    const c2 = hasC2 ? BASE64URL_LOOKUP[cleaned[i + 2]] : 0;
    const c3 = hasC3 ? BASE64URL_LOOKUP[cleaned[i + 3]] : 0;

    if (c0 === undefined || c1 === undefined || c2 === undefined || c3 === undefined) {
      return null;
    }

    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    bytes[byteIndex++] = (triple >> 16) & 0xff;
    if (hasC2 && byteIndex < outputLength) {
      bytes[byteIndex++] = (triple >> 8) & 0xff;
    }
    if (hasC3 && byteIndex < outputLength) {
      bytes[byteIndex++] = triple & 0xff;
    }
  }

  return bytes;
}

function truncateText(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
}

function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return trimmed;
  } catch {
    return null;
  }
}

function clampQuantity(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1;
  return Math.min(MAX_ITEM_QUANTITY, Math.max(1, Math.floor(raw)));
}

function resolveStoreDisplayName(store: StoreId, override?: string): string {
  if (override && override.trim().length > 0) return override.trim();
  if (BUILTIN_STORE_DISPLAY_NAMES[store]) return BUILTIN_STORE_DISPLAY_NAMES[store];
  const dynamic = getDynamicStoreConfig(store);
  if (dynamic?.displayName) return dynamic.displayName;
  return store.charAt(0).toUpperCase() + store.slice(1);
}

function formatTRYPriceText(amount: number): string {
  try {
    const formatted = new Intl.NumberFormat('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
    return `${formatted} TL`;
  } catch {
    return `${amount.toFixed(2).replace('.', ',')} TL`;
  }
}

function isHostOnDomain(hostname: string, domain: string): boolean {
  const host = hostname.toLowerCase();
  return host === domain || host.endsWith(`.${domain}`);
}

function compactItemUrl(
  store: StoreId,
  productUrl: string,
  productId?: string | null,
  merchantId?: string | null
): string {
  if (store === 'amazon') {
    const trimmedId = productId?.trim();
    if (trimmedId && AMAZON_ASIN_RE.test(trimmedId)) {
      return trimmedId.toUpperCase();
    }
    const parsedId = parseProductUrl(productUrl)?.productId;
    if (parsedId && AMAZON_ASIN_RE.test(parsedId)) {
      return parsedId.toUpperCase();
    }
  }

  if (store === 'trendyol' || store === 'trendyolmilla') {
    try {
      const parsed = new URL(productUrl);
      const expectedDomain = store === 'trendyolmilla' ? 'trendyol-milla.com' : 'trendyol.com';
      if (isHostOnDomain(parsed.hostname, expectedDomain)) {
        const match = parsed.pathname.match(TRENDYOL_PRODUCT_ID_RE);
        if (match && match[1]) {
          const compactParams = new URLSearchParams();
          const urlMerchantId = parsed.searchParams.get('merchantId')?.trim();
          const normalizedTupleMerchant = merchantId?.trim() || '';
          if (urlMerchantId && urlMerchantId !== normalizedTupleMerchant) {
            compactParams.set('m', urlMerchantId);
          }
          const itemNumber = parsed.searchParams.get('itemNumber')?.trim();
          if (itemNumber) {
            compactParams.set('i', itemNumber);
          }
          const boutiqueId = parsed.searchParams.get('boutiqueId')?.trim();
          if (boutiqueId && boutiqueId !== '61') {
            compactParams.set('b', boutiqueId);
          }
          const filterOverPrice = parsed.searchParams.get('filterOverPriceListings')?.trim();
          if (filterOverPrice) {
            compactParams.set('f', filterOverPrice);
          }
          const qs = compactParams.toString();
          return qs ? `p:${match[1]}?${qs}` : `p:${match[1]}`;
        }
      }
    } catch {
      // Fall through to origin stripping / raw URL
    }
  }

  if (store === 'hepsiburada') {
    try {
      const parsed = new URL(productUrl);
      if (isHostOnDomain(parsed.hostname, 'hepsiburada.com')) {
        const match = parsed.pathname.match(HEPSIBURADA_PRODUCT_ID_RE);
        if (match && match[1] && match[2]) {
          const prefix = match[1].toLowerCase();
          const sku = match[2];
          const compactParams = new URLSearchParams();
          const urlMagaza = parsed.searchParams.get('magaza')?.trim();
          const normalizedTupleMerchant = merchantId?.trim() || '';
          if (urlMagaza && urlMagaza !== normalizedTupleMerchant) {
            compactParams.set('m', urlMagaza);
          }
          const ozellik = parsed.searchParams.get('ozellik')?.trim();
          if (ozellik) {
            compactParams.set('o', ozellik);
          }
          const qs = compactParams.toString();
          return qs ? `${prefix}:${sku}?${qs}` : `${prefix}:${sku}`;
        }
      }
    } catch {
      // Fall through to origin stripping / raw URL
    }
  }

  const canonicalOrigin = STORE_CANONICAL_ORIGINS[store];
  if (canonicalOrigin && productUrl.toLowerCase().startsWith(`${canonicalOrigin}/`)) {
    const pathAndQuery = productUrl.slice(canonicalOrigin.length);
    if (pathAndQuery.startsWith('/') && !pathAndQuery.startsWith('//')) {
      return pathAndQuery;
    }
  }

  return productUrl;
}

function expandItemUrl(
  store: StoreId,
  rawCompactUrl: unknown,
  merchantId?: string | null
): string | null {
  if (typeof rawCompactUrl !== 'string') return null;
  const trimmed = rawCompactUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  if (store === 'amazon' && AMAZON_ASIN_RE.test(trimmed)) {
    return `https://www.amazon.com.tr/dp/${trimmed.toUpperCase()}`;
  }

  if (store === 'trendyol' || store === 'trendyolmilla') {
    const match = trimmed.match(COMPACT_TRENDYOL_RE);
    if (match && match[1]) {
      const canonicalOrigin = STORE_CANONICAL_ORIGINS[store];
      const expandedParams = new URLSearchParams();
      const rawParams = match[2] ? new URLSearchParams(match[2]) : null;

      const resolvedMerchantId =
        rawParams?.get('m')?.trim() ||
        rawParams?.get('merchantId')?.trim() ||
        merchantId?.trim() ||
        '';
      if (resolvedMerchantId) {
        expandedParams.set('merchantId', resolvedMerchantId);
      }
      const itemNumber =
        rawParams?.get('i')?.trim() || rawParams?.get('itemNumber')?.trim() || '';
      if (itemNumber) {
        expandedParams.set('itemNumber', itemNumber);
      }
      const boutiqueId =
        rawParams?.get('b')?.trim() || rawParams?.get('boutiqueId')?.trim() || '';
      if (boutiqueId) {
        expandedParams.set('boutiqueId', boutiqueId);
      }
      const filterOverPrice =
        rawParams?.get('f')?.trim() ||
        rawParams?.get('filterOverPriceListings')?.trim() ||
        '';
      if (filterOverPrice) {
        expandedParams.set('filterOverPriceListings', filterOverPrice);
      }

      const qs = expandedParams.toString();
      const candidate = sanitizeHttpUrl(
        `${canonicalOrigin}/x/x-p-${match[1]}${qs ? `?${qs}` : ''}`
      );
      if (!candidate) return null;
      try {
        if (new URL(candidate).origin !== canonicalOrigin) return null;
      } catch {
        return null;
      }
      return candidate;
    }
  }

  if (store === 'hepsiburada') {
    const match = trimmed.match(COMPACT_HEPSIBURADA_RE);
    if (match && match[1] && match[2]) {
      const canonicalOrigin = STORE_CANONICAL_ORIGINS.hepsiburada;
      const prefix = match[1].toLowerCase();
      const sku = match[2];
      const expandedParams = new URLSearchParams();
      const rawParams = match[3] ? new URLSearchParams(match[3]) : null;

      const resolvedMagaza =
        rawParams?.get('m')?.trim() ||
        rawParams?.get('magaza')?.trim() ||
        merchantId?.trim() ||
        '';
      if (resolvedMagaza) {
        expandedParams.set('magaza', resolvedMagaza);
      }
      const ozellik = rawParams?.get('o')?.trim() || rawParams?.get('ozellik')?.trim() || '';
      if (ozellik) {
        expandedParams.set('ozellik', ozellik);
      }

      const qs = expandedParams.toString();
      const candidate = sanitizeHttpUrl(
        `${canonicalOrigin}/urun-${prefix}-${sku}${qs ? `?${qs}` : ''}`
      );
      if (!candidate) return null;
      try {
        if (new URL(candidate).origin !== canonicalOrigin) return null;
      } catch {
        return null;
      }
      return candidate;
    }
  }

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    const canonicalOrigin = STORE_CANONICAL_ORIGINS[store];
    if (!canonicalOrigin) return null;
    const candidate = sanitizeHttpUrl(`${canonicalOrigin}${trimmed}`);
    if (!candidate) return null;
    try {
      if (new URL(candidate).origin !== canonicalOrigin) return null;
    } catch {
      return null;
    }
    return candidate;
  }

  return sanitizeHttpUrl(trimmed);
}

type CompactSharedItemV2 = (string | number | null)[];
type CompactSharedCartV2 = [string, string, string, CompactSharedItemV2[]];

export function encodeSharedCartToken(cart: SavedCart): string {
  const compactItems: CompactSharedItemV2[] = [];

  for (const item of cart.items.slice(0, MAX_SHARED_ITEMS)) {
    const productUrl = sanitizeHttpUrl(item.productUrl);
    if (!productUrl) continue;

    const merchantId = item.merchantId?.trim() || '';
    const compactUrl = compactItemUrl(cart.store, productUrl, item.productId, merchantId);
    const title = truncateText(item.title || 'Ürün', MAX_V2_ITEM_TITLE_LENGTH);
    const qty = clampQuantity(item.quantity);
    const priceValue =
      typeof item.priceValue === 'number' &&
      Number.isFinite(item.priceValue) &&
      item.priceValue > 0
        ? Math.round(item.priceValue * 100) / 100
        : 0;
    const variantLabel = item.variantLabel?.trim()
      ? truncateText(item.variantLabel, 60)
      : '';
    const allowDiff = item.allowDifferentMerchant === true ? 1 : 0;

    const tuple: CompactSharedItemV2 = [
      compactUrl,
      title,
      qty,
      priceValue,
      variantLabel,
      merchantId,
      allowDiff,
    ];

    if (tuple.length === 7 && tuple[6] === 0) tuple.pop();
    if (tuple.length === 6 && tuple[5] === '') tuple.pop();
    if (tuple.length === 5 && tuple[4] === '') tuple.pop();
    if (tuple.length === 4 && tuple[3] === 0) tuple.pop();
    if (tuple.length === 3 && tuple[2] === 1) tuple.pop();

    compactItems.push(tuple);
  }

  const storeCode = STORE_TO_SHORT_CODE[cart.store] ?? cart.store;
  const name = truncateText(cart.name || 'Paylaşılan Sepet', MAX_CART_NAME_LENGTH);
  const emoji = cart.emoji?.trim() || '';

  const payload: CompactSharedCartV2 = [storeCode, name, emoji, compactItems];
  const json = JSON.stringify(payload);
  const encoded = base64UrlEncode(utf8Encode(json));
  return `${SHARED_CART_TOKEN_PREFIX}${encoded}`;
}

export function buildSharedCartDeepLink(cart: SavedCart): string {
  return `${SHARED_CART_DEEP_LINK_BASE}${encodeSharedCartToken(cart)}`;
}

export function buildSharedCartWebLink(cart: SavedCart): string {
  return `${SHARED_CART_WEB_LINK_BASE}${encodeSharedCartToken(cart)}`;
}

export function buildSharedCartMessage(cart: SavedCart, storeDisplayName?: string): string {
  const emoji = cart.emoji?.trim() || '🛒';
  const storeLabel = resolveStoreDisplayName(cart.store, storeDisplayName);
  const lines: string[] = [`${emoji} ${cart.name} (${storeLabel})`];

  if (cart.items.length > 0) {
    lines.push('');
    for (const item of cart.items.slice(0, MAX_SHARED_ITEMS)) {
      const qty = clampQuantity(item.quantity);
      const qtyPrefix = qty > 1 ? `${qty}x ` : '';
      const title = truncateText(item.title || 'Ürün', 80);
      const priceStr =
        typeof item.priceValue === 'number' &&
        Number.isFinite(item.priceValue) &&
        item.priceValue > 0
          ? formatCurrencyTRY(item.priceValue * qty)
          : item.priceText?.trim() || null;
      lines.push(priceStr ? `• ${qtyPrefix}${title} — ${priceStr}` : `• ${qtyPrefix}${title}`);
    }
  }

  const { total, pricedItemCount } = getCartEstimatedTotal(cart.items);
  if (pricedItemCount > 0) {
    lines.push('');
    lines.push(`Tahmini Toplam: ${formatCurrencyTRY(total)}`);
  }

  lines.push('');
  lines.push("Sepetlerim'de tek tıkla aç:");
  lines.push(buildSharedCartWebLink(cart));

  return lines.join('\n');
}

export function extractSharedCartToken(rawText: string): string | null {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return null;
  }

  const match = rawText.match(/(SPT[12])(?:%3A|:)([A-Za-z0-9_-]{8,})/i);
  if (!match || !match[1] || !match[2]) {
    return null;
  }

  return `${match[1].toUpperCase()}:${match[2]}`;
}

function decodeV1Payload(parsed: unknown): DecodedSharedCart | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;

  if (obj.v !== 1) return null;
  if (!isValidStoreId(obj.s)) return null;
  if (typeof obj.n !== 'string') return null;
  if (!Array.isArray(obj.i)) return null;

  const store = obj.s;
  const name = truncateText(obj.n, MAX_CART_NAME_LENGTH) || 'Paylaşılan Sepet';
  const emoji =
    typeof obj.e === 'string' && obj.e.trim().length > 0 && obj.e.trim().length <= 16
      ? obj.e.trim()
      : undefined;

  const rawItems = obj.i.slice(0, MAX_SHARED_ITEMS);
  const items: NewCartItemInput[] = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') return null;
    const raw = entry as Record<string, unknown>;

    const productUrl = sanitizeHttpUrl(raw.u);
    if (!productUrl) return null;

    const title =
      typeof raw.t === 'string' && raw.t.trim().length > 0
        ? truncateText(raw.t, MAX_ITEM_TITLE_LENGTH)
        : 'Ürün';

    const priceValue =
      typeof raw.pv === 'number' && Number.isFinite(raw.pv) && raw.pv > 0 ? raw.pv : null;
    const priceText =
      typeof raw.pt === 'string' && raw.pt.trim().length > 0
        ? truncateText(raw.pt, 40)
        : priceValue !== null
          ? formatTRYPriceText(priceValue)
          : null;

    items.push({
      store,
      productUrl,
      productId: typeof raw.p === 'string' && raw.p.trim().length > 0 ? raw.p.trim() : null,
      title,
      quantity: clampQuantity(raw.q),
      variantLabel:
        typeof raw.vl === 'string' && raw.vl.trim().length > 0 ? truncateText(raw.vl, 60) : null,
      merchantId: typeof raw.m === 'string' && raw.m.trim().length > 0 ? raw.m.trim() : null,
      merchantName:
        typeof raw.mn === 'string' && raw.mn.trim().length > 0 ? truncateText(raw.mn, 60) : null,
      allowDifferentMerchant: raw.dm === 1 || raw.dm === true ? true : undefined,
      priceValue,
      priceText,
      imageUrl: sanitizeHttpUrl(raw.im),
    });
  }

  return {
    name,
    store,
    emoji,
    items,
  };
}

function decodeV2Payload(parsed: unknown): DecodedSharedCart | null {
  if (!Array.isArray(parsed) || parsed.length < 4) return null;
  const [rawStore, rawName, rawEmoji, rawItems] = parsed as unknown[];

  if (typeof rawStore !== 'string') return null;
  const resolvedStore = SHORT_CODE_TO_STORE[rawStore] ?? rawStore;
  if (!isValidStoreId(resolvedStore)) return null;

  if (typeof rawName !== 'string') return null;
  if (rawEmoji !== undefined && rawEmoji !== null && typeof rawEmoji !== 'string') return null;
  if (!Array.isArray(rawItems)) return null;

  const store = resolvedStore;
  const name = truncateText(rawName, MAX_CART_NAME_LENGTH) || 'Paylaşılan Sepet';
  const emoji =
    typeof rawEmoji === 'string' && rawEmoji.trim().length > 0 && rawEmoji.trim().length <= 16
      ? rawEmoji.trim()
      : undefined;

  const items: NewCartItemInput[] = [];
  for (const entry of rawItems.slice(0, MAX_SHARED_ITEMS)) {
    if (!Array.isArray(entry) || entry.length < 2) return null;
    const [rawUrl, rawTitle, rawQty, rawPrice, rawVariant, rawMerchantId, rawAllowDiff] = entry;

    const merchantId =
      typeof rawMerchantId === 'string' && rawMerchantId.trim().length > 0
        ? rawMerchantId.trim()
        : null;

    const productUrl = expandItemUrl(store, rawUrl, merchantId);
    if (!productUrl) return null;

    const title =
      typeof rawTitle === 'string' && rawTitle.trim().length > 0
        ? truncateText(rawTitle, MAX_ITEM_TITLE_LENGTH)
        : 'Ürün';

    const priceValue =
      typeof rawPrice === 'number' && Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : null;
    const priceText = priceValue !== null ? formatTRYPriceText(priceValue) : null;

    items.push({
      store,
      productUrl,
      productId: parseProductUrl(productUrl)?.productId ?? null,
      title,
      quantity: clampQuantity(rawQty),
      variantLabel:
        typeof rawVariant === 'string' && rawVariant.trim().length > 0
          ? truncateText(rawVariant, 60)
          : null,
      merchantId,
      merchantName: null,
      allowDifferentMerchant: rawAllowDiff === 1 || rawAllowDiff === true ? true : undefined,
      priceValue,
      priceText,
      imageUrl: null,
    });
  }

  return {
    name,
    store,
    emoji,
    items,
  };
}

export function decodeSharedCartInput(rawInput: string): DecodedSharedCart | null {
  const token = extractSharedCartToken(rawInput);
  if (!token) return null;

  const isV2 = token.startsWith(SHARED_CART_TOKEN_PREFIX);
  const isV1 = token.startsWith(LEGACY_SHARED_CART_TOKEN_PREFIX);
  if (!isV2 && !isV1) return null;

  const encodedPart = token.slice(
    isV2 ? SHARED_CART_TOKEN_PREFIX.length : LEGACY_SHARED_CART_TOKEN_PREFIX.length
  );
  const bytes = base64UrlDecode(encodedPart);
  if (!bytes) return null;

  const jsonString = utf8Decode(bytes);
  if (!jsonString) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    return null;
  }

  return isV2 ? decodeV2Payload(parsed) : decodeV1Payload(parsed);
}
