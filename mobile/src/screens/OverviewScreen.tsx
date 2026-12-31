import React, { useMemo } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';

import { Screen } from '../components/Screen';
import { Sparkline } from '../components/Sparkline';
import { Bar, Card, IconBox, LivePill, SectionHeader, type IoniconName, type Tone } from '../components/ui';
import { buildChartData, type ChartData } from '../lib/metrics';
import {
  clientName,
  formatAge,
  formatAgeAgo,
  formatMbps,
  formatMemoryPair,
  formatUptime,
  initials,
  percent,
  signalLabel,
  signalQuality,
} from '../lib/format';
import { useDashboard } from '../state/DashboardProvider';
import { monoFont, type ThemeColors } from '../theme/tokens';
import type { AwgPeer, OverviewResponse } from '../types/api';

function latestHandshake(peers: AwgPeer[]): number | null {
  const values = peers
    .map((peer) => peer.latest_handshake_s)
    .filter((value): value is number => typeof value === 'number');
  return values.length ? Math.min(...values) : null;
}

function signalTone(signal: number | null): Tone {
  const quality = signalQuality(signal);
  if (quality === 'excellent') return 'accent';
  if (quality === 'good') return 'amber';
  if (quality === 'weak') return 'red';
  return 'muted';
}

export function OverviewScreen() {
  const { data, colors, history } = useDashboard();
  const router = useRouter();
  const chart = useMemo(() => buildChartData(history), [history]);

  return (
    <Screen
      title="Обзор сети"
      subtitle={data ? `Роутер онлайн · ${formatUptime(data.system.uptime)}` : undefined}
    >
      {data ? (
        <OverviewContent
          data={data}
          colors={colors}
          chart={chart}
          onOpenWifi={() => router.push('/wifi')}
          onOpenClients={() => router.push('/clients')}
          onOpenVpn={() => router.push('/vpn')}
        />
      ) : null}
    </Screen>
  );
}

function OverviewContent({
  data,
  colors,
  chart,
  onOpenWifi,
  onOpenClients,
  onOpenVpn,
}: {
  data: OverviewResponse;
  colors: ThemeColors;
  chart: ChartData;
  onOpenWifi: () => void;
  onOpenClients: () => void;
  onOpenVpn: () => void;
}) {
  const memory = data.resources.memory;
  const memUsed = memory ? Math.max(0, memory.total - memory.available) : null;
  const memoryPercent = memory && memUsed != null ? percent(memUsed, memory.total) : 0;
  const temp = data.resources.temp_c;
  const tempPercent = temp != null ? percent(temp, 90) : 0;
  const clients = data.clients ?? [];
  const radios = data.wifi ?? [];
  const handshake = latestHandshake(data.awg.peers ?? []);
  const peer = data.awg.peers?.[0] ?? null;
  const wanUp = data.wan.up;
  const ip = data.wan.ipv4 ?? '—';

  const copyIp = async () => {
    if (ip === '—') return;
    await Clipboard.setStringAsync(ip);
    Alert.alert('IP скопирован', ip, [{ text: 'OK' }]);
  };

  return (
    <>
      <LinearGradient
        colors={[colors.surface, colors.surface2]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[
          styles.hero,
          {
            borderColor: colors.border,
            shadowColor: colors.shadow,
            shadowOpacity: colors.cardShadowOpacity,
            elevation: colors.elevation,
          },
        ]}
      >
        <Text style={[styles.label, { color: colors.muted }]}>WAN · {data.wan.proto ?? '—'}</Text>
        <View style={styles.ipRow}>
          <Text style={[styles.ip, { color: colors.text }]}>{ip}</Text>
          {ip !== '—' ? (
            <Pressable onPress={() => void copyIp()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Скопировать IP">
              <Ionicons name="copy-outline" size={17} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.heroNote}>
          <View style={styles.noteItem}>
            <View style={[styles.statusDot, { backgroundColor: wanUp ? colors.accent : colors.amber }]} />
            <Text style={[styles.noteAccent, { color: wanUp ? colors.accent : colors.amber }]}>
              {wanUp ? 'WAN активен' : 'WAN не поднят'}
            </Text>
          </View>
          <Text style={[styles.noteDot, { color: colors.faint }]}>·</Text>
          <Text style={[styles.noteText, { color: colors.muted }]}>
            Uptime <Text style={[styles.noteStrong, { color: colors.textSoft }]}>{formatUptime(data.wan.uptime)}</Text>
          </Text>
          <Text style={[styles.noteDot, { color: colors.faint }]}>·</Text>
          <Text style={[styles.noteText, { color: colors.muted }]} numberOfLines={1}>
            Шлюз <Text style={[styles.noteStrong, styles.mono, { color: colors.textSoft }]}>{data.wan.gateway ?? '—'}</Text>
          </Text>
        </View>

        <Sparkline colors={colors} down={chart.down} up={chart.up} />

        <View style={styles.legendRow}>
          <View style={styles.legend}>
            <View style={[styles.legendDot, { backgroundColor: colors.accent }]} />
            <Text style={[styles.legendText, { color: colors.muted }]}>Загрузка</Text>
            <View style={[styles.legendDot, { backgroundColor: colors.blue, marginLeft: 9 }]} />
            <Text style={[styles.legendText, { color: colors.muted }]}>Отдача</Text>
          </View>
          <Text style={[styles.legendText, { color: colors.faint }]}>
            {chart.points.length >= 2 ? 'за 60 минут' : 'собираем историю…'}
          </Text>
        </View>

        <View style={styles.speedRow}>
          <View style={[styles.speedCard, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
            <IconBox colors={colors} name="arrow-down-outline" tone="accent" size={28} />
            <View style={styles.speedCopy}>
              <Text style={[styles.speedLabel, { color: colors.muted }]}>Загрузка</Text>
              <Text style={[styles.speedValue, { color: colors.text }]}>
                {formatMbps(chart.latestDown)} <Text style={[styles.speedUnit, { color: colors.muted }]}>Мбит/с</Text>
              </Text>
            </View>
          </View>
          <View style={[styles.speedCard, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
            <IconBox colors={colors} name="arrow-up-outline" tone="blue" size={28} />
            <View style={styles.speedCopy}>
              <Text style={[styles.speedLabel, { color: colors.muted }]}>Отдача</Text>
              <Text style={[styles.speedValue, { color: colors.text }]}>
                {formatMbps(chart.latestUp)} <Text style={[styles.speedUnit, { color: colors.muted }]}>Мбит/с</Text>
              </Text>
            </View>
          </View>
        </View>
        <Text style={[styles.speedNote, { color: colors.muted }]}>
          Фактический трафик интерфейса WAN за последний интервал опроса (формула: Δбайт × 8 / Δсек / 1 000 000).
          Это не link rate Wi-Fi и не скорость тарифа; средние и максимумы — в «Ресурсах» → «Тренды».
        </Text>
      </LinearGradient>

      <View style={styles.metricGrid}>
        <MetricCard
          colors={colors}
          label="Память"
          icon="hardware-chip-outline"
          tone="accent"
          value={memoryPercent.toFixed(0)}
          unit="%"
          sub={formatMemoryPair(memUsed, memory?.total ?? null)}
          barValue={memoryPercent}
          barTone="accent"
        />
        <MetricCard
          colors={colors}
          label="Температура"
          icon="thermometer-outline"
          tone="amber"
          value={temp != null ? temp.toFixed(1) : '—'}
          unit="°C"
          sub={temp == null ? 'датчик недоступен' : temp > 80 ? 'CPU · горячо' : 'CPU · в норме'}
          barValue={tempPercent}
          barTone="amber"
        />
        <MetricCard
          colors={colors}
          label="Клиенты Wi-Fi"
          icon="people-outline"
          tone="blue"
          value={String(clients.length)}
          sub="на двух диапазонах"
          barValue={percent(clients.length, 12)}
          barTone="blue"
        />
        <MetricCard
          colors={colors}
          label="VPN peer"
          icon="shield-checkmark-outline"
          tone="violet"
          value={handshake != null ? formatAge(handshake) : '—'}
          unit={handshake != null ? 'назад' : undefined}
          sub={peer ? `${peer.name} · handshake` : 'нет активных peer’ов'}
          barValue={handshake != null ? 88 : 0}
          barTone="violet"
        />
      </View>

      <SectionHeader colors={colors} title="Wi-Fi" actionLabel="Все сети" onAction={onOpenWifi} />
      <Card colors={colors} style={styles.listCard}>
        {radios.length ? (
          radios.map((radio, index) => (
            <View
              key={radio.device}
              style={[styles.wifiRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
            >
              <View
                style={[
                  styles.bandMark,
                  { backgroundColor: index === 0 ? colors.blueSoft : colors.accentSoft },
                ]}
              >
                <Text style={[styles.bandMarkText, { color: index === 0 ? colors.blue : colors.accent }]}>
                  {radio.band === '2.4GHz' ? '2.4' : radio.band === '6GHz' ? '6' : '5'}
                </Text>
              </View>
              <View style={styles.wifiMain}>
                <Text style={[styles.wifiSsid, { color: colors.text }]} numberOfLines={1}>
                  {radio.ssid || 'Сеть без имени'}
                </Text>
                <Text style={[styles.wifiSub, { color: colors.muted }]} numberOfLines={1}>
                  {radio.band ?? '—'} · канал {radio.channel} · {radio.htmode}
                </Text>
              </View>
              <View style={styles.wifiSide}>
                <Text style={[styles.wifiCount, { color: colors.textSoft }]}>{radio.clients} кл.</Text>
                <View style={styles.miniLoad}>
                  <Bar colors={colors} value={radio.channel_busy_pct ?? 0} tone={index === 0 ? 'blue' : 'accent'} style={styles.miniBar} />
                  <Text style={[styles.miniLoadText, { color: colors.muted }]}>
                    {Math.round(radio.channel_busy_pct ?? 0)}%
                  </Text>
                </View>
              </View>
            </View>
          ))
        ) : (
          <Text style={[styles.emptyText, { color: colors.muted }]}>Wi-Fi радио не найдены</Text>
        )}
      </Card>

      <SectionHeader colors={colors} title="Сейчас в сети" actionLabel="Все клиенты" onAction={onOpenClients} />
      <Card colors={colors} style={styles.listCard}>
        {clients.length ? (
          clients.slice(0, 3).map((client, index) => {
            const name = clientName(client);
            const tone = signalTone(client.signal);
            const tonePalette =
              tone === 'accent'
                ? { fg: colors.accent, bg: colors.accentSoft }
                : tone === 'amber'
                  ? { fg: colors.amber, bg: colors.amberSoft }
                  : tone === 'red'
                    ? { fg: colors.red, bg: colors.redSoft }
                    : { fg: colors.muted, bg: colors.surface2 };
            return (
              <View
                key={`${client.mac}-${client.iface}`}
                style={[styles.clientRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
              >
                <View style={[styles.avatar, { backgroundColor: index % 2 === 0 ? colors.accentSoft : colors.blueSoft }]}>
                  <Text style={[styles.avatarText, { color: index % 2 === 0 ? colors.accent : colors.blue }]}>
                    {initials(name)}
                  </Text>
                </View>
                <View style={styles.clientMain}>
                  <Text style={[styles.clientName, { color: colors.text }]} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text style={[styles.clientSub, { color: colors.muted }]} numberOfLines={1}>
                    {client.ip ?? 'без IP'} · {client.band ?? '—'}
                  </Text>
                </View>
                <View style={styles.clientSide}>
                  <View style={styles.signalRow}>
                    <Ionicons name="cellular-outline" size={13} color={tonePalette.fg} />
                    <Text style={[styles.signalText, { color: tonePalette.fg }]}>{signalLabel(client.signal)}</Text>
                  </View>
                  <Text style={[styles.rateText, { color: colors.muted }]}>
                    {formatMbps((client.tx_rate ?? 0) / 1_000_000)} Мбит/с
                  </Text>
                </View>
              </View>
            );
          })
        ) : (
          <Text style={[styles.emptyText, { color: colors.muted }]}>Нет подключённых клиентов</Text>
        )}
      </Card>

      <Pressable onPress={onOpenVpn} accessibilityRole="button" accessibilityLabel="Открыть AmneziaWG">
        <Card colors={colors} style={styles.vpnStrip}>
          <IconBox colors={colors} name="shield-checkmark-outline" tone="violet" size={34} />
          <View style={styles.vpnCopy}>
            <Text style={[styles.vpnTitle, { color: colors.text }]} numberOfLines={1}>
              {peer ? `AmneziaWG · ${peer.name}` : 'AmneziaWG'}
            </Text>
            <Text style={[styles.vpnSub, { color: colors.muted }]} numberOfLines={1}>
              {peer
                ? `Handshake ${formatAgeAgo(peer.latest_handshake_s)} · ${peer.allowed_ips?.[0] ?? '—'}`
                : data.awg.up
                  ? 'Интерфейс поднят, peer’ов нет'
                  : 'Туннель не активен'}
            </Text>
          </View>
          <LivePill colors={colors} label={data.awg.up ? 'Активен' : 'Выключен'} tone={data.awg.up ? 'accent' : 'muted'} />
        </Card>
      </Pressable>
    </>
  );
}

function MetricCard({
  colors,
  label,
  icon,
  tone,
  value,
  unit,
  sub,
  barValue,
  barTone,
}: {
  colors: ThemeColors;
  label: string;
  icon: IoniconName;
  tone: Tone;
  value: string;
  unit?: string;
  sub: string;
  barValue: number;
  barTone: Exclude<Tone, 'muted'>;
}) {
  return (
    <Card colors={colors} style={styles.metricCard}>
      <View style={styles.metricTop}>
        <Text style={[styles.metricLabel, { color: colors.muted }]} numberOfLines={1}>
          {label}
        </Text>
        <IconBox colors={colors} name={icon} tone={tone} size={28} />
      </View>
      <Text style={[styles.metricValue, { color: colors.text }]} numberOfLines={1}>
        {value}
        {unit ? <Text style={[styles.metricUnit, { color: colors.muted }]}> {unit}</Text> : null}
      </Text>
      <Text style={[styles.metricSub, { color: colors.muted }]} numberOfLines={1}>
        {sub}
      </Text>
      <Bar colors={colors} value={barValue} tone={barTone} style={{ marginTop: 8 }} />
    </Card>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderRadius: 23,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 15,
    shadowOffset: { width: 0, height: 12 },
    shadowRadius: 24,
    overflow: 'hidden',
  },
  label: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  ipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 7,
  },
  ip: {
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -1.4,
    fontFamily: monoFont,
  },
  heroNote: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  noteItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  noteAccent: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  noteText: {
    fontSize: 10.5,
  },
  noteStrong: {
    fontWeight: '600',
  },
  noteDot: {
    fontSize: 11,
  },
  mono: {
    fontFamily: monoFont,
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legendDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5,
  },
  legendText: {
    fontSize: 10,
  },
  speedRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 13,
  },
  speedCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
  },
  speedCopy: {
    flexShrink: 1,
  },
  speedLabel: {
    fontSize: 9.5,
    lineHeight: 12,
  },
  speedValue: {
    marginTop: 2,
    fontSize: 16,
    lineHeight: 19,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  speedUnit: {
    fontSize: 9.5,
    fontWeight: '500',
    letterSpacing: 0,
  },
  speedNote: {
    marginTop: 9,
    fontSize: 10,
    lineHeight: 14,
  },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 10,
  },
  metricCard: {
    width: '48.5%',
    borderRadius: 19,
    paddingHorizontal: 13,
    paddingTop: 13,
    paddingBottom: 12,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
  },
  metricTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  metricLabel: {
    flex: 1,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  metricValue: {
    marginTop: 9,
    fontSize: 24,
    lineHeight: 27,
    fontWeight: '700',
    letterSpacing: -1.1,
    fontVariant: ['tabular-nums'],
  },
  metricUnit: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0,
  },
  metricSub: {
    marginTop: 5,
    fontSize: 10,
    lineHeight: 13,
  },
  listCard: {
    paddingHorizontal: 15,
    paddingVertical: 3,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 18,
  },
  wifiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 12,
  },
  bandMark: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bandMarkText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  wifiMain: {
    flex: 1,
    minWidth: 0,
  },
  wifiSsid: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  wifiSub: {
    marginTop: 4,
    fontSize: 10.5,
  },
  wifiSide: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  wifiCount: {
    fontSize: 12,
    fontWeight: '700',
  },
  miniLoad: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
  },
  miniBar: {
    width: 46,
  },
  miniLoadText: {
    fontSize: 10,
    minWidth: 27,
    textAlign: 'right',
  },
  clientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 11,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 11,
    fontWeight: '700',
  },
  clientMain: {
    flex: 1,
    minWidth: 0,
  },
  clientName: {
    fontSize: 13,
    fontWeight: '600',
  },
  clientSub: {
    marginTop: 4,
    fontSize: 10.5,
  },
  clientSide: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  signalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  signalText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  rateText: {
    marginTop: 4,
    fontSize: 10,
  },
  emptyText: {
    paddingVertical: 16,
    textAlign: 'center',
    fontSize: 11.5,
  },
  vpnStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 19,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 18,
  },
  vpnCopy: {
    flex: 1,
    minWidth: 0,
  },
  vpnTitle: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  vpnSub: {
    marginTop: 3,
    fontSize: 10.5,
  },
});
