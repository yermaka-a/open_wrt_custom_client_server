import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { Tabs } from 'expo-router/js-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { TabBar } from '../components/TabBar';
import { DashboardProvider, useDashboard } from '../state/DashboardProvider';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <DashboardProvider>
        <RootContent />
      </DashboardProvider>
    </SafeAreaProvider>
  );
}

function RootContent() {
  const { dbReady, dbError, colors } = useDashboard();

  if (dbError) {
    return (
      <View style={[styles.boot, { backgroundColor: colors.bg }]}>
        <StatusBar style={colors.statusBar} />
        <View style={[styles.bootIcon, { backgroundColor: colors.redSoft }]}>
          <Ionicons name="warning-outline" size={28} color={colors.red} />
        </View>
        <Text style={[styles.bootTitle, { color: colors.text }]}>Не удалось открыть базу данных</Text>
        <Text style={[styles.bootText, { color: colors.muted }]}>{dbError}</Text>
        <Text style={[styles.bootHint, { color: colors.muted }]}>
          Перезапустите приложение. Если ошибка повторится — очистите данные приложения.
        </Text>
      </View>
    );
  }

  if (!dbReady) {
    return (
      <View style={[styles.boot, { backgroundColor: colors.bg }]}>
        <StatusBar style={colors.statusBar} />
        <ActivityIndicator color={colors.accent} />
        <Text style={[styles.bootTitle, { color: colors.text }]}>OpenWrt Dashboard</Text>
        <Text style={[styles.bootText, { color: colors.muted }]}>Готовим локальную базу и настройки…</Text>
      </View>
    );
  }

  return (
    <>
      <StatusBar style={colors.statusBar} />
      <Tabs
        tabBar={(props) => <TabBar {...props} />}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.bg },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Обзор' }} />
        <Tabs.Screen name="wifi" options={{ title: 'Wi-Fi' }} />
        <Tabs.Screen name="clients" options={{ title: 'Клиенты' }} />
        <Tabs.Screen name="vpn" options={{ title: 'VPN' }} />
        <Tabs.Screen name="resources" options={{ title: 'Ресурсы' }} />
        <Tabs.Screen name="settings" options={{ title: 'Настройки' }} />
        <Tabs.Screen name="manage" options={{ href: null }} />
        <Tabs.Screen name="bypass" options={{ href: null }} />
      </Tabs>
    </>
  );
}

const styles = StyleSheet.create({
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 38,
  },
  bootIcon: {
    width: 64,
    height: 64,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  bootTitle: {
    marginTop: 16,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  bootText: {
    marginTop: 8,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  bootHint: {
    marginTop: 14,
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
  },
});
