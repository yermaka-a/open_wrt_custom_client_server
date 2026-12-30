import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { isValidBaseUrl, normalizeBaseUrl } from '../api/client';
import { Screen } from '../components/Screen';
import { Card, LivePill, SectionHeader, type Tone } from '../components/ui';
import { formatTime } from '../lib/format';
import { useDashboard, type ConnectionStatus } from '../state/DashboardProvider';
import { monoFont, radius, type ThemeColors } from '../theme/tokens';

const INTERVAL_OPTIONS: { label: string; value: number }[] = [
  { label: '5 с', value: 5 },
  { label: '10 с', value: 10 },
  { label: '30 с', value: 30 },
];

const THEME_OPTIONS: { label: string; value: 'dark' | 'light' }[] = [
  { label: 'Тёмная', value: 'dark' },
  { label: 'Светлая', value: 'light' },
];

const STATUS_META: Record<ConnectionStatus, { label: string; tone: Tone }> = {
  loading: { label: 'Подключение', tone: 'blue' },
  online: { label: 'Онлайн', tone: 'accent' },
  offline: { label: 'Нет сети', tone: 'amber' },
  unauthorized: { label: 'Нужен токен', tone: 'red' },
  unconfigured: { label: 'Не настроено', tone: 'muted' },
};

export function SettingsScreen() {
  const {
    settings,
    token,
    colors,
    saveSettings,
    refresh,
    refreshing,
    status,
    connection,
    lastUpdated,
    error,
  } = useDashboard();

  const [lanUrl, setLanUrl] = useState(settings.lanUrl);
  const [vpnUrl, setVpnUrl] = useState(settings.vpnUrl);
  const [apiToken, setApiToken] = useState(token);
  const [intervalSec, setIntervalSec] = useState(settings.intervalSec);
  const [nextTheme, setNextTheme] = useState<'dark' | 'light'>(settings.theme);
  const [showToken, setShowToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const router = useRouter();

  const statusMeta = STATUS_META[status];

  const handleSave = async () => {
    setFormError(null);
    setMessage(null);

    const normalizedLan = normalizeBaseUrl(lanUrl);
    const normalizedVpn = normalizeBaseUrl(vpnUrl);

    if (!isValidBaseUrl(normalizedLan) || !isValidBaseUrl(normalizedVpn)) {
      setFormError('URL должен начинаться с http:// или https://, например http://192.168.1.1:51900');
      return;
    }
    if (!apiToken.trim()) {
      setFormError('Укажите API-токен из /etc/ucode-dashboard/token на роутере.');
      return;
    }

    setSaving(true);
    try {
      await saveSettings(
        { lanUrl: normalizedLan, vpnUrl: normalizedVpn, intervalSec, theme: nextTheme },
        apiToken,
      );
      setLanUrl(normalizedLan);
      setVpnUrl(normalizedVpn);
      setMessage('Настройки сохранены. Проверяем соединение…');
      await refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Не удалось сохранить настройки');
    } finally {
      setSaving(false);
    }
  };

  const handleThemeChange = async (next: 'dark' | 'light') => {
    if (next === nextTheme) return;
    setNextTheme(next);
    setFormError(null);
    try {
      // Тема применяется сразу; остальные поля формы сохранятся отдельной кнопкой.
      await saveSettings({ ...settings, theme: next }, token);
    } catch (err) {
      setNextTheme(settings.theme);
      setFormError(err instanceof Error ? err.message : 'Не удалось сохранить тему');
    }
  };

  return (
    <Screen
      title="Настройки"
      subtitle="Подключение и интерфейс"
      requiresData={false}
    >
      <Card colors={colors} style={styles.statusCard}>
        <View style={styles.statusHead}>
          <View style={styles.statusCopy}>
            <Text style={[styles.statusTitle, { color: colors.text }]}>Текущее соединение</Text>
            <Text style={[styles.statusSub, { color: colors.muted }]} numberOfLines={2}>
              {connection
                ? `${connection.source === 'lan' ? 'LAN' : 'AmneziaWG'} · ${connection.baseUrl}`
                : 'Маршрут ещё не выбран'}
            </Text>
          </View>
          <LivePill colors={colors} label={statusMeta.label} tone={statusMeta.tone} />
        </View>
        <View style={[styles.statusMetaRow, { borderTopColor: colors.border }]}>
          <Text style={[styles.statusMeta, { color: colors.muted }]}>
            Задержка {connection && connection.latencyMs > 0 ? `${connection.latencyMs} мс` : '—'}
          </Text>
          <Text style={[styles.statusMeta, { color: colors.muted }]}>
            Обновлено {formatTime(lastUpdated)}
          </Text>
        </View>
        {error && status !== 'online' ? (
          <Text style={[styles.statusError, { color: status === 'unauthorized' ? colors.red : colors.amber }]}>
            {error}
          </Text>
        ) : null}
      </Card>

      <SectionHeader colors={colors} title="Подключение" meta="URL и токен" />
      <Card colors={colors} style={styles.formCard}>
        <Field
          colors={colors}
          label="LAN URL"
          hint="Домашняя сеть Wi-Fi. Проверяется первым."
          value={lanUrl}
          onChangeText={setLanUrl}
          placeholder="http://192.168.1.1:51900"
          keyboardType="url"
          mono
        />
        <Field
          colors={colors}
          label="VPN URL"
          hint="Адрес роутера в AmneziaWG. Используется, если LAN недоступен."
          value={vpnUrl}
          onChangeText={setVpnUrl}
          placeholder="http://10.10.10.1:51900"
          keyboardType="url"
          mono
        />
        <Field
          colors={colors}
          label="API-токен"
          hint="Bearer-токен из /etc/ucode-dashboard/token. Хранится в защищённом хранилище устройства."
          value={apiToken}
          onChangeText={setApiToken}
          placeholder="Вставьте токен"
          secure={!showToken}
          autoCapitalize="none"
          right={
            <Pressable
              onPress={() => setShowToken((visible) => !visible)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={showToken ? 'Скрыть токен' : 'Показать токен'}
            >
              <Ionicons name={showToken ? 'eye-off-outline' : 'eye-outline'} size={18} color={colors.muted} />
            </Pressable>
          }
        />
        <Text style={[styles.cardNote, { color: colors.muted }]}>
          Приложение сначала проверяет LAN, затем VPN. Если оба маршрута недоступны, показывается
          последний сохранённый снимок.
        </Text>
      </Card>

      <SectionHeader colors={colors} title="Опрос" />
      <Card colors={colors} style={styles.choiceCard}>
        <Segmented colors={colors} options={INTERVAL_OPTIONS} value={intervalSec} onChange={setIntervalSec} />
        <Text style={[styles.choiceNote, { color: colors.muted }]}>
          Чем чаще опрос, тем точнее график. История хранится локально: сырые данные — 24 часа,
          минутные — 30 дней, часовые — год, суточные — 5 лет.
        </Text>
      </Card>

      <SectionHeader colors={colors} title="Тема" meta="Применяется сразу" />
      <Card colors={colors} style={styles.choiceCard}>
        <Segmented
          colors={colors}
          options={THEME_OPTIONS}
          value={nextTheme}
          onChange={(value) => void handleThemeChange(value)}
        />
      </Card>

      {formError ? (
        <View style={[styles.notice, { backgroundColor: colors.redSoft, borderColor: colors.border }]}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.red} />
          <Text style={[styles.noticeText, { color: colors.red }]}>{formError}</Text>
        </View>
      ) : null}
      {message ? (
        <View style={[styles.notice, { backgroundColor: colors.accentSoft, borderColor: colors.border }]}>
          <Ionicons name="checkmark-circle-outline" size={16} color={colors.accent} />
          <Text style={[styles.noticeText, { color: colors.accent }]}>{message}</Text>
        </View>
      ) : null}

      <Pressable
        onPress={() => void handleSave()}
        disabled={saving}
        accessibilityRole="button"
        accessibilityLabel="Сохранить и проверить"
        style={({ pressed }) => [
          styles.saveButton,
          { backgroundColor: colors.accent, opacity: saving ? 0.6 : pressed ? 0.86 : 1 },
        ]}
      >
        {saving ? (
          <ActivityIndicator size="small" color={colors.bg} />
        ) : (
          <Ionicons name="save-outline" size={17} color={colors.bg} />
        )}
        <Text style={[styles.saveText, { color: colors.bg }]}>Сохранить и проверить</Text>
      </Pressable>

      <Pressable
        onPress={() => void refresh()}
        disabled={refreshing}
        accessibilityRole="button"
        accessibilityLabel="Проверить соединение"
        style={({ pressed }) => [
          styles.checkButton,
          {
            borderColor: colors.border,
            backgroundColor: colors.surface2,
            opacity: refreshing ? 0.6 : pressed ? 0.75 : 1,
          },
        ]}
      >
        {refreshing ? (
          <ActivityIndicator size="small" color={colors.textSoft} />
        ) : (
          <Ionicons name="pulse-outline" size={16} color={colors.textSoft} />
        )}
        <Text style={[styles.checkText, { color: colors.textSoft }]}>Проверить соединение</Text>
      </Pressable>

      <SectionHeader colors={colors} title="Удалённое управление" meta="через Telegram-код" />
      <Pressable
        onPress={() => router.push('/manage')}
        accessibilityRole="button"
        accessibilityLabel="Открыть управление роутером"
      >
        <Card colors={colors} style={styles.manageCard}>
          <View style={[styles.noteIcon, { backgroundColor: colors.amberSoft }]}>
            <Ionicons name="shield-checkmark-outline" size={17} color={colors.amber} />
          </View>
          <View style={styles.noteCopy}>
            <Text style={[styles.noteTitle, { color: colors.text }]}>Управление роутером</Text>
            <Text style={[styles.noteText, { color: colors.muted }]}>
              WAN, службы, Wi-Fi и перезагрузка. Отдельный write-passkey, для тяжёлых действий — код из Telegram.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.faint} />
        </Card>
      </Pressable>

      <SectionHeader colors={colors} title="Обход блокировок" meta="Podkop · Zapret" />
      <Pressable
        onPress={() => router.push('/bypass')}
        accessibilityRole="button"
        accessibilityLabel="Открыть экран обхода блокировок"
      >
        <Card colors={colors} style={styles.manageCard}>
          <View style={[styles.noteIcon, { backgroundColor: colors.violetSoft }]}>
            <Ionicons name="shield-half-outline" size={17} color={colors.violet} />
          </View>
          <View style={styles.noteCopy}>
            <Text style={[styles.noteTitle, { color: colors.text }]}>Серверы Podkop и Zapret</Text>
            <Text style={[styles.noteText, { color: colors.muted }]}>
              Список узлов, задержка URL-test, выбранный сервер, подписка и статус Zapret.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.faint} />
        </Card>
      </Pressable>

    </Screen>
  );
}

function Field({
  colors,
  label,
  hint,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  secure,
  autoCapitalize,
  mono,
  right,
}: {
  colors: ThemeColors;
  label: string;
  hint?: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'url';
  secure?: boolean;
  autoCapitalize?: 'none' | 'sentences';
  mono?: boolean;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: colors.textSoft }]}>{label}</Text>
      <View style={[styles.inputRow, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.faint}
          autoCapitalize={autoCapitalize ?? 'none'}
          autoCorrect={false}
          spellCheck={false}
          secureTextEntry={secure}
          keyboardType={keyboardType ?? 'default'}
          selectionColor={colors.accent}
          style={[
            styles.input,
            { color: colors.text },
            mono ? styles.monoInput : null,
          ]}
        />
        {right}
      </View>
      {hint ? (
        <Text style={[styles.fieldHint, { color: colors.muted }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  colors,
}: {
  options: { label: string; value: T }[];
  value: T;
  onChange: (value: T) => void;
  colors: ThemeColors;
}) {
  return (
    <View style={[styles.segmented, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={String(option.value)}
            onPress={() => onChange(option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [
              styles.segment,
              active && { backgroundColor: colors.accentSoft },
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={[styles.segmentText, { color: active ? colors.accent : colors.muted }]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  statusCard: {
    borderRadius: radius.cardSmall,
    paddingHorizontal: 15,
    paddingTop: 13,
    paddingBottom: 12,
    shadowOffset: { width: 0, height: 7 },
    shadowRadius: 16,
  },
  statusHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  statusCopy: {
    flex: 1,
    minWidth: 0,
  },
  statusTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  statusSub: {
    marginTop: 4,
    fontSize: 10.5,
    fontFamily: monoFont,
    letterSpacing: -0.25,
  },
  statusMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 11,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  statusMeta: {
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  statusError: {
    marginTop: 7,
    fontSize: 10.5,
    lineHeight: 14,
  },
  formCard: {
    paddingHorizontal: 15,
    paddingTop: 15,
    paddingBottom: 12,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 18,
  },
  field: {
    marginBottom: 14,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 7,
    paddingHorizontal: 12,
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 44,
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 11,
    fontSize: 12.5,
    letterSpacing: -0.1,
  },
  monoInput: {
    fontFamily: monoFont,
    fontSize: 11.5,
    letterSpacing: -0.3,
  },
  fieldHint: {
    marginTop: 6,
    fontSize: 10,
    lineHeight: 14,
  },
  cardNote: {
    marginTop: 2,
    marginBottom: 2,
    fontSize: 10.5,
    lineHeight: 15,
  },
  choiceCard: {
    borderRadius: radius.cardSmall,
    padding: 8,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
  },
  choiceNote: {
    paddingHorizontal: 7,
    paddingTop: 8,
    paddingBottom: 5,
    fontSize: 10.5,
    lineHeight: 15,
  },
  segmented: {
    flexDirection: 'row',
    gap: 4,
    borderRadius: radius.input + 3,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 4,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: radius.input - 1,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '700',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
  },
  noticeText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 16,
    paddingVertical: 14,
    borderRadius: radius.button,
  },
  saveText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  checkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 9,
    paddingVertical: 12,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  checkText: {
    fontSize: 12,
    fontWeight: '700',
  },
  manageCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderRadius: radius.cardSmall,
    padding: 14,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
  },
  noteIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteCopy: {
    flex: 1,
  },
  noteTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  noteText: {
    marginTop: 4,
    fontSize: 10.5,
    lineHeight: 15,
  },
});
