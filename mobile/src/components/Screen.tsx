import React, { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDashboard, type ConnectionStatus } from '../state/DashboardProvider';
import { radius, type ThemeColors } from '../theme/tokens';
import { LivePill, type Tone } from './ui';

const STATUS_META: Record<ConnectionStatus, { label: string; tone: Tone }> = {
  loading: { label: 'Подключение', tone: 'blue' },
  online: { label: 'Онлайн', tone: 'accent' },
  offline: { label: 'Нет сети', tone: 'amber' },
  unauthorized: { label: 'Нужен токен', tone: 'red' },
  unconfigured: { label: 'Не настроено', tone: 'muted' },
};

export function Screen({
  title,
  subtitle,
  requiresData = true,
  back = false,
  children,
}: {
  title: string;
  subtitle?: string;
  requiresData?: boolean;
  back?: boolean;
  children: ReactNode;
}) {
  const {
    colors,
    data,
    status,
    error,
    refresh,
    refreshing,
    lastUpdated,
    connection,
  } = useDashboard();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const statusMeta = STATUS_META[status];
  const modelLabel = data?.system?.model ? `OPENWRT · ${data.system.model.toUpperCase()}` : 'OPENWRT · РОУТЕР';

  return (
    <View style={[styles.root, { backgroundColor: colors.bg, paddingTop: insets.top }]}>
      <View style={styles.header}>
        <View style={styles.topline}>
          <Text style={[styles.eyebrow, { color: colors.muted }]} numberOfLines={1}>
            {modelLabel}
          </Text>
          <LivePill colors={colors} label={statusMeta.label} tone={statusMeta.tone} />
        </View>
        <View style={styles.titleRow}>
          {back ? (
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel="Назад"
              style={({ pressed }) => [
                styles.backButton,
                {
                  backgroundColor: colors.surface2,
                  borderColor: colors.border,
                  opacity: pressed ? 0.65 : 1,
                },
              ]}
            >
              <Ionicons name="chevron-back" size={20} color={colors.textSoft} />
            </Pressable>
          ) : null}
          <View style={styles.titleCopy}>
            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            {subtitle ? <Text style={[styles.subtitle, { color: colors.muted }]}>{subtitle}</Text> : null}
          </View>
          <Pressable
            onPress={() => void refresh()}
            accessibilityRole="button"
            accessibilityLabel="Обновить данные"
            style={({ pressed }) => [
              styles.refreshButton,
              {
                backgroundColor: colors.surface2,
                borderColor: colors.border,
                opacity: pressed ? 0.65 : 1,
                shadowColor: colors.shadow,
                shadowOpacity: colors.cardShadowOpacity * 0.5,
                elevation: Math.max(0, colors.elevation - 2),
              },
            ]}
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <Ionicons name="refresh-outline" size={19} color={colors.textSoft} />
            )}
          </Pressable>
        </View>
      </View>

      {requiresData && !data ? (
        <EmptyState
          colors={colors}
          status={status}
          error={error}
          onRetry={() => void refresh()}
          onSettings={() => router.push('/settings')}
        />
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={colors.accent}
              colors={[colors.accent]}
              progressBackgroundColor={colors.surface}
            />
          }
        >
          {status !== 'online' ? (
            <View
              style={[
                styles.banner,
                { backgroundColor: status === 'unauthorized' ? colors.redSoft : colors.amberSoft, borderColor: colors.border },
              ]}
            >
              <Ionicons
                name={status === 'unauthorized' || status === 'unconfigured' ? 'key-outline' : 'cloud-offline-outline'}
                size={15}
                color={status === 'unauthorized' ? colors.red : colors.amber}
              />
              <Text style={[styles.bannerText, { color: colors.textSoft }]} numberOfLines={2}>
                {status === 'unauthorized'
                  ? 'Токен не принят. Показан последний сохранённый снимок.'
                  : status === 'offline'
                    ? 'Роутер недоступен. Показан последний сохранённый снимок.'
                    : status === 'unconfigured'
                      ? 'Подключение не настроено — откройте настройки и укажите API-токен.'
                      : 'Подключаемся к роутеру…'}
                {lastUpdated ? ` · ${new Date(lastUpdated).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : ''}
                {connection?.source ? ` · ${connection.source === 'lan' ? 'LAN' : 'VPN'}` : ''}
              </Text>
            </View>
          ) : null}
          {children}
        </ScrollView>
      )}
    </View>
  );
}

function EmptyState({
  colors,
  status,
  error,
  onRetry,
  onSettings,
}: {
  colors: ThemeColors;
  status: ConnectionStatus;
  error: string | null;
  onRetry: () => void;
  onSettings: () => void;
}) {
  const loading = status === 'loading';
  const unconfigured = status === 'unconfigured';
  const unauthorized = status === 'unauthorized';
  const title = loading
    ? 'Подключаемся к роутеру'
    : unconfigured
      ? 'Подключение не настроено'
      : unauthorized
        ? 'Неверный API-токен'
        : 'Роутер недоступен';
  const message = loading
    ? 'Проверяем LAN, затем AmneziaWG. Это займёт пару секунд.'
    : unconfigured
      ? 'Откройте настройки и укажите API-токен. Адреса LAN и VPN уже заполнены значениями по умолчанию.'
      : unauthorized
        ? 'Токен не совпадает с токеном на роутере. Проверьте его в настройках приложения.'
        : error ?? 'Проверьте Wi-Fi или AmneziaWG: дома используется LAN, вне дома — VPN.';

  return (
    <View style={styles.emptyWrap}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
        {loading ? (
          <ActivityIndicator color={colors.accent} />
        ) : (
          <Ionicons
            name={unconfigured || unauthorized ? 'key-outline' : 'cloud-offline-outline'}
            size={28}
            color={unconfigured || unauthorized ? colors.amber : colors.muted}
          />
        )}
      </View>
      <Text style={[styles.emptyTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.emptyText, { color: colors.muted }]}>{message}</Text>
      {!loading ? (
        <View style={styles.emptyActions}>
          {unconfigured || unauthorized ? (
            <Pressable
              onPress={onSettings}
              style={({ pressed }) => [
                styles.primaryButton,
                { backgroundColor: colors.accentSoft, borderColor: colors.accent + '44', opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Ionicons name="key-outline" size={16} color={colors.accent} />
              <Text style={[styles.primaryButtonText, { color: colors.accent }]}>Открыть настройки</Text>
            </Pressable>
          ) : (
            <>
              <Pressable
                onPress={onRetry}
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: colors.accentSoft, borderColor: colors.accent + '44', opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Ionicons name="refresh-outline" size={16} color={colors.accent} />
                <Text style={[styles.primaryButtonText, { color: colors.accent }]}>Повторить</Text>
              </Pressable>
              <Pressable onPress={onSettings} hitSlop={8}>
                <Text style={[styles.linkText, { color: colors.muted }]}>Настройки подключения</Text>
              </Pressable>
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 21,
    paddingTop: 7,
  },
  topline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 24,
  },
  eyebrow: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.05,
    flexShrink: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    marginTop: 10,
  },
  titleCopy: {
    flex: 1,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -1.1,
    lineHeight: 30,
  },
  subtitle: {
    marginTop: 5,
    fontSize: 12,
    lineHeight: 16,
  },
  refreshButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 10,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 21,
    paddingTop: 19,
    paddingBottom: 28,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    padding: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 11,
  },
  bannerText: {
    flex: 1,
    fontSize: 10.5,
    lineHeight: 14,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
    paddingBottom: 80,
  },
  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 18,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  emptyText: {
    marginTop: 9,
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: 'center',
  },
  emptyActions: {
    alignItems: 'center',
    gap: 14,
    marginTop: 22,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  primaryButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  linkText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
});
