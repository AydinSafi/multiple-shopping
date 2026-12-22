export interface ThemeColors {
  background: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  primary: string;
  primaryText: string;
  accent: string;
  accentSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
  trendyol: string;
  trendyolSoft: string;
  trendyolmilla: string;
  trendyolmillaSoft: string;
  hepsiburada: string;
  hepsiburadaSoft: string;
  gratis: string;
  gratisSoft: string;
  watsons: string;
  watsonsSoft: string;
  amazon: string;
  amazonSoft: string;
}

export const lightColors: ThemeColors = {
  background: '#F5F5F3',
  surface: '#FFFFFF',
  surfaceMuted: '#EFEFEA',
  border: '#E6E5DF',
  text: '#141413',
  textSecondary: '#575652',
  textMuted: '#8C8A84',
  primary: '#18181B',
  primaryText: '#FFFFFF',
  accent: '#F27A1A',
  accentSoft: '#FDF3EA',
  success: '#166534',
  successSoft: '#EAF5EE',
  warning: '#92400E',
  warningSoft: '#FEF3C7',
  danger: '#991B1B',
  dangerSoft: '#FDECEC',
  info: '#1E40AF',
  infoSoft: '#EBF2FE',
  trendyol: '#F27A1A',
  trendyolSoft: '#FDF3EA',
  trendyolmilla: '#BE123C',
  trendyolmillaSoft: '#FFF1F2',
  hepsiburada: '#FF6000',
  hepsiburadaSoft: '#FDF1E8',
  gratis: '#7B2D8E',
  gratisSoft: '#F5EDF8',
  watsons: '#009BA4',
  watsonsSoft: '#E8F6F7',
  amazon: '#232F3E',
  amazonSoft: '#EEF1F4',
};

export const darkColors: ThemeColors = {
  background: '#0F0F10',
  surface: '#1A1A1D',
  surfaceMuted: '#252529',
  border: '#2E2E34',
  text: '#F5F5F4',
  textSecondary: '#A8A8A3',
  textMuted: '#787872',
  primary: '#F5F5F4',
  primaryText: '#141413',
  accent: '#FB923C',
  accentSoft: '#2E1E12',
  success: '#4ADE80',
  successSoft: '#132A1C',
  warning: '#FBBF24',
  warningSoft: '#2E230E',
  danger: '#F87171',
  dangerSoft: '#2E1518',
  info: '#60A5FA',
  infoSoft: '#15233B',
  trendyol: '#FB923C',
  trendyolSoft: '#2E1E12',
  trendyolmilla: '#FB7185',
  trendyolmillaSoft: '#30141C',
  hepsiburada: '#FF7A29',
  hepsiburadaSoft: '#2E1B10',
  gratis: '#C084FC',
  gratisSoft: '#261733',
  watsons: '#2DD4BF',
  watsonsSoft: '#112A2A',
  amazon: '#CBD5E1',
  amazonSoft: '#1E2530',
};

export const colors = lightColors;

export function getStoreThemeColors(
  themeColors: ThemeColors,
  storeId: string,
  fallbackColor: string,
  fallbackBg: string,
  isDark: boolean
): { brandColor: string; brandBg: string } {
  switch (storeId) {
    case 'trendyol':
      return { brandColor: themeColors.trendyol, brandBg: themeColors.trendyolSoft };
    case 'trendyolmilla':
      return { brandColor: themeColors.trendyolmilla, brandBg: themeColors.trendyolmillaSoft };
    case 'hepsiburada':
      return { brandColor: themeColors.hepsiburada, brandBg: themeColors.hepsiburadaSoft };
    case 'gratis':
      return { brandColor: themeColors.gratis, brandBg: themeColors.gratisSoft };
    case 'watsons':
      return { brandColor: themeColors.watsons, brandBg: themeColors.watsonsSoft };
    case 'amazon':
      return { brandColor: themeColors.amazon, brandBg: themeColors.amazonSoft };
    default:
      return {
        brandColor: fallbackColor,
        brandBg: isDark ? themeColors.surfaceMuted : fallbackBg,
      };
  }
}

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
} as const;
