import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import {
  ApiError,
  confirmAction,
  fetchPodkop,
  fetchZapret,
  pingPodkop,
  requestAction,
} from '../api/client';
import { Screen } from '../components/Screen';
import { Card, LivePill, SectionHeader, type Tone } from '../components/ui';
import { actionErrorMessage } from '../lib/actionError';
import { formatTime } from '../lib/format';
import { useDashboard } from '../state/DashboardProvider';
import { monoFont, radius, type ThemeColors } from '../theme/tokens';
import type { PodkopNode, PodkopResponse, ZapretResponse } from '../types/api';

type PendingKind = 'podkop' | 'zapret';

interface PendingAction {
  requestId: string;
  kind: PendingKind;
  label: string;
  expiresAt: number;
}

function nowMs(): number {
  return Date.now();
}

function sortNodes(nodes: PodkopNode[]): PodkopNode[] {
  return nodes
    .map((node, index) => ({ node, index }))
    .sort((a, b) => {
      const aDelay = a.node.delay_ms ?? Number.POSITIVE_INFINITY;
      const bDelay = b.node.delay_ms ?? Number.POSITIVE_INFINITY;
      if (aDelay !== bDelay) return aDelay - bDelay;
      return a.index - b.index;
    })
    .map((entry) => entry.node);
}

function nodeStatus(node: PodkopNode, tested: boolean): { label: string; tone: Tone } {
  if (node.delay_ms != null) {
    const tone: Tone = node.delay_ms <= 250 ? 'accent' : node.delay_ms <= 600 ? 'amber' : 'red';
    return { label: `${node.delay_ms} мс`, tone };
  }
  if (tested) return { label: 'не отвечает', tone: 'red' };
  return { label: 'нет данных', tone: 'muted' };
}

const UPDATE_PHASE_LABELS: Record<string, string> = {
  starting: 'запуск',
  download: 'скачивание подписки',
  convert: 'разбор и конвертация',
  validate: 'проверка конфигурации sing-box',
  backup: 'резервная копия',
  apply: 'запись настроек',
  reload: 'перезапуск Podkop',
  verify: 'ожидание готовности Podkop',
  rollback: 'откат на прежний список',
};

const ZAPRET_PHASE_LABELS: Record<string, string> = {
  starting: 'запуск',
  validate: 'проверка пресета',
  backup: 'резервная копия',
  reset: 'сброс и применение пресета',
  restart: 'перезапуск zapret',
  verify: 'проверка результата',
  restore: 'возврат исходной настройки',
  rollback: 'откат на прежнюю конфигурацию',
};

function zapretErrorText(code: string): string {
  switch (code) {
    case 'invalid_preset':
      return 'Неизвестный пресет.';
    case 'backup_failed':
      return 'Не удалось сохранить резервную копию. Zapret не изменялся.';
    case 'preset_apply_failed':
      return 'Не удалось применить пресет. Выполнен откат на прежнюю конфигурацию.';
    case 'not_running':
      return 'Zapret не запустился. Выполнен откат на прежнюю конфигурацию.';
    case 'nfqws_not_running':
      return 'Процесс nfqws не запущен. Выполнен откат на прежнюю конфигурацию.';
    case 'config_mismatch':
      return 'Конфигурация после применения не совпала с выбранной. Выполнен откат.';
    case 'restore_missing':
      return 'Сохранённой исходной конфигурации Zapret нет.';
    case 'restore_failed':
      return 'Не удалось вернуть исходную конфигурацию Zapret.';
    case 'timeout':
      return 'Операция не завершилась за отведённое время. Проверьте состояние Zapret.';
    case 'aborted':
      return 'Операция прервана. Проверьте состояние Zapret.';
    default:
      return 'Не удалось выполнить операцию с Zapret.';
  }
}

function updateErrorText(code: string): string {
  switch (code) {
    case 'subscription_not_set':
      return 'URL подписки не сохранён.';
    case 'subscription_not_https':
    case 'subscription_invalid':
      return 'URL подписки должен начинаться с https:// и не содержать пробелов.';
    case 'download_failed':
      return 'Не удалось скачать подписку. Проверьте URL и соединение роутера.';
    case 'empty_subscription':
    case 'subscription_too_large':
    case 'parse_failed':
      return 'Подписка пустая или в неизвестном формате.';
    case 'no_compatible_nodes':
      return 'В подписке нет совместимых VLESS-узлов.';
    case 'candidate_invalid':
      return 'Кандидат не прошёл проверку sing-box. Podkop не изменялся.';
    case 'backup_failed':
      return 'Не удалось сохранить резервную копию. Изменения не применялись.';
    case 'uci_failed':
    case 'uci_commit_failed':
      return 'Не удалось записать настройки Podkop. Выполняется откат.';
    case 'podkop_not_ready':
      return 'Podkop не поднялся с новым списком. Выполнен откат на прежний список.';
    case 'timeout':
      return 'Обновление не завершилось за отведённое время. Проверьте Podkop.';
    case 'aborted':
      return 'Обновление прервано. Проверьте состояние Podkop.';
    default:
      return 'Не удалось обновить подписку.';
  }
}

function podkopError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.kind === 'unauthorized') return 'Токен не принят. Проверьте API-токен в настройках.';
    if (error.kind === 'timeout') return 'Роутер не ответил на запрос Podkop.';
    if (error.status === 404) {
      return 'Роутер не поддерживает Podkop API. Обновите backend на роутере (нужна версия с /api/podkop).';
    }
    if (error.status === 500 || error.status === 502) return 'Не удалось прочитать состояние Podkop.';
    if (error.kind === 'network') return 'Нет соединения с роутером.';
  }
  return 'Не удалось получить данные Podkop.';
}

export function BypassScreen() {
  const { colors, token, writeKey, settings, connection, status } = useDashboard();
  const baseUrl = connection?.baseUrl ?? settings.lanUrl;

  const [podkop, setPodkop] = useState<PodkopResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [pinging, setPinging] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zapret, setZapret] = useState<ZapretResponse | null>(null);
  const [zapretLoading, setZapretLoading] = useState(false);
  const [zapretError, setZapretError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [urlInput, setUrlInput] = useState('');
  const [showUrl, setShowUrl] = useState(false);
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [code, setCode] = useState('');
  const [nowTick, setNowTick] = useState(() => nowMs());

  const keyReady = writeKey.trim().length > 0;
  const updateSupported = podkop?.subscription.update_supported === true;
  const updating = podkop?.subscription.updating === true;
  const applySupported = zapret?.apply_supported === true;
  const applying = zapret?.applying === true;
  const manualMode = podkop?.mode === 'manual';
  const remaining = pending ? Math.max(0, Math.ceil((pending.expiresAt - nowTick) / 1000)) : 0;
  const expired = pending != null && remaining <= 0;
  const actionsDisabled =
    busy || !keyReady || pending != null || pinging || !updateSupported || updating || switching != null;
  const zapretBusy = busy || !keyReady || pending != null || applying || !applySupported || switching != null;
  const nodes = useMemo(() => sortNodes(podkop?.nodes ?? []), [podkop]);
  const aliveCount = nodes.filter((node) => node.delay_ms != null).length;
  const selectedNode = nodes.find((node) => node.selected);

  const loadPodkop = useCallback(async () => {
    if (!token) {
      setLoadError('Сначала укажите API-токен в настройках.');
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const result = await fetchPodkop(baseUrl, token);
      setPodkop(result.data);
    } catch (err) {
      setLoadError(podkopError(err));
    } finally {
      setLoading(false);
    }
  }, [baseUrl, token]);

  const loadZapret = useCallback(async () => {
    if (!token) {
      setZapretError('Сначала укажите API-токен в настройках.');
      return;
    }
    setZapretLoading(true);
    setZapretError(null);
    try {
      const result = await fetchZapret(baseUrl, token);
      setZapret(result.data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setZapretError('Роутер не поддерживает Zapret API. Обновите backend на роутере.');
      } else if (err instanceof ApiError && err.kind === 'unauthorized') {
        setZapretError('Токен не принят.');
      } else if (err instanceof ApiError && (err.kind === 'network' || err.kind === 'timeout')) {
        setZapretError('Нет соединения с роутером.');
      } else {
        setZapretError('Не удалось получить состояние Zapret.');
      }
    } finally {
      setZapretLoading(false);
    }
  }, [baseUrl, token]);

  useEffect(() => {
    // Откладываем на следующий тик: setState не должен вызываться синхронно в эффекте.
    const timer = setTimeout(() => {
      void loadPodkop();
      void loadZapret();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadPodkop, loadZapret]);

  const handleRefreshAll = () => {
    void loadPodkop();
    void loadZapret();
  };

  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => setNowTick(nowMs()), 1000);
    return () => clearInterval(timer);
  }, [pending]);

  // Пока helper обновляет подписку, раз в 2 секунды обновляем состояние Podkop.
  useEffect(() => {
    if (!updating) return;
    const timer = setInterval(() => {
      void loadPodkop();
    }, 2000);
    return () => clearInterval(timer);
  }, [updating, loadPodkop]);

  // Пока helper применяет пресет Zapret, чаще обновляем состояние Zapret.
  useEffect(() => {
    if (!applying) return;
    const timer = setInterval(() => {
      void loadZapret();
    }, 1500);
    return () => clearInterval(timer);
  }, [applying, loadZapret]);

  const handlePing = async () => {
    if (!token || pinging || pending || switching != null) return;
    setPinging(true);
    setLoadError(null);
    setNotice(null);
    setActionError(null);
    try {
      const result = await pingPodkop(baseUrl, token);
      setPodkop(result.data);
      const alive = result.data.nodes.filter((node) => node.delay_ms != null).length;
      setNotice(`Проверка завершена: отвечают ${alive} из ${result.data.nodes.length} узлов.`);
    } catch (err) {
      setLoadError(podkopError(err));
    } finally {
      setPinging(false);
    }
  };

  const handleSelectNode = async (node: PodkopNode) => {
    if (node.selected || switching != null) return;
    if (!keyReady) {
      setActionError('Сначала сохраните write-passkey в разделе «Управление роутером».');
      return;
    }
    if (pending != null || updating) return;

    setSwitching(node.tag);
    setActionError(null);
    setNotice(null);
    try {
      const result = await requestAction(baseUrl, writeKey, 'podkop_select', node.tag);
      if (!result.executed) {
        setActionError('Роутер не переключил сервер.');
        return;
      }
      setNotice(`Выбран сервер: ${node.label}`);
      await loadPodkop();
    } catch (err) {
      setActionError(actionErrorMessage(err));
    } finally {
      setSwitching(null);
    }
  };

  const handleAutoSelect = async () => {
    if (switching != null) return;
    if (!keyReady) {
      setActionError('Сначала сохраните write-passkey в разделе «Управление роутером».');
      return;
    }
    if (pending != null || updating) return;

    setSwitching('auto');
    setActionError(null);
    setNotice(null);
    try {
      const result = await requestAction(baseUrl, writeKey, 'podkop_select', 'auto');
      if (!result.executed) {
        setActionError('Роутер не включил автовыбор.');
        return;
      }
      setNotice('Включён автовыбор сервера (URL-test).');
      await loadPodkop();
    } catch (err) {
      setActionError(actionErrorMessage(err));
    } finally {
      setSwitching(null);
    }
  };

  const requestUpdate = async (url: string) => {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    setCode('');
    try {
      const result = await requestAction(baseUrl, writeKey, 'podkop_update', url || undefined);
      if (!result.requires_code || !result.request_id) {
        setActionError('Сервер не запросил код подтверждения — действие не выполнено.');
        return;
      }
      const ttl = result.expires_in ?? 120;
      setPending({
        requestId: result.request_id,
        kind: 'podkop',
        label: 'обновление подписки Podkop',
        expiresAt: nowMs() + ttl * 1000,
      });
      setNowTick(nowMs());
      setNotice('Код отправлен в Telegram. Введите 6 цифр, чтобы обновить подписку Podkop.');
    } catch (err) {
      setActionError(actionErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePress = () => {
    const url = urlInput.trim();

    if (!keyReady) {
      setActionError('Сначала сохраните write-passkey в разделе «Управление роутером».');
      return;
    }
    if (!updateSupported) {
      setActionError(
        'Обновление подписки с этого роутера пока отключено: безопасная версия helper не установлена. Список серверов и проверка задержек работают.',
      );
      return;
    }
    if (!url && !podkop?.subscription.configured) {
      setActionError('Вставьте URL подписки.');
      return;
    }
    if (url && !/^https:\/\/[!-~]+$/.test(url)) {
      setActionError('URL подписки должен начинаться с https:// и не содержать пробелов.');
      return;
    }
    if (url.length > 2048) {
      setActionError('Слишком длинный URL подписки.');
      return;
    }

    Alert.alert(
      'Обновить подписку Podkop?',
      'Роутер скачает подписку, заменит список серверов и перезапустит Podkop. Возможен короткий перерыв VPN и DNS. Понадобится код из Telegram.',
      [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Продолжить', style: 'destructive', onPress: () => void requestUpdate(url) },
      ],
    );
  };

  const requestZapret = async (
    action: 'zapret_apply' | 'zapret_restore',
    target: string | undefined,
    label: string,
  ) => {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    setCode('');
    try {
      const result = await requestAction(baseUrl, writeKey, action, target);
      if (!result.requires_code || !result.request_id) {
        setActionError('Сервер не запросил код подтверждения — действие не выполнено.');
        return;
      }
      const ttl = result.expires_in ?? 120;
      setPending({
        requestId: result.request_id,
        kind: 'zapret',
        label,
        expiresAt: nowMs() + ttl * 1000,
      });
      setNowTick(nowMs());
      setNotice(`Код отправлен в Telegram. Введите 6 цифр для действия: ${label}.`);
    } catch (err) {
      setActionError(actionErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleZapretPreset = (presetId: string, presetLabel: string) => {
    if (!keyReady) {
      setActionError('Сначала сохраните write-passkey в разделе «Управление роутером».');
      return;
    }
    if (!applySupported) {
      setActionError(
        'Применение стратегий Zapret с этого роутера пока отключено: безопасный helper не установлен.',
      );
      return;
    }
    Alert.alert(
      `Применить стратегию «${presetLabel}»?`,
      'Настройки Zapret будут сброшены к выбранному встроенному пресету, сервис перезапустится. Исходная конфигурация сохранится в резервной копии — её можно вернуть на этом экране. Понадобится код из Telegram.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Применить',
          style: 'destructive',
          onPress: () => void requestZapret('zapret_apply', presetId, `применение стратегии Zapret ${presetLabel}`),
        },
      ],
    );
  };

  const handleZapretRestore = () => {
    if (!keyReady) {
      setActionError('Сначала сохраните write-passkey в разделе «Управление роутером».');
      return;
    }
    if (!applySupported) {
      setActionError(
        'Применение стратегий Zapret с этого роутера пока отключено: безопасный helper не установлен.',
      );
      return;
    }
    if (!zapret?.backup?.available) {
      setActionError('Сохранённой исходной конфигурации Zapret нет.');
      return;
    }
    Alert.alert(
      'Вернуть исходную настройку Zapret?',
      `Текущая стратегия будет заменена сохранённой исходной конфигурацией${
        zapret.backup.comment ? ` (${zapret.backup.comment})` : ''
      }. Сервис перезапустится. Понадобится код из Telegram.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Вернуть',
          style: 'destructive',
          onPress: () => void requestZapret('zapret_restore', undefined, 'возврат исходной настройки Zapret'),
        },
      ],
    );
  };

  const handleConfirm = async () => {
    if (!pending || expired) return;

    const trimmed = code.trim();
    if (!/^\d{6}$/.test(trimmed)) {
      setActionError('Введите 6 цифр из сообщения Telegram.');
      return;
    }

    const current = pending;
    setBusy(true);
    setActionError(null);
    try {
      await confirmAction(baseUrl, writeKey, current.requestId, trimmed, current.kind === 'podkop' ? 70000 : 20000);
      setPending(null);
      setCode('');
      if (current.kind === 'podkop') {
        setUrlInput('');
        setNotice('Обновление подписки запущено. Это может занять до минуты…');
        void loadPodkop();
      } else {
        setNotice('Применение стратегии Zapret запущено…');
        void loadZapret();
      }
    } catch (err) {
      if (err instanceof ApiError && (err.kind === 'network' || err.kind === 'timeout')) {
        setPending(null);
        setCode('');
        setNotice('Соединение прервано. Возможно, команда выполнена — обновляем состояние…');
        if (current.kind === 'podkop') void loadPodkop();
        else void loadZapret();
      } else {
        setActionError(actionErrorMessage(err));
        if (err instanceof ApiError && (err.code === 'expired_or_missing' || err.code === 'too_many_attempts')) {
          setPending(null);
          setCode('');
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Обход" subtitle="Podkop и Zapret" requiresData={false} back>
      <Card colors={colors} style={styles.hero}>
        <View style={styles.heroHead}>
          <View style={[styles.heroIcon, { backgroundColor: colors.violetSoft }]}>
            <Ionicons name="shield-half-outline" size={22} color={colors.violet} />
          </View>
          <View style={styles.heroCopy}>
            <Text style={[styles.heroEyebrow, { color: colors.muted }]}>PODKOP</Text>
            <Text style={[styles.heroTitle, { color: colors.text }]} numberOfLines={1}>
              {podkop ? `${podkop.node_count} ${pluralNodes(podkop.node_count)}` : 'Состояние'}
            </Text>
            <Text style={[styles.heroSub, { color: colors.muted }]} numberOfLines={1}>
              {podkop
                ? podkop.clash_api
                  ? 'Clash API доступен · URL-test'
                  : 'Clash API недоступен · узлы не проверены'
                : status === 'online'
                  ? 'Подключение к роутеру…'
                  : 'Роутер недоступен'}
            </Text>
          </View>
          <Pressable
            onPress={handleRefreshAll}
            disabled={loading || zapretLoading}
            accessibilityRole="button"
            accessibilityLabel="Обновить состояние Podkop"
            hitSlop={8}
            style={({ pressed }) => [
              styles.heroRefresh,
              { backgroundColor: colors.surface2, borderColor: colors.border, opacity: pressed ? 0.6 : 1 },
            ]}
          >
            {loading || zapretLoading ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <Ionicons name="refresh-outline" size={17} color={colors.textSoft} />
            )}
          </Pressable>
        </View>

        <View style={styles.heroFacts}>
          <Fact
            colors={colors}
            label="Выбран"
            value={selectedNode ? selectedNode.label : '—'}
          />
          <Fact
            colors={colors}
            label="Подписка"
            value={podkop ? (podkop.subscription.configured ? 'настроена' : 'не настроена') : '—'}
          />
          <Fact
            colors={colors}
            label="Обновлена"
            value={podkop?.subscription.updated_at ? formatTime(podkop.subscription.updated_at) : '—'}
          />
        </View>
        {selectedNode ? (
          <View style={styles.heroPillRow}>
            <LivePill colors={colors} label={selectedNode.label} tone="accent" />
            <LivePill
              colors={colors}
              label={manualMode ? 'вручную' : 'автовыбор'}
              tone={manualMode ? 'amber' : 'blue'}
            />
            {podkop?.tested ? (
              <Text style={[styles.heroHint, { color: colors.muted }]}>
                {aliveCount} из {podkop.node_count} отвечают
              </Text>
            ) : null}
          </View>
        ) : null}
      </Card>

      {loadError ? (
        <View style={[styles.banner, { backgroundColor: colors.redSoft, borderColor: colors.border }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.red} />
          <Text style={[styles.bannerText, { color: colors.red }]}>{loadError}</Text>
        </View>
      ) : null}
      {actionError ? (
        <View style={[styles.banner, { backgroundColor: colors.redSoft, borderColor: colors.border }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.red} />
          <Text style={[styles.bannerText, { color: colors.red }]}>{actionError}</Text>
        </View>
      ) : null}
      {notice ? (
        <View style={[styles.banner, { backgroundColor: colors.accentSoft, borderColor: colors.border }]}>
          <Ionicons name="checkmark-circle-outline" size={16} color={colors.accent} />
          <Text style={[styles.bannerText, { color: colors.accent }]}>{notice}</Text>
        </View>
      ) : null}
      {updating ? (
        <View style={[styles.banner, { backgroundColor: colors.blueSoft, borderColor: colors.border }]}>
          <ActivityIndicator size="small" color={colors.blue} />
          <Text style={[styles.bannerText, { color: colors.blue }]}>
            Обновление подписки: {UPDATE_PHASE_LABELS[podkop?.subscription.update_phase ?? ''] ?? 'выполняется'}…
            Не закрывайте приложение и не выключайте роутер.
          </Text>
        </View>
      ) : podkop?.subscription.update_error ? (
        <View style={[styles.banner, { backgroundColor: colors.redSoft, borderColor: colors.border }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.red} />
          <Text style={[styles.bannerText, { color: colors.red }]}>
            Ошибка обновления: {updateErrorText(podkop.subscription.update_error)}
          </Text>
        </View>
      ) : null}

      <SectionHeader
        colors={colors}
        title="Серверы"
        actionLabel={pinging ? 'Проверяем…' : 'Проверить все'}
        onAction={() => void handlePing()}
      />
      <Text style={[styles.sectionHint, { color: colors.muted }]}>
        Задержка — URL-test через прокси. Нажмите на узел, чтобы переключиться на него; «Автовыбор» вернёт выбор Podkop.
      </Text>

      {nodes.length ? (
        nodes.map((node) => {
          const state = nodeStatus(node, podkop?.tested ?? false);
          const disabled = node.selected || switching != null || updating || pending != null || pinging;
          return (
            <Pressable
              key={node.tag}
              onPress={() => void handleSelectNode(node)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={node.selected ? `${node.label}: выбран` : `Переключиться на ${node.label}`}
              accessibilityState={{ selected: node.selected, disabled }}
              style={({ pressed }) => [{ opacity: disabled ? 1 : pressed ? 0.72 : 1 }]}
            >
              <Card colors={colors} style={[styles.nodeCard, node.selected ? { borderColor: colors.accent + '55' } : null]}>
                <View style={styles.nodeHead}>
                  <Text style={[styles.nodeLabel, { color: colors.text }]} numberOfLines={1}>
                    {node.label}
                  </Text>
                  <LivePill colors={colors} label={state.label} tone={state.tone} />
                </View>
                <View style={styles.nodeMetaRow}>
                  <Text style={[styles.nodeTag, { color: colors.muted }]} numberOfLines={1}>
                    {node.tag}
                    {node.component ? ` · ${node.component}` : ''}
                  </Text>
                  {node.selected ? (
                    <LivePill colors={colors} label="выбран" tone="blue" />
                  ) : switching === node.tag ? (
                    <ActivityIndicator size="small" color={colors.muted} />
                  ) : (
                    <Ionicons name="chevron-forward" size={15} color={colors.faint} />
                  )}
                </View>
              </Card>
            </Pressable>
          );
        })
      ) : (
        <Card colors={colors} style={styles.emptyCard}>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>
            {podkop ? 'Podkop не вернул список серверов' : 'Нет данных Podkop'}
          </Text>
          <Text style={[styles.emptyText, { color: colors.muted }]}>
            {podkop
              ? 'Проверьте, что в Podkop включён режим URL-test и добавлены VLESS-ссылки, затем обновите состояние.'
              : 'Нажмите «Обновить» на карточке выше или проверьте соединение с роутером.'}
          </Text>
        </Card>
      )}

      {manualMode ? (
        <Pressable
          onPress={() => void handleAutoSelect()}
          disabled={switching != null || updating || pending != null}
          accessibilityRole="button"
          accessibilityLabel="Вернуть автовыбор сервера"
          style={({ pressed }) => [
            styles.updateButton,
            {
              backgroundColor: colors.surface2,
              borderColor: colors.border,
              opacity: switching != null || updating || pending != null ? 0.45 : pressed ? 0.75 : 1,
            },
          ]}
        >
          {switching === 'auto' ? (
            <ActivityIndicator size="small" color={colors.textSoft} />
          ) : (
            <Ionicons name="sync-outline" size={16} color={colors.textSoft} />
          )}
          <Text style={[styles.updateText, { color: colors.textSoft }]}>Вернуть автовыбор (URL-test)</Text>
        </Pressable>
      ) : null}

      {podkop && podkop.subscription.state_matches === false && podkop.node_count > 0 ? (
        <Text style={[styles.footnote, { color: colors.muted }]}>
          Список изменён вручную — метки взяты из текущих ссылок Podkop.
        </Text>
      ) : null}

      {podkop?.subscription.finalmask_skipped ? (
        <Text style={[styles.footnote, { color: colors.muted }]}>
          {podkop.subscription.finalmask_skipped} узлов с finalmask несовместимы с Podkop и пропущены.
          {podkop.subscription.candidate_count != null
            ? ` Совместимых outbound’ов: ${podkop.subscription.candidate_count}.`
            : ''}
        </Text>
      ) : null}

      <SectionHeader colors={colors} title="Подписка" meta="URL остаётся на роутере" />
      <Card colors={colors} style={styles.subCard}>
        <Text style={[styles.hint, { color: colors.muted }]}>
          URL хранится на роутере и не возвращается в приложение. Пустое поле — использовать сохранённый URL.
        </Text>
        <View style={[styles.inputRow, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
          <TextInput
            value={urlInput}
            onChangeText={setUrlInput}
            secureTextEntry={!showUrl}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            placeholder={podkop?.subscription.configured ? 'URL сохранён — можно оставить пустым' : 'https://…'}
            placeholderTextColor={colors.faint}
            selectionColor={colors.accent}
            style={[styles.urlInput, { color: colors.text }]}
          />
          <Pressable
            onPress={() => setShowUrl((value) => !value)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={showUrl ? 'Скрыть URL подписки' : 'Показать URL подписки'}
          >
            <Ionicons name={showUrl ? 'eye-off-outline' : 'eye-outline'} size={18} color={colors.muted} />
          </Pressable>
        </View>
        <Pressable
          onPress={handleUpdatePress}
          disabled={actionsDisabled}
          accessibilityRole="button"
          accessibilityLabel="Обновить подписку Podkop"
          style={({ pressed }) => [
            styles.updateButton,
            {
              backgroundColor: colors.amberSoft,
              borderColor: colors.amber + '44',
              opacity: actionsDisabled ? 0.45 : pressed ? 0.75 : 1,
            },
          ]}
        >
          {busy ? (
            <ActivityIndicator size="small" color={colors.amber} />
          ) : (
            <Ionicons name="cloud-download-outline" size={16} color={colors.amber} />
          )}
          <Text style={[styles.updateText, { color: colors.amber }]}>Обновить подписку</Text>
        </Pressable>
        <Text style={[styles.hint, { color: colors.muted }]}>
          Нужен код из Telegram. Кандидат проверяется sing-box; при ошибке — откат. Podkop перезапустится.
          {!keyReady ? ' Write-passkey пока не сохранён.' : ''}
        </Text>
        {!updateSupported ? (
          <Text style={[styles.hint, { color: colors.amber, marginTop: 7 }]}>
            Обновление подписки пока отключено: на роутере не установлена безопасная версия helper. Чтение
            списка узлов и проверка задержек доступны.
          </Text>
        ) : null}
        {podkop?.subscription.updated_at ? (
          <Text style={[styles.savedNote, { color: colors.muted }]}>
            Последнее успешное обновление: {new Date(podkop.subscription.updated_at * 1000).toLocaleString('ru-RU')}
          </Text>
        ) : null}
      </Card>

      {pending ? (
        <Card colors={colors} style={[styles.pendingCard, { borderColor: colors.amber + '55' }]}>
          <View style={styles.pendingHead}>
            <Text style={[styles.pendingTitle, { color: colors.text }]} numberOfLines={2}>
              Подтверждение: {pending.label}
            </Text>
            <Text style={[styles.pendingTimer, { color: expired ? colors.red : colors.amber }]}>
              {expired ? 'истёк' : `${remaining} с`}
            </Text>
          </View>
          <Text style={[styles.hint, { color: colors.muted }]}>
            Код отправлен в Telegram-бот. Без правильного кода настройки не изменятся.
          </Text>
          <View style={[styles.codeRow, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
            <Ionicons name="keypad-outline" size={18} color={colors.muted} />
            <TextInput
              value={code}
              onChangeText={(value) => setCode(value.replace(/[^0-9]/g, '').slice(0, 6))}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="000000"
              placeholderTextColor={colors.faint}
              selectionColor={colors.accent}
              style={[styles.codeInput, { color: colors.text }]}
            />
          </View>
          <View style={styles.pendingButtons}>
            <Pressable
              onPress={() => void handleConfirm()}
              disabled={busy || expired || code.length !== 6}
              style={({ pressed }) => [
                styles.confirmButton,
                {
                  backgroundColor: colors.accent,
                  opacity: busy || expired || code.length !== 6 ? 0.45 : pressed ? 0.8 : 1,
                },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.bg} />
              ) : (
                <Ionicons name="checkmark" size={17} color={colors.bg} />
              )}
              <Text style={[styles.confirmText, { color: colors.bg }]}>Подтвердить</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setPending(null);
                setCode('');
                setActionError(null);
              }}
              disabled={busy}
              style={({ pressed }) => [
                styles.cancelButton,
                { borderColor: colors.border, backgroundColor: colors.surface2, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text style={[styles.secondaryText, { color: colors.textSoft }]}>Отмена</Text>
            </Pressable>
          </View>
        </Card>
      ) : null}

      <SectionHeader
        colors={colors}
        title="Zapret"
        actionLabel={zapretLoading ? 'Обновляем…' : 'Обновить'}
        onAction={() => void loadZapret()}
      />
      {applying ? (
        <View style={[styles.banner, { backgroundColor: colors.blueSoft, borderColor: colors.border }]}>
          <ActivityIndicator size="small" color={colors.blue} />
          <Text style={[styles.bannerText, { color: colors.blue }]}>
            Zapret: {ZAPRET_PHASE_LABELS[zapret?.apply_phase ?? ''] ?? 'выполняется'}…
          </Text>
        </View>
      ) : zapret?.apply_error ? (
        <View style={[styles.banner, { backgroundColor: colors.redSoft, borderColor: colors.border }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.red} />
          <Text style={[styles.bannerText, { color: colors.red }]}>
            Ошибка Zapret: {zapretErrorText(zapret.apply_error)}
          </Text>
        </View>
      ) : null}
      {zapretError ? (
        <Card colors={colors} style={styles.emptyCard}>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Zapret недоступен</Text>
          <Text style={[styles.emptyText, { color: colors.muted }]}>{zapretError}</Text>
        </Card>
      ) : zapret ? (
        <>
          <Card colors={colors} style={styles.zapretCard}>
            <View style={styles.zapretHead}>
              <View style={[styles.heroIcon, { backgroundColor: colors.amberSoft }]}>
                <Ionicons name="flash-outline" size={21} color={colors.amber} />
              </View>
              <View style={styles.heroCopy}>
                <Text style={[styles.heroEyebrow, { color: colors.muted }]}>NFQWS</Text>
                <Text style={[styles.heroTitle, { color: colors.text }]} numberOfLines={1}>
                  {zapret.service.nfqws_running ? 'Запущен' : 'Остановлен'}
                </Text>
                <Text style={[styles.heroSub, { color: colors.muted }]} numberOfLines={1}>
                  {zapret.active.comment ?? 'стратегия не указана'}
                </Text>
              </View>
              <LivePill
                colors={colors}
                label={zapret.service.running ? 'running' : 'inactive'}
                tone={zapret.service.running ? 'accent' : 'muted'}
              />
            </View>
            <View style={styles.zapretFacts}>
              <Fact colors={colors} label="Режим" value={zapret.active.mode_filter ?? '—'} />
              <Fact
                colors={colors}
                label="Автозагрузка"
                value={zapret.service.enabled ? 'включена' : 'выключена'}
              />
              <Fact colors={colors} label="TCP" value={zapret.active.ports_tcp ?? '—'} />
              <Fact colors={colors} label="UDP" value={zapret.active.ports_udp ?? '—'} />
            </View>
          </Card>
          <Text style={[styles.sectionHint, { color: colors.muted, marginTop: 10 }]}>
            Встроенные стратегии Zapret. Нажмите на пресет, чтобы применить его.
          </Text>
          {zapret.presets.map((preset) => {
            const active = zapret.active.strategy === preset.id;
            const disabled = active || zapretBusy;
            return (
              <Pressable
                key={preset.id}
                onPress={() => handleZapretPreset(preset.id, preset.label)}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={active ? `${preset.label}: активна` : `Применить ${preset.label}`}
                accessibilityState={{ selected: active, disabled }}
                style={({ pressed }) => [{ opacity: disabled ? (active ? 1 : 0.5) : pressed ? 0.72 : 1 }]}
              >
                <Card colors={colors} style={[styles.presetCard, active ? { borderColor: colors.amber + '66' } : null]}>
                  <View style={styles.presetHead}>
                    <Text style={[styles.presetLabel, { color: colors.text }]} numberOfLines={1}>
                      {preset.label}
                    </Text>
                    {active ? (
                      <LivePill colors={colors} label="активна" tone="amber" />
                    ) : (
                      <Ionicons name="chevron-forward" size={15} color={colors.faint} />
                    )}
                  </View>
                  <Text style={[styles.presetSummary, { color: colors.muted }]}>{preset.summary}</Text>
                </Card>
              </Pressable>
            );
          })}
          {zapret.apply_supported ? (
            <>
              <Text style={[styles.footnote, { color: colors.muted }]}>
                Настройки Zapret сбрасываются к пресету; исходная конфигурация сохраняется в резервной копии.
                {!keyReady ? ' Сначала сохраните write-passkey.' : ''}
              </Text>
              {zapret.backup?.available ? (
                <Pressable
                  onPress={handleZapretRestore}
                  disabled={zapretBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Вернуть исходную настройку Zapret"
                  style={({ pressed }) => [
                    styles.updateButton,
                    {
                      backgroundColor: colors.surface2,
                      borderColor: colors.border,
                      opacity: zapretBusy ? 0.45 : pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Ionicons name="return-up-back-outline" size={16} color={colors.textSoft} />
                  <Text style={[styles.updateText, { color: colors.textSoft }]}>
                    Вернуть исходную настройку{zapret.backup.comment ? ` (${zapret.backup.comment})` : ''}
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : (
            <View style={[styles.footerNote, { backgroundColor: colors.amberSoft, borderColor: colors.border }]}>
              <Ionicons name="construct-outline" size={18} color={colors.amber} />
              <Text style={[styles.footerText, { color: colors.textSoft }]}>
                Применение пресетов Zapret пока отключено: на роутере не установлен безопасный helper.
                Доступен просмотр статуса и активной стратегии.
              </Text>
            </View>
          )}
        </>
      ) : (
        <Text style={[styles.sectionHint, { color: colors.muted }]}>Загружаем состояние Zapret…</Text>
      )}

      <View style={[styles.footerNote, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
        <Ionicons name="lock-closed-outline" size={18} color={colors.muted} />
        <Text style={[styles.footerText, { color: colors.muted }]}>
          Ключи VLESS/Reality и URL подписки остаются на роутере; приложение получает только метки и задержки.
        </Text>
      </View>
    </Screen>
  );
}

function pluralNodes(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'узел';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'узла';
  return 'узлов';
}

function Fact({
  colors,
  label,
  value,
}: {
  colors: ThemeColors;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.fact}>
      <Text style={[styles.factLabel, { color: colors.muted }]}>{label}</Text>
      <Text style={[styles.factValue, { color: colors.textSoft }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderRadius: radius.cardSmall,
    paddingHorizontal: 14,
    paddingTop: 13,
    paddingBottom: 12,
    shadowOffset: { width: 0, height: 7 },
    shadowRadius: 16,
  },
  heroHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heroIcon: {
    width: 42,
    height: 42,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
  },
  heroEyebrow: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  heroTitle: {
    marginTop: 2,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  heroSub: {
    marginTop: 2,
    fontSize: 10.5,
    lineHeight: 14,
  },
  heroRefresh: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroFacts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  fact: {
    flexGrow: 1,
    flexBasis: 96,
    minWidth: 0,
  },
  factLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  factValue: {
    marginTop: 3,
    fontSize: 11.5,
    fontWeight: '600',
  },
  heroPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    flexWrap: 'wrap',
  },
  heroHint: {
    fontSize: 10,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 10,
  },
  bannerText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
  sectionHint: {
    fontSize: 10.5,
    lineHeight: 15,
    marginBottom: 9,
  },
  nodeCard: {
    borderRadius: radius.cardSmall,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    paddingVertical: 11,
    marginBottom: 8,
  },
  nodeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  nodeLabel: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
  },
  nodeMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 6,
  },
  nodeTag: {
    flex: 1,
    fontSize: 9.5,
    fontFamily: monoFont,
  },
  emptyCard: {
    borderRadius: radius.cardSmall,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  emptyTitle: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  emptyText: {
    marginTop: 5,
    fontSize: 10.5,
    lineHeight: 15,
  },
  footnote: {
    marginTop: 2,
    marginBottom: 2,
    fontSize: 10,
    lineHeight: 14,
  },
  zapretCard: {
    borderRadius: radius.cardSmall,
    paddingHorizontal: 14,
    paddingTop: 13,
    paddingBottom: 12,
    shadowOffset: { width: 0, height: 7 },
    shadowRadius: 16,
  },
  zapretHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  zapretFacts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  presetCard: {
    borderRadius: radius.cardSmall,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
    paddingVertical: 10,
    marginBottom: 7,
  },
  presetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  presetLabel: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
  },
  presetSummary: {
    marginTop: 4,
    fontSize: 10,
    lineHeight: 14,
  },
  subCard: {
    borderRadius: radius.cardSmall,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 11,
  },
  hint: {
    fontSize: 10.5,
    lineHeight: 15,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingHorizontal: 11,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 43,
  },
  urlInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 10,
    fontSize: 11,
    fontFamily: monoFont,
  },
  updateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 9,
    marginBottom: 9,
    paddingVertical: 10,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  updateText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  savedNote: {
    marginTop: 7,
    fontSize: 10,
  },
  pendingCard: {
    borderRadius: radius.cardSmall,
    paddingHorizontal: 14,
    paddingTop: 13,
    paddingBottom: 12,
    marginTop: 10,
    marginBottom: 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pendingHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  pendingTitle: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 17,
  },
  pendingTimer: {
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 9,
    paddingHorizontal: 12,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 46,
  },
  codeInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: 7,
    fontVariant: ['tabular-nums'],
  },
  pendingButtons: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  confirmButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    borderRadius: radius.button,
  },
  confirmText: {
    fontSize: 12,
    fontWeight: '700',
  },
  secondaryText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  cancelButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
    marginTop: 14,
    marginBottom: 4,
    padding: 12,
    borderRadius: radius.cardSmall,
    borderWidth: StyleSheet.hairlineWidth,
  },
  footerText: {
    flex: 1,
    fontSize: 10.5,
    lineHeight: 15,
  },
});
