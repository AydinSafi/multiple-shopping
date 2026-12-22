import { CartRepository, type ItemPriceUpdate } from '../storage/cartRepository';
import type { KeyValueStorage } from '../storage/storageDriver';
import {
  fetchCartPricesBatch,
  type FetchCartPricesBatchOptions,
  type ItemLivePriceResult,
} from '../stores/priceChecker';
import type { CartItem, SavedCart } from '../types/cart';

export const PRICE_ALERT_STATE_STORAGE_KEY = 'multiple_shopping:price_alert_state:v1';
export const MIN_PRICE_DROP_TRY = 5;
export const MIN_PRICE_DROP_PERCENT = 1;

export interface ItemAlertHistoryEntry {
  lastNotifiedPrice?: number | null;
  lastNotifiedRestockAt?: string | null;
  wasOutOfStock?: boolean;
}

export interface PriceAlertState {
  lastCheckedAt: string | null;
  items: Record<string, ItemAlertHistoryEntry>;
}

export type PriceAlertType = 'price_drop' | 'back_in_stock';

export interface ItemPriceAlert {
  type: PriceAlertType;
  cartId: string;
  cartName: string;
  itemId: string;
  itemTitle: string;
  previousPrice?: number | null;
  newPrice?: number | null;
  dropAmount?: number;
  dropPercent?: number;
}

export interface PriceAlertNotificationPayload {
  cartId: string;
  cartName: string;
  title: string;
  body: string;
  data: {
    cartId: string;
  };
  alerts: ItemPriceAlert[];
}

export interface RunPriceAlertCheckOptions {
  repository: CartRepository;
  storage: KeyValueStorage;
  now?: Date;
  fetchBatch?: (
    items: CartItem[],
    options?: FetchCartPricesBatchOptions
  ) => Promise<Record<string, ItemLivePriceResult>>;
  fetchOptions?: FetchCartPricesBatchOptions;
}

export interface RunPriceAlertCheckResult {
  checkedAt: string;
  checkedCartsCount: number;
  checkedItemsCount: number;
  updatedItemsCount: number;
  alerts: ItemPriceAlert[];
  notifications: PriceAlertNotificationPayload[];
}

function emptyState(): PriceAlertState {
  return {
    lastCheckedAt: null,
    items: {},
  };
}

export async function readPriceAlertState(storage: KeyValueStorage): Promise<PriceAlertState> {
  const raw = await storage.getItem(PRICE_ALERT_STATE_STORAGE_KEY);
  if (!raw || !raw.trim()) return emptyState();
  try {
    const parsed = JSON.parse(raw) as Partial<PriceAlertState>;
    const lastCheckedAt =
      typeof parsed.lastCheckedAt === 'string' && parsed.lastCheckedAt.trim().length > 0
        ? parsed.lastCheckedAt
        : null;
    const rawItems =
      parsed.items && typeof parsed.items === 'object' && !Array.isArray(parsed.items)
        ? (parsed.items as Record<string, ItemAlertHistoryEntry>)
        : {};
    return {
      lastCheckedAt,
      items: { ...rawItems },
    };
  } catch {
    return emptyState();
  }
}

export async function writePriceAlertState(
  storage: KeyValueStorage,
  state: PriceAlertState
): Promise<void> {
  await storage.setItem(PRICE_ALERT_STATE_STORAGE_KEY, JSON.stringify(state));
}

export function isMeaningfulPriceDrop(previousPrice: number, newPrice: number): boolean {
  if (!Number.isFinite(previousPrice) || !Number.isFinite(newPrice)) return false;
  if (previousPrice <= 0 || newPrice <= 0) return false;
  if (newPrice >= previousPrice) return false;
  const dropAmount = previousPrice - newPrice;
  const dropPercent = (dropAmount / previousPrice) * 100;
  return dropAmount >= MIN_PRICE_DROP_TRY || dropPercent >= MIN_PRICE_DROP_PERCENT;
}

export function isLockedMerchantMismatch(
  item: CartItem,
  live: ItemLivePriceResult,
  globalAllowDifferentMerchant = false
): boolean {
  const allowDifferent =
    typeof item.allowDifferentMerchant === 'boolean'
      ? item.allowDifferentMerchant
      : globalAllowDifferentMerchant;
  if (allowDifferent) return false;

  const origMerchantId = item.merchantId?.trim() ?? '';
  const origMerchantName = item.merchantName?.trim() ?? '';
  const liveMerchantId = live.merchantId?.trim() ?? '';
  const liveMerchantName = live.merchantName?.trim() ?? '';

  const merchantIdDiffers = Boolean(
    origMerchantId && liveMerchantId && origMerchantId !== liveMerchantId
  );
  const merchantNameDiffers = Boolean(
    origMerchantName &&
      liveMerchantName &&
      origMerchantName.toLocaleLowerCase('tr-TR') !==
        liveMerchantName.toLocaleLowerCase('tr-TR')
  );

  return merchantIdDiffers || merchantNameDiffers;
}

function truncateTitle(title: string, maxLen = 42): string {
  const clean = title.trim().replace(/\s+/g, ' ');
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function formatTryAmount(value: number): string {
  const fixed = Number.isInteger(value) ? String(value) : value.toFixed(2).replace('.', ',');
  const [intPart, decPart] = fixed.split(',');
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decPart ? `${groupedInt},${decPart} TL` : `${groupedInt} TL`;
}

export function formatCartNotification(
  cart: Pick<SavedCart, 'id' | 'name'>,
  alerts: ItemPriceAlert[]
): PriceAlertNotificationPayload | null {
  if (alerts.length === 0) return null;

  const priceDrops = alerts.filter((a) => a.type === 'price_drop');
  const restocks = alerts.filter((a) => a.type === 'back_in_stock');

  let title: string;
  let body: string;

  if (alerts.length === 1) {
    const single = alerts[0];
    if (single.type === 'price_drop') {
      title = `Fiyat Düştü · ${cart.name}`;
      const prevStr =
        typeof single.previousPrice === 'number' ? formatTryAmount(single.previousPrice) : '';
      const nextStr = typeof single.newPrice === 'number' ? formatTryAmount(single.newPrice) : '';
      const pct =
        typeof single.dropPercent === 'number' && single.dropPercent >= 1
          ? ` (%${Math.round(single.dropPercent)} indirim)`
          : '';
      body = `${truncateTitle(single.itemTitle)}: ${prevStr} → ${nextStr}${pct}`;
    } else {
      title = `Tekrar Stokta · ${cart.name}`;
      const priceSuffix =
        typeof single.newPrice === 'number' && single.newPrice > 0
          ? ` (${formatTryAmount(single.newPrice)})`
          : '';
      body = `${truncateTitle(single.itemTitle)} yeniden satışta${priceSuffix}.`;
    }
  } else if (priceDrops.length > 0 && restocks.length === 0) {
    title = `${cart.name}: ${priceDrops.length} üründe indirim`;
    const preview = priceDrops
      .slice(0, 2)
      .map((a) => {
        const pct =
          typeof a.dropPercent === 'number' && a.dropPercent >= 1
            ? ` (-%${Math.round(a.dropPercent)})`
            : '';
        return `${truncateTitle(a.itemTitle, 28)}${pct}`;
      })
      .join(', ');
    const remaining = priceDrops.length - 2;
    body = remaining > 0 ? `${preview} ve ${remaining} ürün daha.` : preview;
  } else if (restocks.length > 0 && priceDrops.length === 0) {
    title = `${cart.name}: ${restocks.length} ürün tekrar stokta`;
    const preview = restocks
      .slice(0, 2)
      .map((a) => truncateTitle(a.itemTitle, 28))
      .join(', ');
    const remaining = restocks.length - 2;
    body = remaining > 0 ? `${preview} ve ${remaining} ürün daha.` : preview;
  } else {
    title = `${cart.name}: ${priceDrops.length} indirim, ${restocks.length} stokta`;
    const firstDrop = priceDrops[0];
    const firstRestock = restocks[0];
    const parts: string[] = [];
    if (firstDrop) {
      const pct =
        typeof firstDrop.dropPercent === 'number' && firstDrop.dropPercent >= 1
          ? ` (-%${Math.round(firstDrop.dropPercent)})`
          : '';
      parts.push(`${truncateTitle(firstDrop.itemTitle, 24)}${pct}`);
    }
    if (firstRestock) {
      parts.push(`${truncateTitle(firstRestock.itemTitle, 24)} stokta`);
    }
    const extraCount = alerts.length - parts.length;
    body =
      extraCount > 0 ? `${parts.join(', ')} ve ${extraCount} güncelleme daha.` : parts.join(', ');
  }

  return {
    cartId: cart.id,
    cartName: cart.name,
    title,
    body,
    data: { cartId: cart.id },
    alerts,
  };
}

export async function runPriceAlertCheck(
  options: RunPriceAlertCheckOptions
): Promise<RunPriceAlertCheckResult> {
  const { repository, storage, fetchOptions } = options;
  const fetchBatch = options.fetchBatch ?? fetchCartPricesBatch;
  const checkedAt = (options.now ?? new Date()).toISOString();

  const [carts, settings, prevState] = await Promise.all([
    repository.listCarts(),
    repository.getSettings(),
    readPriceAlertState(storage),
  ]);

  const nonEmptyCarts = carts.filter((c) => c.items.length > 0);
  const allItemIds = new Set<string>();
  for (const cart of nonEmptyCarts) {
    for (const item of cart.items) {
      allItemIds.add(item.id);
    }
  }

  // Prune history entries for items that no longer exist in any saved cart
  const nextItemsState: Record<string, ItemAlertHistoryEntry> = {};
  for (const [itemId, entry] of Object.entries(prevState.items)) {
    if (allItemIds.has(itemId)) {
      nextItemsState[itemId] = { ...entry };
    }
  }

  const allAlerts: ItemPriceAlert[] = [];
  const notifications: PriceAlertNotificationPayload[] = [];
  let checkedItemsCount = 0;
  let updatedItemsCount = 0;

  for (const cart of nonEmptyCarts) {
    checkedItemsCount += cart.items.length;
    const fetched = await fetchBatch(cart.items, fetchOptions);
    const updates: Record<string, ItemPriceUpdate> = {};
    const cartAlerts: ItemPriceAlert[] = [];

    for (const item of cart.items) {
      const live = fetched[item.id];
      if (!live) continue;

      updates[item.id] = {
        priceValue: live.priceValue,
        priceText: live.priceText,
        inStock: live.inStock,
        currentMerchantId: live.merchantId ?? null,
        currentMerchantName: live.merchantName ?? null,
        checkedAt,
      };

      if (isLockedMerchantMismatch(item, live, settings.allowDifferentMerchant)) {
        continue;
      }

      const prevEntry = nextItemsState[item.id] ?? {};
      const nextEntry: ItemAlertHistoryEntry = { ...prevEntry };

      // 1. Check price drop
      const prevPrice =
        typeof item.priceValue === 'number' && Number.isFinite(item.priceValue) && item.priceValue > 0
          ? item.priceValue
          : null;
      const newPrice =
        typeof live.priceValue === 'number' && Number.isFinite(live.priceValue) && live.priceValue > 0
          ? live.priceValue
          : null;

      if (prevPrice !== null && newPrice !== null && isMeaningfulPriceDrop(prevPrice, newPrice)) {
        const alreadyNotifiedSameOrLower =
          typeof prevEntry.lastNotifiedPrice === 'number' &&
          Number.isFinite(prevEntry.lastNotifiedPrice) &&
          newPrice >= prevEntry.lastNotifiedPrice;

        if (!alreadyNotifiedSameOrLower) {
          const dropAmount = prevPrice - newPrice;
          const dropPercent = (dropAmount / prevPrice) * 100;
          cartAlerts.push({
            type: 'price_drop',
            cartId: cart.id,
            cartName: cart.name,
            itemId: item.id,
            itemTitle: item.title,
            previousPrice: prevPrice,
            newPrice,
            dropAmount,
            dropPercent,
          });
          nextEntry.lastNotifiedPrice = newPrice;
        }
      }

      // 2. Check back in stock
      if (live.inStock === false) {
        nextEntry.wasOutOfStock = true;
      } else if (item.inStock === false && live.inStock === true) {
        const alreadyNotifiedThisRestock =
          Boolean(prevEntry.lastNotifiedRestockAt) && prevEntry.wasOutOfStock === false;
        if (!alreadyNotifiedThisRestock) {
          cartAlerts.push({
            type: 'back_in_stock',
            cartId: cart.id,
            cartName: cart.name,
            itemId: item.id,
            itemTitle: item.title,
            newPrice: newPrice ?? prevPrice,
          });
          nextEntry.lastNotifiedRestockAt = checkedAt;
          nextEntry.wasOutOfStock = false;
        }
      }

      if (
        nextEntry.lastNotifiedPrice !== undefined ||
        nextEntry.lastNotifiedRestockAt !== undefined ||
        nextEntry.wasOutOfStock !== undefined
      ) {
        nextItemsState[item.id] = nextEntry;
      }
    }

    const updateCount = Object.keys(updates).length;
    if (updateCount > 0) {
      updatedItemsCount += updateCount;
      await repository.applyCartPriceUpdates(cart.id, updates, checkedAt);
    }

    if (cartAlerts.length > 0) {
      allAlerts.push(...cartAlerts);
      const payload = formatCartNotification(cart, cartAlerts);
      if (payload) {
        notifications.push(payload);
      }
    }
  }

  await writePriceAlertState(storage, {
    lastCheckedAt: checkedAt,
    items: nextItemsState,
  });

  return {
    checkedAt,
    checkedCartsCount: nonEmptyCarts.length,
    checkedItemsCount,
    updatedItemsCount,
    alerts: allAlerts,
    notifications,
  };
}
