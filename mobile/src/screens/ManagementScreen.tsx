import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { ApiError, confirmAction, requestAction, type ActionName } from '../api/client';
import { Screen } from '../components/Screen';
import { Card, SectionHeader, type Tone } from '../components/ui';
import { actionErrorMessage } from '../lib/actionError';
import { initials } from '../lib/format';
import { useDashboard } from '../state/DashboardProvider';
import { monoFont, radius } from '../theme/tokens';
import type { WifiClient } from '../types/api';

interface PendingAction {
  requestId: string;
  action: ActionName;
  target?: string;
  label: string;
  expiresAt: number;
}

function nowMs(): number {
  return Date.now();
}

const HEAVY_ACTIONS: { action: ActionName; target?: string; label: string; description: string; tone: Tone }[] = [
  {
    action: 'wan_reconnect',
    label: 'Переподключить WAN',
    description: 'Опустить и поднять WAN. Интернет пропадёт на несколько секунд.',
    tone: 'amber',
  },
  {
    action: 'service_restart',
    target: 'dnsmasq',
    label: 'Перезапустить DNS',
    description: 'Служба dnsmasq. Короткий перерыв разрешения имён.',
    tone: 'amber',
  },
  {
    action: 'service_restart',
    target: 'firewall',
    label: 'Перезапустить firewall',
    description: 'Правила firewall будут применены заново.',
    tone: 'amber',
  },
  {
    action: 'service_restart',
    target: 'odhcpd',
    label: 'Перезапустить DHCP',
    description: 'Служба odhcpd (DHCP/DHCPv6).',
    tone: 'amber',
  },
  {
    action: 'wifi_radio_restart',
    target: 'radio0',
    label: 'Перезапустить Wi-Fi радио 0',
    description: 'Клиенты этого радио отключатся на несколько секунд.',
    tone: 'amber',
  },
  {
    action: 'wifi_radio_restart',
    target: 'radio1',
    label: 'Перезапустить Wi-Fi радио 1',
    description: 'Клиенты этого радио отключатся на несколько секунд.',
    tone: 'amber',
  },
  {
    action: 'reboot',
    label: 'Перезагрузить роутер',
    description: 'Полная перезагрузка. VPN и Wi-Fi пропадут на 30–60 секунд.',
    tone: 'red',
  },
];

export function ManagementScreen() {
  const { data, colors, writeKey, saveWriteKey, refresh, connection, settings } = useDashboard();
  const baseUrl = connection?.baseUrl ?? settings.lanUrl;
  const clients = data?.clients ?? [];
  const router = useRouter();

  const [keyInput, setKeyInput] = useState(writeKey);
  const [showKey, setShowKey] = useState(false);
  const [keySaved, setKeySaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [code, setCode] = useState('');
  const [nowTick, setNowTick] = useState(() => nowMs());

  const keyReady = writeKey.trim().length > 0;
  const remaining = pending ? Math.max(0, Math.ceil((pending.expiresAt - nowTick) / 1000)) : 0;
  const expired = pending != null && remaining <= 0;
  const actionsDisabled = busy || !keyReady || pending != null;

  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => setNowTick(nowMs()), 1000);
    return () => clearInterval(timer);
  }, [pending]);

  const handleSaveKey = async () => {
    const value = keyInput.trim();
    if (!value) {
      setError('Введите write-passkey.');
      return;
    }

    try {
      await saveWriteKey(value);
      setKeySaved(true);
      setPending(null);
      setCode('');
      setError(null);
      setNotice('Write-passkey сохранён в защищённом хранилище устройства.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить passkey.');
    }
  };

  const startHeavy = async (action: ActionName, target: string | undefined, label: string) => {
    if (!keyReady) {
      setError('Сначала сохраните write-passkey.');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    setCode('');

    try {
      const result = await requestAction(baseUrl, writeKey, action, target);
      if (!result.requires_code || !result.request_id) {
        setError('Сервер не запросил код подтверждения — действие не выполнено.');
        return;
      }

      const ttl = result.expires_in ?? 120;
      setPending({
        requestId: result.request_id,
        action,
        target,
        label,
        expiresAt: nowMs() + ttl * 1000,
      });
      setNowTick(nowMs());
      setNotice(`Код отправлен в Telegram. Введите 6 цифр для действия: ${label}.`);
    } catch (err) {
      setError(actionErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!pending || expired) return;

    const trimmed = code.trim();
    if (!/^\d{6}$/.test(trimmed)) {
      setError('Введите 6 цифр из сообщения Telegram.');
      return;
    }

    const current = pending;
    setBusy(true);
    setError(null);

    try {
      const result = await confirmAction(baseUrl, writeKey, current.requestId, trimmed);
      setPending(null);
      setCode('');
      setNotice(
        result.accepted
          ? `${current.label}: команда принята. Роутер может быть временно недоступен.`
          : `${current.label}: выполнено.`,
      );
      setNowTick(nowMs());
      void refresh();
    } catch (err) {
      if (err instanceof ApiError && (err.kind === 'network' || err.kind === 'timeout')) {
        setPending(null);
        setCode('');
        setNotice(`${current.label}: соединение прервано. Возможно, команда выполнена; проверяем состояние роутера.`);
        void refresh();
      } else {
        setError(actionErrorMessage(err));
        if (err instanceof ApiError && (err.code === 'expired_or_missing' || err.code === 'too_many_attempts')) {
          setPending(null);
          setCode('');
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleKick = (client: WifiClient) => {
    if (!keyReady) {
      setError('Сначала сохраните write-passkey.');
      return;
    }

    const name = client.hostname?.trim() || 'клиент без имени';
    Alert.alert('Отключить Wi-Fi клиента?', `${name}\n${client.mac}`, [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Отключить',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setBusy(true);
            setError(null);
            setNotice(null);
            try {
              const result = await requestAction(baseUrl, writeKey, 'client_kick', client.iface, client.mac);
              if (!result.executed) {
                setError('Роутер не выполнил действие.');
                return;
              }
              setNotice(`Клиент ${name} отключён от Wi-Fi.`);
              void refresh();
            } catch (err) {
              setError(actionErrorMessage(err));
            } finally {
              setBusy(false);
            }
          })();
        },
      },
    ]);
  };

  return (
    <Screen title="Управление" subtitle="Действия на роутере" requiresData={false} back>
      <View style={styles.routeLine}>
        <Ionicons name="shield-checkmark-outline" size={14} color={colors.muted} />
        <Text style={[styles.routeText, { color: colors.muted }]} numberOfLines={2}>
          Команды идут через {connection?.source === 'vpn' ? 'VPN' : connection?.source === 'lan' ? 'LAN' : 'текущий маршрут'} ·{' '}
          <Text style={[styles.mono, { color: colors.textSoft }]}>{baseUrl}</Text>
        </Text>
      </View>

      {!keyReady ? (
        <View style={[styles.banner, { backgroundColor: colors.amberSoft, borderColor: colors.border }]}>
          <Ionicons name="key-outline" size={16} color={colors.amber} />
          <Text style={[styles.bannerText, { color: colors.textSoft }]}>
            Действия выключены: сначала сохраните отдельный write-passkey.
          </Text>
        </View>
      ) : null}

      <SectionHeader colors={colors} title="Write-passkey" meta="SecureStore" />
      <Card colors={colors} style={styles.keyCard}>
        <Text style={[styles.hint, { color: colors.muted }]}>
          Отдельный ключ только для действий; read-токен для чтения не подходит. Взять на роутере:
          {' '}
          <Text style={[styles.mono, { color: colors.textSoft }]}>cat /etc/ucode-dashboard/write_token</Text>
        </Text>
        <View style={[styles.inputRow, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
          <TextInput
            value={keyInput}
            onChangeText={setKeyInput}
            secureTextEntry={!showKey}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Вставьте write-passkey"
            placeholderTextColor={colors.faint}
            selectionColor={colors.accent}
            style={[styles.keyInput, { color: colors.text }]}
          />
          <Pressable onPress={() => setShowKey((value) => !value)} hitSlop={10} accessibilityRole="button" accessibilityLabel={showKey ? 'Скрыть passkey' : 'Показать passkey'}>
            <Ionicons name={showKey ? 'eye-off-outline' : 'eye-outline'} size={18} color={colors.muted} />
          </Pressable>
        </View>
        <Pressable
          onPress={() => void handleSaveKey()}
          style={({ pressed }) => [
            styles.secondaryButton,
            { backgroundColor: colors.surface2, borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Ionicons name="save-outline" size={15} color={colors.textSoft} />
          <Text style={[styles.secondaryText, { color: colors.textSoft }]}>Сохранить passkey</Text>
        </Pressable>
        {keySaved && keyReady ? (
          <Text style={[styles.savedNote, { color: colors.accent }]}>Passkey сохранён в защищённом хранилище устройства.</Text>
        ) : null}
      </Card>

      {error ? (
        <View style={[styles.banner, { backgroundColor: colors.redSoft, borderColor: colors.border }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.red} />
          <Text style={[styles.bannerText, { color: colors.red }]}>{error}</Text>
        </View>
      ) : null}
      {notice ? (
        <View style={[styles.banner, { backgroundColor: colors.accentSoft, borderColor: colors.border }]}>
          <Ionicons name="checkmark-circle-outline" size={16} color={colors.accent} />
          <Text style={[styles.bannerText, { color: colors.accent }]}>{notice}</Text>
        </View>
      ) : null}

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
            Код отправлен в Telegram-бот. Без правильного кода действие не выполняется.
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
              {busy ? <ActivityIndicator size="small" color={colors.bg} /> : <Ionicons name="checkmark" size={17} color={colors.bg} />}
              <Text style={[styles.confirmText, { color: colors.bg }]}>Подтвердить</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setPending(null);
                setCode('');
                setError(null);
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

      <SectionHeader colors={colors} title="Обход" meta="Podkop · Zapret" />
      <Pressable
        onPress={() => router.push('/bypass')}
        accessibilityRole="button"
        accessibilityLabel="Открыть экран обхода блокировок"
        style={({ pressed }) => [styles.actionCard, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.72 : 1 }]}
      >
        <View style={[styles.actionMark, { backgroundColor: colors.violetSoft }]}>
          <Ionicons name="shield-half-outline" size={16} color={colors.violet} />
        </View>
        <View style={styles.actionCopy}>
          <Text style={[styles.actionTitle, { color: colors.text }]}>Серверы Podkop и Zapret</Text>
          <Text style={[styles.actionDesc, { color: colors.muted }]}>
            Узлы, задержка URL-test, подписка и статус Zapret.
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.faint} />
      </Pressable>

      <SectionHeader colors={colors} title="Действия" meta="код из Telegram" />
      <Text style={[styles.sectionHint, { color: colors.muted }]}>
        Тяжёлые действия сначала запрашивают одноразовый код: он придёт в Telegram-бот. Код действует 2 минуты, попыток — 5.
      </Text>

      {HEAVY_ACTIONS.map((item) => {
        const danger = item.action === 'reboot';
        return (
          <Pressable
            key={`${item.action}-${item.target ?? ''}`}
            onPress={() => void startHeavy(item.action, item.target, item.label)}
            disabled={actionsDisabled}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            style={({ pressed }) => [
              styles.actionCard,
              {
                backgroundColor: colors.surface,
                borderColor: danger ? colors.red + '44' : colors.border,
                opacity: actionsDisabled ? 0.45 : pressed ? 0.72 : 1,
              },
            ]}
          >
            <View style={[styles.actionMark, { backgroundColor: danger ? colors.redSoft : colors.amberSoft }]}>
              <Ionicons name={danger ? 'power-outline' : 'play-outline'} size={16} color={danger ? colors.red : colors.amber} />
            </View>
            <View style={styles.actionCopy}>
              <Text style={[styles.actionTitle, { color: colors.text }]}>{item.label}</Text>
              <Text style={[styles.actionDesc, { color: colors.muted }]}>{item.description}</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.faint} />
          </Pressable>
        );
      })}

      <SectionHeader colors={colors} title="Wi-Fi клиенты" meta="без кода" />
      <Card colors={colors} style={styles.clientsCard}>
        {clients.length ? (
          <>
            <Text style={[styles.hint, { color: colors.muted }]}>
              Отключить клиента от Wi-Fi. Выполняется сразу после подтверждения и требует только write-passkey.
            </Text>
            {clients.map((client) => (
              <Pressable
                key={`${client.mac}-${client.iface}`}
                onPress={() => handleKick(client)}
                disabled={actionsDisabled}
                accessibilityRole="button"
                accessibilityLabel={`Отключить ${client.hostname ?? client.mac}`}
                style={({ pressed }) => [
                  styles.clientRow,
                  {
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: colors.border,
                    opacity: actionsDisabled ? 0.45 : pressed ? 0.7 : 1,
                  },
                ]}
              >
                <View style={[styles.avatar, { backgroundColor: colors.surface2 }]}>
                  <Text style={[styles.avatarText, { color: colors.textSoft }]}>{initials(client.hostname?.trim() || 'Без имени')}</Text>
                </View>
                <View style={styles.clientCopy}>
                  <Text style={[styles.clientName, { color: colors.text }]} numberOfLines={1}>
                    {client.hostname?.trim() || 'Клиент без имени'}
                  </Text>
                  <Text style={[styles.clientSub, { color: colors.muted }]} numberOfLines={1}>
                    {client.ip ?? 'без IP'} · {client.mac}
                  </Text>
                </View>
                <Ionicons name="close-circle-outline" size={19} color={colors.muted} />
              </Pressable>
            ))}
          </>
        ) : (
          <Text style={[styles.hint, { color: colors.muted }]}>
            Нет данных о клиентах. Отключение клиентов станет доступно после успешного опроса роутера.
          </Text>
        )}
      </Card>

      <View style={[styles.footerNote, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
        <Ionicons name="information-circle-outline" size={20} color={colors.muted} />
        <Text style={[styles.footerText, { color: colors.muted }]}>
          Тяжёлые действия — только с кодом из Telegram. Если роутер не отвечает после подтверждения,
          проверьте статус на «Обзоре».
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  routeLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    marginBottom: 10,
  },
  routeText: {
    flex: 1,
    fontSize: 10.5,
    lineHeight: 15,
  },
  mono: {
    fontFamily: monoFont,
    letterSpacing: -0.2,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 9,
  },
  bannerText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
  keyCard: {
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
  keyInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 10,
    fontSize: 12,
    fontFamily: monoFont,
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 9,
    paddingVertical: 10,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  secondaryText: {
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
  cancelButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  sectionHint: {
    fontSize: 10.5,
    lineHeight: 15,
    marginBottom: 9,
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.cardSmall,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 8,
  },
  actionMark: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCopy: {
    flex: 1,
    minWidth: 0,
  },
  actionTitle: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  actionDesc: {
    marginTop: 3,
    fontSize: 10,
    lineHeight: 14,
  },
  clientsCard: {
    borderRadius: radius.cardSmall,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 4,
  },
  clientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 9,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 10,
    fontWeight: '700',
  },
  clientCopy: {
    flex: 1,
    minWidth: 0,
  },
  clientName: {
    fontSize: 12,
    fontWeight: '600',
  },
  clientSub: {
    marginTop: 2,
    fontSize: 9.5,
    fontFamily: monoFont,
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
