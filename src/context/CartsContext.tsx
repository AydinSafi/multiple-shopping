import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { CartRepository } from '../storage/cartRepository';
import { asyncStorageDriver } from '../storage/storageDriver';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type NewCartItemInput,
  type SavedCart,
  type StoreId,
} from '../types/cart';

interface CartsContextValue {
  carts: SavedCart[];
  settings: AppSettings;
  loading: boolean;
  refresh: () => Promise<void>;
  createCart: (input: {
    name: string;
    store: StoreId;
    emoji?: string;
    notes?: string;
    items?: NewCartItemInput[];
  }) => Promise<SavedCart>;
  renameCart: (id: string, name: string, emoji?: string) => Promise<SavedCart | null>;
  togglePinCart: (id: string) => Promise<SavedCart | null>;
  replaceCartItems: (id: string, items: NewCartItemInput[]) => Promise<SavedCart | null>;
  deleteCart: (id: string) => Promise<void>;
  duplicateCart: (id: string) => Promise<SavedCart | null>;
  addItemToCart: (cartId: string, item: NewCartItemInput) => Promise<SavedCart | null>;
  addItemsToCart: (cartId: string, items: NewCartItemInput[]) => Promise<SavedCart | null>;
  updateItemQuantity: (
    cartId: string,
    itemId: string,
    quantity: number
  ) => Promise<SavedCart | null>;
  removeItem: (cartId: string, itemId: string) => Promise<SavedCart | null>;
  markCartSynced: (cartId: string) => Promise<SavedCart | null>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
  exportBackupJson: () => Promise<string>;
  importBackupJson: (raw: string) => Promise<{ importedCount: number }>;
  pendingSharedUrl: string | null;
  setPendingSharedUrl: (url: string | null) => void;
}

const CartsContext = createContext<CartsContextValue | null>(null);

const defaultRepository = new CartRepository(asyncStorageDriver);

export function CartsProvider({ children }: { children: React.ReactNode }) {
  const [carts, setCarts] = useState<SavedCart[]>([]);
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_APP_SETTINGS });
  const [loading, setLoading] = useState(true);
  const [pendingSharedUrl, setPendingSharedUrl] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [nextCarts, nextSettings] = await Promise.all([
      defaultRepository.listCarts(),
      defaultRepository.getSettings(),
    ]);
    setCarts(nextCarts);
    setSettings(nextSettings);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [nextCarts, nextSettings] = await Promise.all([
          defaultRepository.listCarts(),
          defaultRepository.getSettings(),
        ]);
        if (active) {
          setCarts(nextCarts);
          setSettings(nextSettings);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const createCart = useCallback(
    async (input: {
      name: string;
      store: StoreId;
      emoji?: string;
      notes?: string;
      items?: NewCartItemInput[];
    }) => {
      const created = await defaultRepository.createCart(input);
      setCarts(await defaultRepository.listCarts());
      return created;
    },
    []
  );

  const renameCart = useCallback(async (id: string, name: string, emoji?: string) => {
    const updated = await defaultRepository.renameCart(id, name, emoji);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const togglePinCart = useCallback(async (id: string) => {
    const updated = await defaultRepository.togglePinCart(id);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const replaceCartItems = useCallback(async (id: string, items: NewCartItemInput[]) => {
    const updated = await defaultRepository.replaceCartItems(id, items);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const deleteCart = useCallback(async (id: string) => {
    await defaultRepository.deleteCart(id);
    setCarts(await defaultRepository.listCarts());
  }, []);

  const duplicateCart = useCallback(async (id: string) => {
    const copy = await defaultRepository.duplicateCart(id);
    setCarts(await defaultRepository.listCarts());
    return copy;
  }, []);

  const addItemToCart = useCallback(async (cartId: string, item: NewCartItemInput) => {
    const updated = await defaultRepository.addItemToCart(cartId, item);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const addItemsToCart = useCallback(async (cartId: string, items: NewCartItemInput[]) => {
    const updated = await defaultRepository.addItemsToCart(cartId, items);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const updateItemQuantity = useCallback(
    async (cartId: string, itemId: string, quantity: number) => {
      const updated = await defaultRepository.updateItemQuantity(cartId, itemId, quantity);
      setCarts(await defaultRepository.listCarts());
      return updated;
    },
    []
  );

  const removeItem = useCallback(async (cartId: string, itemId: string) => {
    const updated = await defaultRepository.removeItem(cartId, itemId);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const markCartSynced = useCallback(async (cartId: string) => {
    const updated = await defaultRepository.markCartSynced(cartId);
    setCarts(await defaultRepository.listCarts());
    return updated;
  }, []);

  const updateSettings = useCallback(async (partial: Partial<AppSettings>) => {
    const next = await defaultRepository.updateSettings(partial);
    setSettings(next);
    return next;
  }, []);

  const exportBackupJson = useCallback(() => defaultRepository.exportBackupJson(), []);

  const importBackupJson = useCallback(async (raw: string) => {
    const result = await defaultRepository.importBackupJson(raw);
    setCarts(await defaultRepository.listCarts());
    return result;
  }, []);

  const value = useMemo<CartsContextValue>(
    () => ({
      carts,
      settings,
      loading,
      refresh,
      createCart,
      renameCart,
      togglePinCart,
      replaceCartItems,
      deleteCart,
      duplicateCart,
      addItemToCart,
      addItemsToCart,
      updateItemQuantity,
      removeItem,
      markCartSynced,
      updateSettings,
      exportBackupJson,
      importBackupJson,
      pendingSharedUrl,
      setPendingSharedUrl,
    }),
    [
      carts,
      settings,
      loading,
      refresh,
      createCart,
      renameCart,
      togglePinCart,
      replaceCartItems,
      deleteCart,
      duplicateCart,
      addItemToCart,
      addItemsToCart,
      updateItemQuantity,
      removeItem,
      markCartSynced,
      updateSettings,
      exportBackupJson,
      importBackupJson,
      pendingSharedUrl,
    ]
  );

  return <CartsContext.Provider value={value}>{children}</CartsContext.Provider>;
}

export function useCarts(): CartsContextValue {
  const ctx = useContext(CartsContext);
  if (!ctx) {
    throw new Error('useCarts must be used inside CartsProvider');
  }
  return ctx;
}
