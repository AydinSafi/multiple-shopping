#!/usr/bin/env node
/**
 * Sepetlerim — Live Public Store Health Check
 *
 * 1. Validates remote-config/adapters.json schema & required keys for all 6 built-in stores.
 * 2. Performs non-authenticated read-only GET checks (5s timeout) against public endpoints.
 *    Note: Raw Node.js fetch receiving HTTP 403/429 is flagged as "⚠️ WAF" (expected for
 *    bot-protected storefronts outside a real WebView session) rather than a broken adapter.
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ADAPTERS_PATH = resolve(__dirname, '..', 'remote-config', 'adapters.json');
const TIMEOUT_MS = 5000;

const REQUIRED_STORES = [
  'trendyol',
  'trendyolmilla',
  'hepsiburada',
  'gratis',
  'watsons',
  'amazon',
];

const REQUIRED_SELECTOR_KEYS = [
  'cartRowSelectors',
  'removeButtonSelectors',
  'addToCartSelectors',
  'promoHideSelectors',
];

function validateAdaptersJson() {
  let raw;
  try {
    raw = readFileSync(ADAPTERS_PATH, 'utf8');
  } catch (err) {
    console.error(`❌ remote-config/adapters.json okunamadı: ${err.message}`);
    return null;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    console.error(`❌ remote-config/adapters.json geçersiz JSON: ${err.message}`);
    return null;
  }

  const errors = [];
  if (parsed.schemaVersion !== 1) errors.push('schemaVersion !== 1');
  if (typeof parsed.version !== 'string' || !parsed.version.trim()) errors.push('version eksik');
  if (typeof parsed.updatedAt !== 'string' || !parsed.updatedAt.trim()) errors.push('updatedAt eksik');
  if (!parsed.stores || typeof parsed.stores !== 'object') {
    errors.push('stores nesnesi eksik');
  } else {
    for (const storeId of REQUIRED_STORES) {
      const storeCfg = parsed.stores[storeId];
      if (!storeCfg || typeof storeCfg !== 'object') {
        errors.push(`stores.${storeId} eksik`);
        continue;
      }
      for (const key of REQUIRED_SELECTOR_KEYS) {
        if (!Array.isArray(storeCfg[key]) || storeCfg[key].length === 0) {
          errors.push(`stores.${storeId}.${key} boş veya dizi değil`);
        }
      }
    }
  }

  if (errors.length > 0) {
    console.error('❌ remote-config/adapters.json doğrulama hataları:');
    for (const e of errors) console.error(`   - ${e}`);
    return null;
  }

  console.log(
    `✅ remote-config/adapters.json geçerli (v${parsed.version}, ${REQUIRED_STORES.length} yerleşik mağaza)`
  );
  return parsed;
}

async function probeEndpoint({ store, label, url, expectJson = false }) {
  const controller = new AbortController();
  const startedAt = Date.now();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const resp = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: expectJson ? 'application/json' : 'text/html,application/xhtml+xml',
        'Accept-Language': 'tr-TR,tr;q=0.9',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
      },
    });
    const elapsedMs = Date.now() - startedAt;
    const status = resp.status;

    if (status === 403 || status === 429 || status === 503) {
      return {
        store,
        label,
        icon: '⚠️',
        statusText: `WAF (${status})`,
        detail: 'Ham Node.js isteği WAF tarafından engellendi (adaptör bozuk değil)',
        elapsedMs,
        hardFail: false,
      };
    }

    if (status >= 500) {
      return {
        store,
        label,
        icon: '❌',
        statusText: `HTTP ${status}`,
        detail: 'Sunucu hatası',
        elapsedMs,
        hardFail: true,
      };
    }

    if (expectJson) {
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/json')) {
        return {
          store,
          label,
          icon: '✅',
          statusText: `HTTP ${status}`,
          detail: 'JSON API yanıt verdi',
          elapsedMs,
          hardFail: false,
        };
      }
      return {
        store,
        label,
        icon: '⚠️',
        statusText: `HTTP ${status}`,
        detail: `Beklenmeyen içerik tipi (${contentType || 'bilinmiyor'})`,
        elapsedMs,
        hardFail: false,
      };
    }

    return {
      store,
      label,
      icon: status >= 200 && status < 400 ? '✅' : '⚠️',
      statusText: `HTTP ${status}`,
      detail: status >= 200 && status < 400 ? 'Erişilebilir' : 'Beklenmeyen durum kodu',
      elapsedMs,
      hardFail: false,
    };
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    const isTimeout = err && err.name === 'AbortError';
    return {
      store,
      label,
      icon: '❌',
      statusText: isTimeout ? 'Zaman Aşımı' : 'Ağ Hatası',
      detail: isTimeout ? `${TIMEOUT_MS}ms içinde yanıt yok` : String(err?.message || err),
      elapsedMs,
      hardFail: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

function pad(str, len) {
  const s = String(str);
  return s.length >= len ? s : s + ' '.repeat(len - s.length);
}

async function main() {
  console.log('\n🔍 Sepetlerim — Mağaza Sağlık Kontrolü\n');
  const config = validateAdaptersJson();
  if (!config) {
    process.exit(1);
  }

  const tyDetailBase = config.stores.trendyol.productDetailApiUrl;
  const tmDetailBase = config.stores.trendyolmilla.productDetailApiUrl;

  const targets = [
    {
      store: 'Trendyol',
      label: 'product-detail/content (ch=1)',
      url: `${tyDetailBase}?contentId=35957322&channelId=1`,
      expectJson: true,
    },
    {
      store: 'TrendyolMilla',
      label: 'product-detail/content (ch=8)',
      url: `${tmDetailBase}?contentId=35957322&channelId=8`,
      expectJson: true,
    },
    {
      store: 'Watsons',
      label: 'OCC products API',
      url: 'https://api.watsons.com.tr/api/v2/wtctr-spa/products/search?fields=BASIC&pageSize=1&lang=tr_TR&curr=TRY',
      expectJson: true,
    },
    {
      store: 'Hepsiburada',
      label: 'Ana sayfa erişimi',
      url: 'https://www.hepsiburada.com/',
      expectJson: false,
    },
    {
      store: 'Gratis',
      label: 'Ana sayfa erişimi',
      url: 'https://www.gratis.com/',
      expectJson: false,
    },
    {
      store: 'Amazon TR',
      label: 'Ana sayfa erişimi',
      url: 'https://www.amazon.com.tr/',
      expectJson: false,
    },
  ];

  const results = await Promise.all(targets.map((t) => probeEndpoint(t)));

  console.log('');
  console.log(
    `${pad('Durum', 8)}${pad('Mağaza', 16)}${pad('Kontrol', 32)}${pad('Yanıt', 14)}${pad('Süre', 9)}Not`
  );
  console.log('-'.repeat(110));

  for (const r of results) {
    console.log(
      `${pad(r.icon, 7)} ${pad(r.store, 16)}${pad(r.label, 32)}${pad(r.statusText, 14)}${pad(`${r.elapsedMs}ms`, 9)}${r.detail}`
    );
  }

  console.log(
    '\nNot: ⚠️ WAF (403/429) sonucu ham Node.js fetch isteklerinde normaldir; uygulama içi WebView oturumunu etkilemez.\n'
  );

  const hardFailures = results.filter((r) => r.hardFail);
  if (hardFailures.length > 0) {
    console.error(`❌ ${hardFailures.length} uç noktada erişim/sunucu hatası tespit edildi.`);
    process.exit(1);
  }
}

main();
