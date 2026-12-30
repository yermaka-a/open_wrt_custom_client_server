import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';

import migrations from '../../drizzle/migrations';
import { ApiError, fetchHealth, fetchOverview, normalizeBaseUrl, type Endpoint } from '../api/client';
import { db } from '../db';
import {
  DEFAULT_SETTINGS,
  getRecentHistory,
  loadLatestSnapshot,
  loadSettings,
  recordSample,
  saveSettingsRow,
  type AppSettings,
} from '../db/repository';
import type { HistoryRow } from '../db/schema';
import { getTheme, type ThemeColors, type ThemeName } from '../theme/tokens';
import type { OverviewResponse, Source } from '../types/api';

const TOKEN_KEY = 'openwrt_dashboard_api_token';
const WRITE_KEY_KEY = 'openwrt_dashboard_write_key';

export type ConnectionStatus = 'loading' | 'online' | 'offline' | 'unauthorized' | 'unconfigured';

export interface ConnectionInfo {
  source: Source;
  baseUrl: string;
  latencyMs: number;
}

interface DashboardContextValue {
  dbReady: boolean;
  dbError: string | null;
  settings: AppSettings;
  token: string;
  writeKey: string;
  data: OverviewResponse | null;
  history: HistoryRow[];
  status: ConnectionStatus;
  error: string | null;
  connection: ConnectionInfo | null;
  lastUpdated: number | null;
  refreshing: boolean;
  theme: ThemeName;
  colors: ThemeColors;
  refresh: () => Promise<void>;
  saveSettings: (next: AppSettings, nextToken: string) => Promise<void>;
  saveWriteKey: (next: string) => Promise<void>;
}

const DashboardContext = createContext<DashboardContextValue | null>(null);

function apiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError('network', 'Нет соединения с роутером');
}

export function DashboardProvider({ children }: PropsWithChildren) {
  const { success: migrationsReady, error: migrationError } = useMigrations(db, migrations);

  const [initError, setInitError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [token, setToken] = useState('');
  const [writeKey, setWriteKey] = useState('');
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [status, setStatus] = useState<ConnectionStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionInfo | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const settingsRef = useRef(settings);
  const tokenRef = useRef(token);
  const routeRef = useRef<Endpoint | null>(null);
  const pollingRef = useRef(false);
  const pausedRef = useRef(false);
  const appStateRef = useRef<AppStateStatus>(
    (AppState.currentState as AppStateStatus | null | undefined) ?? 'active',
  );

  // 1. Миграции Drizzle → настройки из SQLite + токен из SecureStore + последний снимок.
  useEffect(() => {
    if (!migrationsReady) return;

    let cancelled = false;

    (async () => {
      try {
        const [storedSettings, storedToken, storedWriteKey, snapshot] = await Promise.all([
          loadSettings(),
          SecureStore.getItemAsync(TOKEN_KEY),
          SecureStore.getItemAsync(WRITE_KEY_KEY),
          loadLatestSnapshot(),
        ]);

        if (cancelled) return;

        const nextToken = storedToken ?? '';
        const nextWriteKey = storedWriteKey ?? '';
        settingsRef.current = storedSettings;
        tokenRef.current = nextToken;
        setSettings(storedSettings);
        setToken(nextToken);
        setWriteKey(nextWriteKey);

        if (snapshot && nextToken) {
          setData(snapshot.data);
          setLastUpdated(snapshot.ts);
          setConnection({
            source: snapshot.source,
            baseUrl: snapshot.source === 'lan' ? storedSettings.lanUrl : storedSettings.vpnUrl,
            latencyMs: 0,
          });
          setHistory(await getRecentHistory());
        } else if (!nextToken) {
          setHistory([]);
        }

        if (!nextToken) {
          setStatus('unconfigured');
          setError(null);
        }

        setReady(true);
      } catch (err) {
        if (!cancelled) {
          setInitError(err instanceof Error ? err.message : String(err));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [migrationsReady]);

  // 2. Один цикл опроса: активный маршрут → при ошибке LAN, затем VPN.
  const poll = useCallback(async (manual = false) => {
    if (pollingRef.current) {
      if (manual) setRefreshing(false);
      return;
    }

    const currentSettings = settingsRef.current;
    const currentToken = tokenRef.current;

    if (!currentToken) {
      setStatus('unconfigured');
      setError(null);
      if (manual) setRefreshing(false);
      return;
    }

    if (!manual && (pausedRef.current || appStateRef.current !== 'active')) return;

    pollingRef.current = true;
    if (manual) setRefreshing(true);

    try {
      let result: { data: OverviewResponse; endpoint: Endpoint; latencyMs: number } | null = null;
      let lastError: unknown = null;
      const cached = routeRef.current;

      if (cached) {
        try {
          const response = await fetchOverview(cached.baseUrl, currentToken);
          result = { data: response.data, endpoint: cached, latencyMs: response.latencyMs };
        } catch (err) {
          if (err instanceof ApiError && err.kind === 'unauthorized') throw err;
          lastError = err;
          routeRef.current = null;
        }
      }

      if (!result) {
        const endpoints: Endpoint[] = [
          { source: 'lan', baseUrl: currentSettings.lanUrl },
          { source: 'vpn', baseUrl: currentSettings.vpnUrl },
        ];

        for (const endpoint of endpoints) {
          try {
            await fetchHealth(endpoint.baseUrl, currentToken, endpoint.source === 'lan' ? 1800 : 3000);
            const response = await fetchOverview(endpoint.baseUrl, currentToken);
            routeRef.current = endpoint;
            result = { data: response.data, endpoint, latencyMs: response.latencyMs };
            break;
          } catch (err) {
            if (err instanceof ApiError && err.kind === 'unauthorized') throw err;
            lastError = err;
          }
        }
      }

      if (!result) {
        if (lastError instanceof ApiError) throw lastError;
        throw new ApiError('network', 'Нет соединения с роутером');
      }

      routeRef.current = result.endpoint;
      setData(result.data);
      setConnection({
        source: result.endpoint.source,
        baseUrl: result.endpoint.baseUrl,
        latencyMs: result.latencyMs,
      });
      setStatus('online');
      setError(null);
      setLastUpdated(Date.now());

      try {
        const recentHistory = await recordSample(result.data, result.endpoint.source);
        setHistory(recentHistory);
      } catch (storageError) {
        console.warn('OpenWrt Dashboard: не удалось сохранить историю', storageError);
      }
    } catch (err) {
      const failure = apiError(err);
      if (failure.kind === 'unauthorized') {
        pausedRef.current = true;
        setStatus('unauthorized');
        setError(failure.message);
      } else {
        setStatus('offline');
        setError(failure.message);
      }
    } finally {
      pollingRef.current = false;
      setRefreshing(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    pausedRef.current = false;
    await poll(true);
  }, [poll]);

  // 3. Polling с интервалом из настроек; перезапускается при смене URL/токена/интервала.
  useEffect(() => {
    settingsRef.current = settings;
    tokenRef.current = token;
    if (!ready || !token) return;

    pausedRef.current = false;
    routeRef.current = null;

    // Первый опрос — следующим тиком, чтобы не менять состояние синхронно внутри эффекта.
    const immediate = setTimeout(() => {
      void poll(false);
    }, 0);

    const intervalMs = Math.max(1, settings.intervalSec) * 1000;
    const timer = setInterval(() => {
      void poll(false);
    }, intervalMs);

    return () => {
      clearTimeout(immediate);
      clearInterval(timer);
    };
  }, [ready, settings, token, poll]);

  // 4. При возврате приложения из фона сразу пробуем обновиться.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      appStateRef.current = nextState;
      if (nextState === 'active') {
        void poll(false);
      }
    });

    return () => subscription.remove();
  }, [poll]);

  const saveSettings = useCallback(async (next: AppSettings, nextToken: string) => {
    const normalized: AppSettings = {
      ...next,
      lanUrl: normalizeBaseUrl(next.lanUrl),
      vpnUrl: normalizeBaseUrl(next.vpnUrl),
    };
    const trimmedToken = nextToken.trim();

    await saveSettingsRow(normalized);

    if (trimmedToken) {
      await SecureStore.setItemAsync(TOKEN_KEY, trimmedToken);
    } else {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    }

    settingsRef.current = normalized;
    tokenRef.current = trimmedToken;
    routeRef.current = null;
    pausedRef.current = false;
    setSettings(normalized);
    setToken(trimmedToken);

    if (!trimmedToken) {
      setData(null);
      setHistory([]);
      setConnection(null);
      setLastUpdated(null);
      setStatus('unconfigured');
      setError(null);
    } else {
      setStatus((previous) => (previous === 'online' ? previous : 'loading'));
      setError(null);
    }
  }, []);

  const saveWriteKey = useCallback(async (next: string) => {
    const trimmed = next.trim();
    if (trimmed) {
      await SecureStore.setItemAsync(WRITE_KEY_KEY, trimmed);
    } else {
      await SecureStore.deleteItemAsync(WRITE_KEY_KEY);
    }
    setWriteKey(trimmed);
  }, []);

  const theme: ThemeName = settings.theme === 'light' ? 'light' : 'dark';
  const colors = useMemo(() => getTheme(theme), [theme]);
  const dbError = migrationError
    ? migrationError instanceof Error
      ? migrationError.message
      : String(migrationError)
    : initError;

  const value = useMemo<DashboardContextValue>(
    () => ({
      dbReady: ready,
      dbError,
      settings,
      token,
      writeKey,
      data,
      history,
      status,
      error,
      connection,
      lastUpdated,
      refreshing,
      theme,
      colors,
      refresh,
      saveSettings,
      saveWriteKey,
    }),
    [ready, dbError, settings, token, writeKey, data, history, status, error, connection, lastUpdated, refreshing, theme, colors, refresh, saveSettings, saveWriteKey],
  );

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}

export function useDashboard(): DashboardContextValue {
  const context = useContext(DashboardContext);
  if (!context) {
    throw new Error('useDashboard must be used inside DashboardProvider');
  }
  return context;
}
