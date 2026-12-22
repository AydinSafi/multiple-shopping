import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useCarts } from '@/context/CartsContext';
import {
  disablePriceDropAlerts,
  enablePriceDropAlerts,
  getLastPriceAlertCheckAt,
  runPriceAlertCheckNow,
} from '@/notifications/backgroundPriceMonitor';
import {
  getRemoteConfigStatus,
  refreshRemoteAdapterConfig,
  type RemoteConfigStatus,
} from '@/stores/remoteConfig';
import type { PriceAlertIntervalHours, SyncReplaceMode, ThemeMode } from '@/types/cart';
import { radius, type ThemeColors } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';
import { decodeSharedCartInput } from '@/utils/cartShareCodec';

const INTERVAL_OPTIONS: PriceAlertIntervalHours[] = [6, 12, 24];

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { value: 'system', label: 'Sistem', icon: 'phone-portrait-outline' },
  { value: 'light', label: 'Açık', icon: 'sunny-outline' },
  { value: 'dark', label: 'Koyu', icon: 'moon-outline' },
];

function formatLastCheckedAt(iso: string | null): string {
  if (!iso) return 'Henüz kontrol edilmedi';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Henüz kontrol edilmedi';
  try {
    return date.toLocaleString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function formatConfigSource(source: RemoteConfigStatus['source']): string {
  switch (source) {
    case 'remote':
      return 'Uzaktan JSON';
    case 'cache':
      return 'Önbellek';
    default:
      return 'Yerleşik';
  }
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const {
    settings,
    updateSettings,
    exportBackupJson,
    importBackupJson,
    importSharedCart,
    carts,
    refresh,
  } = useCarts();
  const [showImportModal, setShowImportModal] = useState(false);
  const [backupInput, setBackupInput] = useState('');
  const [advancedExpanded, setAdvancedExpanded] = useState(false);
  const [configStatus, setConfigStatus] = useState<RemoteConfigStatus>(() =>
    getRemoteConfigStatus()
  );
  const [refreshingConfig, setRefreshingConfig] = useState(false);
  const [togglingAlerts, setTogglingAlerts] = useState(false);
  const [checkingPricesNow, setCheckingPricesNow] = useState(false);
  const [lastPriceCheckAt, setLastPriceCheckAt] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getLastPriceAlertCheckAt().then((ts) => {
      if (active) setLastPriceCheckAt(ts);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleTogglePriceDropAlerts = async (nextEnabled: boolean) => {
    if (togglingAlerts) return;
    setTogglingAlerts(true);
    try {
      if (!nextEnabled) {
        await disablePriceDropAlerts();
        await updateSettings({ priceDropAlertsEnabled: false });
        return;
      }

      const result = await enablePriceDropAlerts(settings.priceAlertIntervalHours);
      if (!result.granted) {
        await updateSettings({ priceDropAlertsEnabled: false });
        Alert.alert(
          'Bildirim İzni Gerekli',
          'Fiyat düşüşü ve stok bildirimleri için cihaz ayarlarından bildirim iznine onay vermeniz gerekiyor.'
        );
        return;
      }

      await updateSettings({ priceDropAlertsEnabled: true });
    } finally {
      setTogglingAlerts(false);
    }
  };

  const handleIntervalChange = async (hours: PriceAlertIntervalHours) => {
    if (settings.priceAlertIntervalHours === hours) return;
    await updateSettings({ priceAlertIntervalHours: hours });
    if (settings.priceDropAlertsEnabled) {
      await enablePriceDropAlerts(hours);
    }
  };

  const handleCheckPricesNow = async () => {
    if (checkingPricesNow) return;
    setCheckingPricesNow(true);
    try {
      const result = await runPriceAlertCheckNow();
      setLastPriceCheckAt(result.checkedAt);
      await refresh();

      if (result.checkedItemsCount === 0) {
        Alert.alert('Kontrol Tamamlandı', 'Kontrol edilecek kayıtlı ürün bulunamadı.');
        return;
      }

      const dropCount = result.alerts.filter((a) => a.type === 'price_drop').length;
      const restockCount = result.alerts.filter((a) => a.type === 'back_in_stock').length;

      if (result.alerts.length === 0) {
        Alert.alert(
          'Kontrol Tamamlandı',
          `${result.checkedItemsCount} ürün kontrol edildi. Yeni indirim veya stok değişikliği bulunmadı.`
        );
      } else {
        const parts: string[] = [];
        if (dropCount > 0) parts.push(`${dropCount} üründe fiyat düşüşü`);
        if (restockCount > 0) parts.push(`${restockCount} ürün tekrar stokta`);
        Alert.alert(
          'Yeni Güncelleme Bulundu',
          `${result.checkedItemsCount} ürün kontrol edildi: ${parts.join(', ')}.`
        );
      }
    } catch {
      Alert.alert('Hata', 'Fiyat kontrolü sırasında bir hata oluştu.');
    } finally {
      setCheckingPricesNow(false);
    }
  };

  const handleRefreshRemoteConfig = async () => {
    if (refreshingConfig) return;
    setRefreshingConfig(true);
    try {
      const updated = await refreshRemoteAdapterConfig({ force: true });
      setConfigStatus(updated);
      if (updated.source === 'remote') {
        Alert.alert(
          'Kurallar Güncellendi',
          `Mağaza seçici kuralları güncellendi (Sürüm: ${updated.version}).`
        );
      } else {
        Alert.alert(
          'Mevcut Kurallar Korundu',
          `Uzaktan güncelleme alınamadı. Aktif sürüm: ${updated.version} (${formatConfigSource(updated.source)}).`
        );
      }
    } finally {
      setRefreshingConfig(false);
    }
  };

  const handleModeChange = (mode: SyncReplaceMode) => {
    updateSettings({ syncMode: mode });
  };

  const handleExport = async () => {
    const json = await exportBackupJson();
    await Clipboard.setStringAsync(json);
    Alert.alert(
      'Yedek Kopyalandı',
      `${carts.length} sepet içeren JSON yedeği panoya kopyalandı. Güvenli bir yere yapıştırarak saklayabilirsiniz.`
    );
  };

  const handleImport = async () => {
    const trimmed = backupInput.trim();
    if (!trimmed) {
      Alert.alert('Hata', 'Lütfen JSON yedeği veya paylaşım kodu yapıştırın.');
      return;
    }

    const decodedShared = decodeSharedCartInput(trimmed);
    if (decodedShared) {
      try {
        const created = await importSharedCart(decodedShared);
        setBackupInput('');
        setShowImportModal(false);
        Alert.alert(
          'Sepet İçe Aktarıldı',
          `"${created.name}" (${created.items.length} ürün) sepetlerinize eklendi.`,
          [
            { text: 'Tamam', style: 'cancel' },
            { text: 'Sepeti Aç', onPress: () => router.push(`/cart/${created.id}`) },
          ]
        );
      } catch (e) {
        Alert.alert('Hata', e instanceof Error ? e.message : 'Paylaşılan sepet içe aktarılamadı.');
      }
      return;
    }

    try {
      const result = await importBackupJson(trimmed);
      setBackupInput('');
      setShowImportModal(false);
      Alert.alert('İçe Aktarıldı', `${result.importedCount} sepet başarıyla geri yüklendi.`);
    } catch (e) {
      Alert.alert('Hata', e instanceof Error ? e.message : 'Yedek okunamadı.');
    }
  };

  return (
    <View style={styles.container}>
      <View style={[styles.headerBar, { paddingTop: Math.max(insets.top, 8) + 6 }]}>
        <Text style={styles.headerTitle}>Ayarlar</Text>
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Text style={styles.sectionTitle}>Görünüm (Tema)</Text>
      <View style={styles.card}>
        <View style={styles.themePickerContainer}>
          <View style={styles.themeSegmentRow}>
            {THEME_OPTIONS.map((opt) => {
              const selected = settings.themeMode === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  style={[styles.themeSegmentBtn, selected && styles.themeSegmentBtnActive]}
                  onPress={() => {
                    void updateSettings({ themeMode: opt.value });
                  }}
                >
                  <Ionicons
                    name={opt.icon}
                    size={15}
                    color={selected ? colors.primaryText : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.themeSegmentText,
                      selected && styles.themeSegmentTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      <Text style={styles.sectionTitle}>İndirim & Stok Takibi</Text>
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>İndirim ve stok bildirimleri</Text>
            <Text style={styles.optionDesc}>
              Kayıtlı ürünlerinizin fiyatı düştüğünde veya tekrar stoğa girdiğinde bildirim alın.
            </Text>
          </View>
          <Switch
            value={settings.priceDropAlertsEnabled}
            disabled={togglingAlerts}
            onValueChange={(value) => {
              void handleTogglePriceDropAlerts(value);
            }}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>

        {settings.priceDropAlertsEnabled && (
          <>
            <View style={styles.divider} />
            <View style={styles.intervalContainer}>
              <Text style={styles.optionTitle}>Kontrol Sıklığı</Text>
              <View style={styles.intervalRow}>
                {INTERVAL_OPTIONS.map((hours) => {
                  const selected = settings.priceAlertIntervalHours === hours;
                  return (
                    <Pressable
                      key={hours}
                      style={[styles.intervalChip, selected && styles.intervalChipSelected]}
                      onPress={() => {
                        void handleIntervalChange(hours);
                      }}
                    >
                      <Text
                        style={[
                          styles.intervalChipText,
                          selected && styles.intervalChipTextSelected,
                        ]}
                      >
                        {hours} saat
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </>
        )}

        <View style={styles.divider} />

        <Pressable
          style={styles.actionRow}
          onPress={() => {
            void handleCheckPricesNow();
          }}
          disabled={checkingPricesNow}
        >
          <Ionicons name="notifications-outline" size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Şimdi Kontrol Et</Text>
            <Text style={[styles.optionDesc, styles.tabular]}>
              Son kontrol: {formatLastCheckedAt(lastPriceCheckAt)}
            </Text>
          </View>
          {checkingPricesNow ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="refresh" size={18} color={colors.textMuted} />
          )}
        </Pressable>

        <View style={styles.divider} />

        <View style={styles.infoNoteBox}>
          <Ionicons name="battery-charging-outline" size={16} color={colors.textMuted} />
          <Text style={styles.infoNoteText}>
            Android ve iOS bu kontrolü arka planda günde 1-2 kez birkaç saniyeliğine çalıştırır;
            pil tüketimini artırmaz. Trendyol, TrendyolMilla ve Watsons ürünleri doğrudan API ile
            hızlı kontrol edilir.
          </Text>
        </View>
      </View>

      <Text style={styles.sectionTitle}>Sepet Aktarım Modu</Text>
      <View style={styles.card}>
        <Pressable
          style={[styles.optionRow, settings.syncMode === 'replace' && styles.optionSelected]}
          onPress={() => handleModeChange('replace')}
        >
          <Ionicons
            name={settings.syncMode === 'replace' ? 'radio-button-on' : 'radio-button-off'}
            size={22}
            color={settings.syncMode === 'replace' ? colors.primary : colors.textMuted}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Mevcut sepeti tamamen değiştir</Text>
            <Text style={styles.optionDesc}>
              Mağaza sepeti temizlenir, kayıtlı sepetiniz yüklenir.
            </Text>
          </View>
        </Pressable>

        <View style={styles.divider} />

        <Pressable
          style={[styles.optionRow, settings.syncMode === 'merge' && styles.optionSelected]}
          onPress={() => handleModeChange('merge')}
        >
          <Ionicons
            name={settings.syncMode === 'merge' ? 'radio-button-on' : 'radio-button-off'}
            size={22}
            color={settings.syncMode === 'merge' ? colors.primary : colors.textMuted}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Mevcut sepetin üstüne ekle</Text>
            <Text style={styles.optionDesc}>
              Mevcut ürünler korunur, seçtiğiniz sepet ilave edilir.
            </Text>
          </View>
        </Pressable>
      </View>

      <View style={[styles.card, styles.advancedCard]}>
        <Pressable
          style={styles.advancedHeaderRow}
          onPress={() => setAdvancedExpanded((prev) => !prev)}
          accessibilityRole="button"
          accessibilityState={{ expanded: advancedExpanded }}
        >
          <Ionicons name="options-outline" size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Gelişmiş Ayarlar</Text>
            <Text style={styles.optionDesc}>
              Uygulama geçişi, satıcı izni, mağaza kuralları ve yedekleme
            </Text>
          </View>
          <Ionicons
            name={advancedExpanded ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={colors.textMuted}
          />
        </Pressable>

        {advancedExpanded && (
          <>
            <View style={styles.divider} />

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.optionTitle}>Aktarım Sonrası Uygulamayı Aç</Text>
                <Text style={styles.optionDesc}>
                  Ürünler eklendikten sonra mağaza uygulaması otomatik açılır.
                </Text>
              </View>
              <Switch
                value={settings.autoOpenStoreApp}
                onValueChange={(value) => {
                  void updateSettings({ autoOpenStoreApp: value });
                }}
                trackColor={{ false: colors.border, true: colors.primary }}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.optionTitle}>Farklı Satıcı İzni</Text>
                <Text style={styles.optionDesc}>
                  Kapalıyken ürünler yalnızca kaydettiğiniz satıcıdan eklenir.
                </Text>
              </View>
              <Switch
                value={settings.allowDifferentMerchant}
                onValueChange={(value) => {
                  void updateSettings({ allowDifferentMerchant: value });
                }}
                trackColor={{ false: colors.border, true: colors.primary }}
              />
            </View>

            <View style={styles.divider} />

            <Pressable
              style={styles.actionRow}
              onPress={handleRefreshRemoteConfig}
              disabled={refreshingConfig}
            >
              <Ionicons name="cloud-download-outline" size={20} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.optionTitle}>Mağaza Seçici Kuralları</Text>
                <Text style={[styles.optionDesc, styles.tabular]}>
                  Sürüm {configStatus.version} · {formatConfigSource(configStatus.source)}
                </Text>
              </View>
              {refreshingConfig ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="refresh" size={18} color={colors.textMuted} />
              )}
            </Pressable>

            <View style={styles.divider} />

            <Pressable style={styles.actionRow} onPress={handleExport}>
              <Ionicons name="copy-outline" size={20} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.optionTitle}>Sepetleri Panoya Kopyala (JSON)</Text>
                <Text style={[styles.optionDesc, styles.tabular]}>
                  {carts.length} kayıtlı sepet yedeklenir.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>

            <View style={styles.divider} />

            <Pressable style={styles.actionRow} onPress={() => setShowImportModal(true)}>
              <Ionicons name="download-outline" size={20} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.optionTitle}>Yedekten Geri Yükle / Kod İçe Aktar</Text>
                <Text style={styles.optionDesc}>
                  JSON yedeği veya paylaşılan sepet mesajını (SPT2: / SPT1:) yapıştırarak içe aktarın.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>
          </>
        )}
      </View>

      <Text style={styles.sectionTitle}>Gizlilik &amp; Hakkında</Text>
      <View style={styles.card}>
        <View style={styles.privacyBulletList}>
          <View style={styles.privacyBulletRow}>
            <Ionicons name="shield-checkmark-outline" size={16} color={colors.success} />
            <Text style={styles.privacyBulletText}>
              Verileriniz yalnızca telefonunuzda saklanır
            </Text>
          </View>
          <View style={styles.privacyBulletRow}>
            <Ionicons name="lock-closed-outline" size={16} color={colors.success} />
            <Text style={styles.privacyBulletText}>
              Şifre ve ödeme bilgisi toplanmaz
            </Text>
          </View>
          <View style={styles.privacyBulletRow}>
            <Ionicons name="information-circle-outline" size={16} color={colors.textMuted} />
            <Text style={styles.privacyBulletText}>
              Bağımsız 3. parti sepet yöneticisidir; adı geçen mağazalarla resmi bağlantısı yoktur.
            </Text>
          </View>
        </View>

        <View style={styles.divider} />

        <Pressable
          style={styles.actionRow}
          onPress={() => {
            void Linking.openURL('https://aydinsafi.github.io/multiple-shopping/privacy.html').catch(
              () => undefined
            );
          }}
          accessibilityRole="link"
        >
          <Ionicons name="document-text-outline" size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Gizlilik Politikası</Text>
          </View>
          <Ionicons name="open-outline" size={17} color={colors.textMuted} />
        </Pressable>

        <View style={styles.divider} />

        <Pressable
          style={styles.actionRow}
          onPress={() => {
            void Linking.openURL('https://github.com/AydinSafi/multiple-shopping').catch(
              () => undefined
            );
          }}
          accessibilityRole="link"
        >
          <Ionicons name="logo-github" size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Açık Kaynak Kodu (GitHub)</Text>
          </View>
          <Ionicons name="open-outline" size={17} color={colors.textMuted} />
        </Pressable>
      </View>

      <Modal
        visible={showImportModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowImportModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <Pressable style={styles.backdrop} onPress={() => setShowImportModal(false)} />
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]}>
            <View style={styles.dragHandle} />
            <Text style={styles.sheetTitle}>Yedek veya Paylaşılan Sepet İçe Aktar</Text>
            <TextInput
              value={backupInput}
              onChangeText={setBackupInput}
              placeholder='JSON yedeği veya SPT2:... paylaşım mesajı yapıştırın'
              placeholderTextColor={colors.textMuted}
              multiline
              style={styles.jsonInput}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <View style={styles.sheetButtons}>
              <Pressable
                style={[styles.sheetBtn, styles.sheetBtnGhost]}
                onPress={async () => {
                  const pasted = await Clipboard.getStringAsync();
                  if (pasted) setBackupInput(pasted);
                }}
              >
                <Text style={styles.sheetBtnGhostText}>Yapıştır</Text>
              </Pressable>
              <Pressable
                style={[styles.sheetBtn, styles.sheetBtnPrimary]}
                onPress={handleImport}
              >
                <Text style={styles.sheetBtnPrimaryText}>Geri Yükle</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerBar: {
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.text,
  },
  scroll: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 18,
    marginBottom: 8,
    marginLeft: 4,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  advancedCard: {
    marginTop: 22,
  },
  advancedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
  },
  optionSelected: {
    backgroundColor: colors.surfaceMuted + '70',
  },
  optionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  optionDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 3,
    lineHeight: 17,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  intervalContainer: {
    padding: 14,
    gap: 10,
  },
  intervalRow: {
    flexDirection: 'row',
    gap: 8,
  },
  intervalChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: 'center',
  },
  intervalChipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primary + '14',
  },
  intervalChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  intervalChipTextSelected: {
    color: colors.primary,
  },
  infoNoteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    backgroundColor: colors.surfaceMuted + '60',
  },
  infoNoteText: {
    flex: 1,
    fontSize: 11.5,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  privacyBulletList: {
    padding: 14,
    gap: 10,
  },
  privacyBulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  privacyBulletText: {
    flex: 1,
    fontSize: 12.5,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(18, 24, 38, 0.45)',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
  },
  dragHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 12,
  },
  jsonInput: {
    height: 160,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 12,
    fontSize: 12,
    color: colors.text,
    textAlignVertical: 'top',
    marginBottom: 12,
  },
  sheetButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  sheetBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  sheetBtnGhost: {
    backgroundColor: colors.surfaceMuted,
  },
  sheetBtnGhostText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.primary,
  },
  sheetBtnPrimary: {
    backgroundColor: colors.primary,
  },
  sheetBtnPrimaryText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.primaryText,
  },
  themePickerContainer: {
    padding: 10,
  },
  themeSegmentRow: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.background,
    padding: 4,
    borderRadius: radius.md,
  },
  themeSegmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: radius.sm,
  },
  themeSegmentBtnActive: {
    backgroundColor: colors.primary,
  },
  themeSegmentText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  themeSegmentTextActive: {
    color: colors.primaryText,
  },
});
