import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Screen } from '../components/Screen';
import { Card, LivePill, SectionHeader, toneColors, type Tone } from '../components/ui';
import {
  clientName,
  formatAgeAgo,
  formatBytes,
  formatMbps,
  formatUptime,
  initials,
  signalLabel,
} from '../lib/format';
import { useDashboard } from '../state/DashboardProvider';
import { monoFont, radius, type ThemeColors } from '../theme/tokens';
import type { WifiClient } from '../types/api';

function bandLabel(band: string | null): string {
  if (band === '2.4GHz') return '2.4 ГГц';
  if (band === '5GHz') return '5 ГГц';
  if (band === '6GHz') return '6 ГГц';
  return band ?? '—';
}

function signalTone(signal: number | null): Tone {
  if (signal == null) return 'muted';
  if (signal >= -60) return 'accent';
  if (signal >= -70) return 'amber';
  return 'red';
}

export function ClientsScreen() {
  const { data, colors } = useDashboard();
  const clients = useMemo(() => data?.clients ?? [], [data]);

  const stats = useMemo(() => {
    const count = (band: string) => clients.filter((client) => client.band === band).length;
    return {
      total: clients.length,
      band24: count('2.4GHz'),
      band5: count('5GHz'),
      band6: count('6GHz'),
    };
  }, [clients]);

  const sorted = useMemo(
    () => [...clients].sort((a, b) => (b.signal ?? -999) - (a.signal ?? -999)),
    [clients],
  );

  return (
    <Screen title="Клиенты" subtitle={data ? `${clients.length} подключено по Wi-Fi` : undefined}>
      {data ? (
        <>
          <View style={styles.summaryRow}>
            <SummaryCard colors={colors} label="Всего" value={stats.total} />
            <SummaryCard colors={colors} label="5 ГГц" value={stats.band5} />
            <SummaryCard colors={colors} label="2.4 ГГц" value={stats.band24} />
          </View>

          <SectionHeader
            colors={colors}
            title="Устройства"
            meta={clients.length ? 'по качеству сигнала' : undefined}
          />

          {sorted.length ? (
            sorted.map((client, index) => (
              <ClientCard
                key={`${client.mac}-${client.iface}`}
                client={client}
                index={index}
                colors={colors}
              />
            ))
          ) : (
            <Card colors={colors} style={styles.emptyCard}>
              <View style={[styles.emptyIcon, { backgroundColor: colors.surface2 }]}>
                <Ionicons name="people-outline" size={26} color={colors.muted} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>Пока никого нет</Text>
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                К роутеру не подключено ни одного Wi-Fi-устройства. Список обновится при следующем опросе.
              </Text>
            </Card>
          )}
        </>
      ) : null}
    </Screen>
  );
}

function SummaryCard({
  colors,
  label,
  value,
}: {
  colors: ThemeColors;
  label: string;
  value: number;
}) {
  return (
    <Card colors={colors} style={styles.summaryCard}>
      <Text style={[styles.summaryLabel, { color: colors.muted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.summaryValue, { color: colors.text }]}>{value}</Text>
    </Card>
  );
}

function ClientCard({
  client,
  index,
  colors,
}: {
  client: WifiClient;
  index: number;
  colors: ThemeColors;
}) {
  const name = clientName(client);
  const tone = signalTone(client.signal);
  const palette = toneColors(colors, tone);
  const maxRate = Math.max(client.rx_rate ?? 0, client.tx_rate ?? 0);
  const hasRate = client.rx_rate != null || client.tx_rate != null;
  const avatarPalette = index % 2 === 0 ? toneColors(colors, 'accent') : toneColors(colors, 'blue');
  const connected = client.connected_time != null ? formatUptime(client.connected_time) : '—';
  const inactive = client.inactive != null ? formatAgeAgo(client.inactive / 1000) : '—';

  return (
    <Card colors={colors} style={styles.clientCard}>
      <View style={styles.clientHead}>
        <View style={[styles.avatar, { backgroundColor: avatarPalette.bg }]}>
          <Text style={[styles.avatarText, { color: avatarPalette.fg }]}>{initials(name)}</Text>
        </View>
        <View style={styles.clientTitle}>
          <Text style={[styles.clientName, { color: colors.text }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[styles.clientSub, { color: colors.muted }]} numberOfLines={1}>
            {client.ip ?? 'без IP'} · {bandLabel(client.band)}
          </Text>
        </View>
        <View style={styles.signalSide}>
          <Text style={[styles.rssi, { color: palette.fg }]}>
            {client.signal != null ? `${client.signal} dBm` : '—'}
          </Text>
          <LivePill colors={colors} label={signalLabel(client.signal)} tone={tone} />
        </View>
      </View>

      <View style={[styles.metricsRow, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
        <Metric colors={colors} label="Скорость" value={hasRate ? formatMbps(maxRate / 1_000_000) : '—'} unit="Мбит/с" />
        <Metric colors={colors} label="Принято" value={formatBytes(client.rx_bytes)} />
        <Metric colors={colors} label="Передано" value={formatBytes(client.tx_bytes)} />
      </View>

      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        <View style={styles.footerItem}>
          <Ionicons name="time-outline" size={12} color={colors.muted} />
          <Text style={[styles.footerText, { color: colors.muted }]} numberOfLines={1}>
            Подключён {connected}
          </Text>
        </View>
        <View style={styles.footerItem}>
          <Ionicons name="pulse-outline" size={12} color={colors.muted} />
          <Text style={[styles.footerText, { color: colors.muted }]} numberOfLines={1}>
            Активность {inactive}
          </Text>
        </View>
      </View>
    </Card>
  );
}

function Metric({
  colors,
  label,
  value,
  unit,
}: {
  colors: ThemeColors;
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <View style={styles.metric}>
      <Text style={[styles.metricLabel, { color: colors.muted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.metricValue, { color: colors.text }]} numberOfLines={1}>
        {value}
        {unit ? <Text style={[styles.metricUnit, { color: colors.muted }]}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  summaryCard: {
    flex: 1,
    borderRadius: radius.cardSmall,
    paddingHorizontal: 13,
    paddingTop: 12,
    paddingBottom: 10,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
  },
  summaryLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  summaryValue: {
    marginTop: 5,
    fontSize: 25,
    lineHeight: 28,
    fontWeight: '700',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  clientCard: {
    marginBottom: 10,
    paddingHorizontal: 15,
    paddingTop: 13,
    paddingBottom: 11,
    borderRadius: radius.cardSmall,
    shadowOffset: { width: 0, height: 7 },
    shadowRadius: 16,
  },
  clientHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 11,
    fontWeight: '700',
  },
  clientTitle: {
    flex: 1,
    minWidth: 0,
  },
  clientName: {
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  clientSub: {
    marginTop: 4,
    fontSize: 10.5,
    fontFamily: monoFont,
    letterSpacing: -0.25,
  },
  signalSide: {
    alignItems: 'flex-end',
    gap: 5,
    flexShrink: 0,
  },
  rssi: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 13,
    paddingVertical: 10,
    paddingHorizontal: 11,
    borderRadius: radius.input + 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  metric: {
    flex: 1,
    minWidth: 0,
  },
  metricLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  metricValue: {
    marginTop: 5,
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  metricUnit: {
    fontSize: 9,
    fontWeight: '500',
    letterSpacing: 0,
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    rowGap: 4,
    marginTop: 11,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexGrow: 1,
  },
  footerText: {
    fontSize: 10,
    flexShrink: 1,
  },
  emptyCard: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 26,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 13,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  emptyText: {
    marginTop: 7,
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: 'center',
  },
});
