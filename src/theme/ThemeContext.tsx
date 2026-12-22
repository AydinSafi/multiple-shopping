import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { useCarts } from '../context/CartsContext';
import type { ThemeMode } from '../types/cart';
import { darkColors, lightColors, type ThemeColors } from './colors';

export interface ThemeContextValue {
  colors: ThemeColors;
  isDark: boolean;
  themeMode: ThemeMode;
}

const ThemeContext = createContext<ThemeContextValue>({
  colors: lightColors,
  isDark: false,
  themeMode: 'system',
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useCarts();
  const systemScheme = useColorScheme();
  const themeMode: ThemeMode = settings.themeMode ?? 'system';

  const value = useMemo<ThemeContextValue>(() => {
    const isDark =
      themeMode === 'dark' || (themeMode === 'system' && systemScheme === 'dark');
    return {
      colors: isDark ? darkColors : lightColors,
      isDark,
      themeMode,
    };
  }, [themeMode, systemScheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
