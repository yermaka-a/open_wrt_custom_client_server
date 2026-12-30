import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDashboard } from '../state/DashboardProvider';
import { radius } from '../theme/tokens';
import type { IoniconName } from './ui';

const TABS: Record<string, { label: string; icon: IoniconName; iconActive: IoniconName }> = {
  index: { label: 'Обзор', icon: 'grid-outline', iconActive: 'grid' },
  wifi: { label: 'Wi-Fi', icon: 'wifi-outline', iconActive: 'wifi' },
  clients: { label: 'Клиенты', icon: 'people-outline', iconActive: 'people' },
  vpn: { label: 'VPN', icon: 'shield-checkmark-outline', iconActive: 'shield-checkmark' },
  resources: { label: 'Ресурсы', icon: 'speedometer-outline', iconActive: 'speedometer' },
  settings: { label: 'Настройки', icon: 'options-outline', iconActive: 'options' },
};

export function TabBar({ state, descriptors, navigateToTab }: BottomTabBarProps) {
  const { colors } = useDashboard();
  const insets = useSafeAreaInsets();
  const currentRoute = state.routes[state.index];

  // Скрытые маршруты (manage, bypass) не показывают нижнюю панель.
  if (currentRoute && !TABS[currentRoute.name]) {
    return null;
  }

  const visibleRoutes = state.routes
    .map((route, index) => ({ route, index }))
    .filter(({ route }) => {
      // Показываем только известные вкладки: скрытые маршруты (manage, bypass)
      // не должны попадать в панель и превращаться в дубль «Обзор».
      if (!TABS[route.name]) return false;
      const options = descriptors[route.key]?.options as { href?: unknown } | undefined;
      return !(options && options.href === null);
    });

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.navBg,
          borderTopColor: colors.border,
          paddingBottom: Math.max(insets.bottom, 10),
        },
      ]}
    >
      {visibleRoutes.map(({ route, index }) => {
        const config = TABS[route.name];
        if (!config) return null;
        const focused = state.index === index;
        const onPress = () => {
          if (!focused) navigateToTab(route.key);
        };

        return (
          <Pressable
            key={route.key}
            accessibilityRole="button"
            accessibilityState={focused ? { selected: true } : {}}
            accessibilityLabel={config.label}
            onPress={onPress}
            style={({ pressed }) => [
              styles.tab,
              focused && { backgroundColor: colors.accentSoft },
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Ionicons name={focused ? config.iconActive : config.icon} size={21} color={focused ? colors.accent : colors.faint} />
            <Text
              style={[styles.label, { color: focused ? colors.accent : colors.faint }]}
              numberOfLines={1}
            >
              {config.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 6,
    marginHorizontal: 1,
    borderRadius: radius.button,
  },
  label: {
    fontSize: 9,
    fontWeight: '600',
    lineHeight: 12,
    letterSpacing: -0.1,
  },
});
