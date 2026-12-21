import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useCarts } from '@/context/CartsContext';
import {
  getRemoteConfigStatus,
  refreshRemoteAdapterConfig,
  type RemoteConfigStatus,
} from '@/stores/remoteConfig';
import type { SyncReplaceMode } from '@/types/cart';
import { colors, radius } from '@/theme/colors';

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
  const { settings, updateSettings, exportBackupJson, importBackupJson, carts } = useCarts();
  const [showImportModal, setShowImportModal] = useState(false);
  const [backupInput, setBackupInput] = useState('');
  const [configStatus, setConfigStatus] = useState<RemoteConfigStatus>(() =>
    getRemoteConfigStatus()
  );
  const [refreshingConfig, setRefreshingConfig] = useState(false);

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
    try {
      const result = await importBackupJson(backupInput.trim());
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
      <Text style={styles.sectionTitle}>Sepet Aktarım Davranışı</Text>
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
              Önerilen: Mağaza sepetindeki eski ürünler temizlenir, kayıtlı sepetiniz yüklenir.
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
              Mağazadaki mevcut ürünler korunur, seçtiğiniz sepetin ürünleri ilave edilir.
            </Text>
          </View>
        </Pressable>
      </View>

      <Text style={styles.sectionTitle}>Satıcı Tercihi</Text>
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Farklı satıcı olabilir (Varsayılan)</Text>
            <Text style={styles.optionDesc}>
              Kapalıyken (önerilen) ürünler yalnızca kaydettiğiniz satıcıdan eklenir. Ürün bazlı
              olarak sepet içinde değiştirebilirsiniz.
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
      </View>

      <Text style={styles.sectionTitle}>Uygulama Geçişi</Text>
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Aktarım bitince uygulamayı otomatik aç</Text>
            <Text style={styles.optionDesc}>
              Açık olduğunda, ürünler eklendikten sonra doğrudan ilgili mağaza uygulaması açılır.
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
      </View>

      <Text style={styles.sectionTitle}>Yedekleme (Cihaz İçi)</Text>
      <View style={styles.card}>
        <Pressable style={styles.actionRow} onPress={handleExport}>
          <Ionicons name="copy-outline" size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Sepetleri Panoya Dışa Aktar (JSON)</Text>
            <Text style={styles.optionDesc}>{carts.length} kayıtlı sepet yedeklenir</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </Pressable>

        <View style={styles.divider} />

        <Pressable style={styles.actionRow} onPress={() => setShowImportModal(true)}>
          <Ionicons name="download-outline" size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Yedekten Geri Yükle (JSON)</Text>
            <Text style={styles.optionDesc}>Daha önce aldığınız JSON yedeğini yapıştırın</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </Pressable>
      </View>

      <Text style={styles.sectionTitle}>Mağaza Kuralları (Uzaktan JSON)</Text>
      <View style={styles.card}>
        <Pressable
          style={styles.actionRow}
          onPress={handleRefreshRemoteConfig}
          disabled={refreshingConfig}
        >
          <Ionicons name="cloud-download-outline" size={20} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.optionTitle}>Mağaza Seçicilerini Güncelle</Text>
            <Text style={styles.optionDesc}>
              Sürüm: {configStatus.version} • Kaynak: {formatConfigSource(configStatus.source)}
            </Text>
          </View>
          {refreshingConfig ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="refresh" size={18} color={colors.textMuted} />
          )}
        </Pressable>
      </View>

      <View style={styles.infoCard}>
        <Ionicons name="shield-checkmark-outline" size={22} color={colors.success} />
        <Text style={styles.infoText}>
          Tüm sepetleriniz yalnızca bu cihazda saklanır. Mağaza oturumlarınız bu cihazdaki
          oturumunuzda kalır; şifreleriniz hiçbir sunucuya gönderilmez.
        </Text>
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
            <Text style={styles.sheetTitle}>JSON Yedeği İçe Aktar</Text>
            <TextInput
              value={backupInput}
              onChangeText={setBackupInput}
              placeholder='{"version": 1, "carts": [...]}'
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

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerBar: {
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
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
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 14,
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
  optionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
  },
  optionSelected: {
    backgroundColor: colors.surfaceMuted + '66',
  },
  optionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  optionDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 3,
    lineHeight: 17,
  },
  divider: {
    height: 1,
    backgroundColor: colors.surfaceMuted,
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
  infoCard: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    backgroundColor: colors.successSoft,
    padding: 14,
    borderRadius: radius.md,
    marginTop: 22,
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    color: colors.success,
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
    fontWeight: '700',
    color: colors.primary,
  },
  sheetBtnPrimary: {
    backgroundColor: colors.primary,
  },
  sheetBtnPrimaryText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
