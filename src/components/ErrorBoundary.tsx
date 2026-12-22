import React from 'react';
import {
  Appearance,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { darkColors, lightColors, radius, type ThemeColors } from '@/theme/colors';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
  copied: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: null,
      copied: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
      copied: false,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    this.setState({
      error,
      componentStack: errorInfo.componentStack ?? null,
    });
  }

  componentWillUnmount(): void {
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer);
      this.copiedTimer = null;
    }
  }

  private handleReset = (): void => {
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer);
      this.copiedTimer = null;
    }
    this.setState({
      hasError: false,
      error: null,
      componentStack: null,
      copied: false,
    });
  };

  private handleCopyError = async (): Promise<void> => {
    const { error, componentStack } = this.state;
    const parts: string[] = [
      `Hata: ${error?.name ?? 'Error'}: ${error?.message ?? 'Bilinmeyen hata'}`,
    ];
    if (error?.stack) {
      parts.push(`\nStack:\n${error.stack}`);
    }
    if (componentStack) {
      parts.push(`\nComponent Stack:${componentStack}`);
    }

    try {
      await Clipboard.setStringAsync(parts.join('\n'));
      this.setState({ copied: true });
      if (this.copiedTimer) clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => {
        this.setState({ copied: false });
        this.copiedTimer = null;
      }, 2200);
    } catch {
      // Ignore clipboard failures in recovery UI
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isDark = Appearance.getColorScheme() === 'dark';
    const colors = isDark ? darkColors : lightColors;
    const styles = createStyles(colors);
    const errorSummary =
      this.state.error?.message?.trim() || 'Ayrıntılı hata mesajı alınamadı.';

    return (
      <View style={styles.container}>
        <View style={styles.card}>
          <View style={styles.iconBadge}>
            <Ionicons name="alert-circle-outline" size={32} color={colors.danger} />
          </View>

          <Text style={styles.title}>Beklenmedik bir hata oluştu</Text>
          <Text style={styles.subtitle}>
            Uygulama beklenmedik bir sorunla karşılaştı. Kayıtlı sepetleriniz cihazınızda güvende;
            aşağıdan tekrar deneyebilirsiniz.
          </Text>

          <ScrollView style={styles.errorBox} contentContainerStyle={styles.errorBoxContent}>
            <Text style={styles.errorText} selectable>
              {errorSummary}
            </Text>
          </ScrollView>

          <View style={styles.actions}>
            <Pressable
              style={styles.primaryBtn}
              onPress={this.handleReset}
              accessibilityRole="button"
            >
              <Ionicons name="refresh" size={18} color={colors.primaryText} />
              <Text style={styles.primaryBtnText}>Tekrar Dene</Text>
            </Pressable>

            <Pressable
              style={styles.secondaryBtn}
              onPress={() => {
                void this.handleCopyError();
              }}
              accessibilityRole="button"
            >
              <Ionicons
                name={this.state.copied ? 'checkmark-outline' : 'copy-outline'}
                size={18}
                color={colors.text}
              />
              <Text style={styles.secondaryBtnText}>
                {this.state.copied ? 'Kopyalandı' : 'Hatayı Kopyala'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
    },
    card: {
      width: '100%',
      maxWidth: 420,
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 24,
      alignItems: 'center',
    },
    iconBadge: {
      width: 60,
      height: 60,
      borderRadius: radius.pill,
      backgroundColor: colors.dangerSoft,
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: 16,
    },
    title: {
      fontSize: 19,
      fontWeight: '700',
      color: colors.text,
      textAlign: 'center',
      marginBottom: 8,
    },
    subtitle: {
      fontSize: 13.5,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
      marginBottom: 16,
    },
    errorBox: {
      width: '100%',
      maxHeight: 120,
      backgroundColor: colors.surfaceMuted,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: 20,
    },
    errorBoxContent: {
      padding: 12,
    },
    errorText: {
      fontSize: 12,
      color: colors.textSecondary,
      lineHeight: 17,
    },
    actions: {
      width: '100%',
      gap: 10,
    },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.primary,
      paddingVertical: 13,
      borderRadius: radius.md,
    },
    primaryBtnText: {
      fontSize: 14.5,
      fontWeight: '600',
      color: colors.primaryText,
    },
    secondaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 12,
      borderRadius: radius.md,
    },
    secondaryBtnText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
  });
