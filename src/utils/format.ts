import type { CartItem } from '../types/cart';

export function formatCurrencyTRY(amount: number): string {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: 'TRY',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    const fixed = amount.toFixed(2).replace('.', ',');
    return `${fixed} TL`;
  }
}

export function formatCompactTRY(amount: number): string {
  const isWhole = Math.abs(amount - Math.round(amount)) < 0.005;
  try {
    const formatted = new Intl.NumberFormat('tr-TR', {
      minimumFractionDigits: isWhole ? 0 : 2,
      maximumFractionDigits: isWhole ? 0 : 2,
    }).format(isWhole ? Math.round(amount) : amount);
    return `${formatted} TL`;
  } catch {
    const fixed = isWhole ? String(Math.round(amount)) : amount.toFixed(2).replace('.', ',');
    return `${fixed} TL`;
  }
}

export interface CartSavedPriceComparison {
  currentTotal: number;
  savedTotal: number;
  diff: number;
  outOfStockCount: number;
  hasBaseline: boolean;
}

export function getCartSavedPriceComparison(items: CartItem[]): CartSavedPriceComparison {
  let currentTotal = 0;
  let savedTotal = 0;
  let outOfStockCount = 0;
  let hasBaseline = false;

  for (const item of items) {
    if (item.inStock === false) {
      outOfStockCount += 1;
    }

    const qty = Math.max(1, item.quantity);
    const current =
      typeof item.priceValue === 'number' && Number.isFinite(item.priceValue) && item.priceValue > 0
        ? item.priceValue
        : null;
    const saved =
      typeof item.savedPriceValue === 'number' &&
      Number.isFinite(item.savedPriceValue) &&
      item.savedPriceValue > 0
        ? item.savedPriceValue
        : null;

    if (current !== null) {
      currentTotal += current * qty;
      if (saved !== null) {
        savedTotal += saved * qty;
        hasBaseline = true;
      } else {
        savedTotal += current * qty;
      }
    }
  }

  const diff = hasBaseline ? currentTotal - savedTotal : 0;

  return {
    currentTotal,
    savedTotal,
    diff,
    outOfStockCount,
    hasBaseline,
  };
}

export function getCartTotalQuantity(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + Math.max(1, item.quantity), 0);
}

export function getCartEstimatedTotal(items: CartItem[]): {
  total: number;
  pricedItemCount: number;
  totalItemCount: number;
} {
  let total = 0;
  let pricedItemCount = 0;
  for (const item of items) {
    if (typeof item.priceValue === 'number' && Number.isFinite(item.priceValue) && item.priceValue > 0) {
      total += item.priceValue * Math.max(1, item.quantity);
      pricedItemCount += 1;
    }
  }
  return {
    total,
    pricedItemCount,
    totalItemCount: items.length,
  };
}

export function formatRelativeDate(isoDate?: string): string {
  if (!isoDate) return '';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'az önce';
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} sa önce`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays} gün önce`;
  return date.toLocaleDateString('tr-TR');
}

export function hasMerchantChanged(item: CartItem): boolean {
  const origId = item.merchantId?.trim() ?? '';
  const currId = item.currentMerchantId?.trim() ?? '';
  if (origId && currId && origId !== currId) {
    return true;
  }

  const origName = item.merchantName?.trim() ?? '';
  const currName = item.currentMerchantName?.trim() ?? '';
  if (
    origName &&
    currName &&
    origName.toLocaleLowerCase('tr-TR') !== currName.toLocaleLowerCase('tr-TR')
  ) {
    return true;
  }

  return false;
}
