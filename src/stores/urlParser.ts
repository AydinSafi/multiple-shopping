import type { StoreId } from '../types/cart';
import type { ExtractedCartItem, ParsedProductUrl } from './types';

const TRENDYOL_HOSTS = ['trendyol.com', 'www.trendyol.com', 'm.trendyol.com'];
const TRENDYOL_SHORT_HOSTS = ['ty.gl'];
const HEPSIBURADA_HOSTS = ['hepsiburada.com', 'www.hepsiburada.com', 'm.hepsiburada.com'];
const HEPSIBURADA_SHORT_HOSTS = ['app.hb.biz', 'hb.biz'];

function humanizeSlug(slug: string): string {
  const cleaned = slug
    .replace(/-p-[a-z0-9]+.*$/i, '')
    .replace(/-pm-[a-z0-9]+.*$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!cleaned) return 'Ürün';
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toLocaleUpperCase('tr-TR') + word.slice(1))
    .join(' ');
}

function getLastMeaningfulSegment(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

function detectStoreByHost(hostname: string): { store: StoreId; isShortLink: boolean } | null {
  const host = hostname.toLowerCase();
  if (TRENDYOL_SHORT_HOSTS.includes(host) || host.endsWith('.ty.gl')) {
    return { store: 'trendyol', isShortLink: true };
  }
  if (TRENDYOL_HOSTS.includes(host) || host.endsWith('.trendyol.com')) {
    return { store: 'trendyol', isShortLink: false };
  }
  if (HEPSIBURADA_SHORT_HOSTS.includes(host) || host.endsWith('.hb.biz')) {
    return { store: 'hepsiburada', isShortLink: true };
  }
  if (HEPSIBURADA_HOSTS.includes(host) || host.endsWith('.hepsiburada.com')) {
    return { store: 'hepsiburada', isShortLink: false };
  }
  return null;
}

export function extractUrlFromText(input: string): string | null {
  if (!input) return null;
  const match = input.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (!match) return null;
  return match[0].replace(/[),.;!?'"»]+$/, '');
}

export function parsePriceText(text?: string | null): number | null {
  if (!text) return null;
  const cleaned = text
    .replace(/\u00a0/g, ' ')
    .replace(/[^\d.,]/g, '')
    .trim();
  if (!cleaned) return null;

  let normalized = cleaned;
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // Turkish format: 1.249,90 -> 1249.90
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // US format: 1,249.90 -> 1249.90
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = cleaned.split(',');
    const fraction = parts[parts.length - 1];
    normalized =
      fraction.length <= 2
        ? `${parts.slice(0, -1).join('')}.${fraction}`
        : parts.join('');
  } else if (hasDot) {
    const parts = cleaned.split('.');
    const fraction = parts[parts.length - 1];
    // 1.249 -> 1249 (thousands separator), 124.90 -> 124.90
    if (parts.length > 2 || fraction.length === 3) {
      normalized = parts.join('');
    }
  }

  const value = Number.parseFloat(normalized);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

export function parseProductUrl(rawInput: string): ParsedProductUrl | null {
  const extracted = extractUrlFromText(rawInput.trim());
  if (!extracted) return null;

  let url: URL;
  try {
    url = new URL(extracted);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const detected = detectStoreByHost(url.hostname);
  if (!detected) return null;

  const { store, isShortLink } = detected;
  let productId: string | null = null;
  let merchantId: string | null = null;
  let derivedTitle = store === 'trendyol' ? 'Trendyol Ürünü' : 'Hepsiburada Ürünü';

  if (store === 'trendyol') {
    const match = url.pathname.match(/-p-(\d+)/i);
    productId = match ? match[1] : null;
    merchantId = url.searchParams.get('merchantId');
    if (match) {
      const segment = getLastMeaningfulSegment(url.pathname);
      derivedTitle = humanizeSlug(segment);
    } else if (isShortLink) {
      derivedTitle = 'Trendyol Ürünü (Kısa Link)';
    }
  } else {
    const match = url.pathname.match(/-(?:p|pm)-([A-Za-z0-9]+)/i);
    productId = match ? match[1].toUpperCase() : null;
    merchantId = url.searchParams.get('magaza');
    if (match) {
      const segment = getLastMeaningfulSegment(url.pathname);
      derivedTitle = humanizeSlug(segment);
    } else if (isShortLink) {
      derivedTitle = 'Hepsiburada Ürünü (Kısa Link)';
    }
  }

  // Keep useful merchant/variant params while dropping tracking parameters.
  const normalized = new URL(url.toString());
  normalized.hash = '';
  const allowedParams =
    store === 'trendyol'
      ? ['merchantId', 'boutiqueId', 'filterOverPriceListings']
      : ['magaza', 'ozellik'];
  const kept = new URLSearchParams();
  for (const key of allowedParams) {
    const value = url.searchParams.get(key);
    if (value) kept.set(key, value);
  }
  normalized.search = kept.toString();

  return {
    store,
    originalUrl: extracted,
    normalizedUrl: isShortLink ? extracted : normalized.toString(),
    productId,
    merchantId,
    derivedTitle,
    isShortLink,
  };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function extractMetaContent(html: string, property: string): string | null {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patternA = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const patternB = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
    'i'
  );
  const match = html.match(patternA) ?? html.match(patternB);
  return match ? decodeHtmlEntities(match[1].trim()) : null;
}

function extractImageFromJsonLd(raw: unknown): string | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
    if (trimmed.startsWith('//')) return `https:${trimmed}`;
    return undefined;
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const found = extractImageFromJsonLd(item);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return extractImageFromJsonLd(obj.contentUrl ?? obj.url ?? obj.src ?? obj.thumbnailUrl);
  }
  return undefined;
}

function extractJsonLdProduct(html: string): {
  title?: string;
  image?: string;
  price?: number | null;
} {
  const blocks = html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  for (const block of blocks) {
    try {
      const data = JSON.parse(block[1].trim());
      const candidates = Array.isArray(data)
        ? data
        : Array.isArray(data?.['@graph'])
          ? data['@graph']
          : [data];
      for (const node of candidates) {
        const type = node?.['@type'];
        if (type === 'Product' || (Array.isArray(type) && type.includes('Product'))) {
          const title = typeof node.name === 'string' ? node.name.trim() : undefined;
          const image = extractImageFromJsonLd(node.image);
          const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const rawPrice = offer?.price ?? offer?.lowPrice;
          const price =
            typeof rawPrice === 'number'
              ? rawPrice
              : typeof rawPrice === 'string'
                ? parsePriceText(rawPrice)
                : null;
          return { title, image, price };
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return {};
}

export async function fetchProductMetadata(
  parsed: ParsedProductUrl,
  timeoutMs = 6000
): Promise<Partial<ExtractedCartItem>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(parsed.originalUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    const finalUrl = response.url || parsed.normalizedUrl;
    const reparsed = parseProductUrl(finalUrl);
    const result: Partial<ExtractedCartItem> = {
      productUrl: reparsed?.normalizedUrl ?? finalUrl,
      productId: reparsed?.productId ?? parsed.productId,
      merchantId: reparsed?.merchantId ?? parsed.merchantId,
    };

    if (!response.ok) {
      if (reparsed?.derivedTitle) result.title = reparsed.derivedTitle;
      return result;
    }

    const html = await response.text();
    const jsonLd = extractJsonLdProduct(html);
    const ogTitle = extractMetaContent(html, 'og:title');
    const ogImage = extractMetaContent(html, 'og:image');
    const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const rawPriceMeta =
      extractMetaContent(html, 'product:price:amount') ??
      extractMetaContent(html, 'og:price:amount');

    const title =
      jsonLd.title ??
      ogTitle?.replace(/\s*[-|]\s*(Trendyol|Hepsiburada).*$/i, '').trim() ??
      (titleTagMatch
        ? decodeHtmlEntities(titleTagMatch[1])
            .replace(/\s*[-|]\s*(Trendyol|Hepsiburada).*$/i, '')
            .trim()
        : undefined) ??
      reparsed?.derivedTitle;

    if (title) result.title = title;
    if (jsonLd.image ?? ogImage) result.imageUrl = jsonLd.image ?? ogImage;

    const priceValue = jsonLd.price ?? parsePriceText(rawPriceMeta);
    if (typeof priceValue === 'number' && Number.isFinite(priceValue) && priceValue > 0) {
      result.priceValue = priceValue;
      result.priceText = `${priceValue.toFixed(2).replace('.', ',')} TL`;
    }

    return result;
  } catch {
    // Fail soft when WAF/network blocks metadata fetch.
    return {};
  } finally {
    clearTimeout(timeout);
  }
}
