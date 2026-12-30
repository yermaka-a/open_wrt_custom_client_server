import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Screen } from '../components/Screen';
import { Bar, Card, LivePill, toneColors, type Tone } from '../components/ui';
import { clientName, compactChannelWidth, formatMbps, initials, percent } from '../lib/format';
import { useDashboard } from '../state/DashboardProvider';
import { monoFont, radius, type ThemeColors } from '../theme/tokens';
import type { WifiClient, WifiRadio } from '../types/api';

type BarTone = 'accent' | 'blue' | 'violet' | 'amber' | 'red';

function bandLabel(band: string | null): string {
  if (band === '2.4GHz') return '2.4 ГГц';
  if (band === '5GHz') return '5 ГГц';
  if (band === '6GHz') return '6 ГГц';
  return band ?? '—';
}

function bandShort(band: string | null): string {
  if (band === '2.4GHz') return '2.4';
  if (band === '5GHz') return '5';
  if (band === '6GHz') return '6';
  return 'Wi';
}

function bandTone(band: string | null): Tone {
  if (band === '2.4GHz') return 'blue';
  if (band === '5GHz') return 'accent';
  if (band === '6GHz') return 'violet';
  return 'muted';
}

function bandBarTone(band: string | null): BarTone {
  if (band === '2.4GHz') return 'blue';
  if (band === '6GHz') return 'violet';
  return 'accent';
}

function encryptionLabel(radio: WifiRadio): string {
  const encryption = radio.encryption;
  if (!encryption || encryption.enabled === false) return 'Открытая сеть';

  const wpa = encryption.wpa ?? [];
  const labels = wpa.map((version) => {
    if (version === 1) return 'WPA';
    if (version === 2) return 'WPA2';
    if (version === 3) return 'WPA3';
    return `WPA${version}`;
  });
  if (labels.length) return labels.join('/');
  if (encryption.authentication?.length) return encryption.authentication.join('/');
  return 'Шифрование включено';
}

function signalTone(signal: number | null): Tone {
  if (signal == null) return 'muted';
  if (signal >= -60) return 'accent';
  if (signal >= -70) return 'amber';
  return 'red';
}

export function WifiScreen() {
  const { data, colors } = useDashboard();
  const radios = data?.wifi ?? [];
  const clients = data?.clients ?? [];
  const subtitle = data ? `${radios.length} радио · ${clients.length} клиентов` : undefined;

  return (
    <Screen title="Wi-Fi" subtitle={subtitle}>
      {data ? (
        radios.length ? (
          <>
            <View style={styles.summaryRow}>
              {radios.map((radio) => (
                <Card key={radio.device} colors={colors} style={styles.summaryCard}>
                  <Text style={[styles.summaryLabel, { color: colors.muted }]} numberOfLines={1}>
                    {bandLabel(radio.band)}
                  </Text>
                  <Text style={[styles.summaryValue, { color: colors.text }]}>
                    {radio.clients}
                    <Text style={[styles.summaryUnit, { color: colors.muted }]}> кл.</Text>
                  </Text>
                  <Bar
                    colors={colors}
                    value={radio.channel_busy_pct ?? 0}
                    tone={bandBarTone(radio.band)}
                    style={styles.summaryBar}
                  />
                </Card>
              ))}
            </View>

            {radios.map((radio) => (
              <RadioCard key={radio.device} radio={radio} clients={clients} colors={colors} />
            ))}
          </>
        ) : (
          <Card colors={colors} style={styles.emptyCard}>
            <Text style={[styles.emptyText, { color: colors.muted }]}>
              Wi-Fi радио не найдены. Проверьте, что беспроводные интерфейсы подняты на роутере.
            </Text>
          </Card>
        )
      ) : null}
    </Screen>
  );
}

function RadioCard({
  radio,
  clients,
  colors,
}: {
  radio: WifiRadio;
  clients: WifiClient[];
  colors: ThemeColors;
}) {
  const tone = bandTone(radio.band);
  const palette = toneColors(colors, tone);
  const qualityPct =
    radio.quality != null && radio.quality_max ? percent(radio.quality, radio.quality_max) : null;
  const busy = radio.channel_busy_pct;

  const byIface = clients.filter((client) => client.iface === radio.device);
  const associated = byIface.length ? byIface : clients.filter((client) => client.band === radio.band);

  return (
    <Card colors={colors} style={styles.radioCard}>
      <View style={styles.radioHead}>
        <View style={[styles.bandMark, { backgroundColor: palette.bg }]}>
          <Text style={[styles.bandMarkText, { color: palette.fg }]}>{bandShort(radio.band)}</Text>
        </View>
        <View style={styles.radioTitle}>
          <Text style={[styles.ssid, { color: colors.text }]} numberOfLines={1}>
            {radio.ssid || 'Сеть без имени'}
          </Text>
          <Text style={[styles.radioSub, { color: colors.muted }]} numberOfLines={1}>
            {encryptionLabel(radio)} · {bandLabel(radio.band)}
          </Text>
        </View>
        <LivePill colors={colors} label={`${radio.clients} кл.`} tone={tone} />
      </View>

      <View style={[styles.facts, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
        <Fact colors={colors} label="Канал" value={String(radio.channel)} />
        <Fact colors={colors} label="Ширина" value={compactChannelWidth(radio.htmode)} />
        <Fact
          colors={colors}
          label="Мощность"
          value={radio.txpower != null ? `${radio.txpower} dBm` : '—'}
        />
        <Fact
          colors={colors}
          label="Качество"
          value={qualityPct != null ? `${Math.round(qualityPct)}%` : '—'}
        />
      </View>

      <View style={styles.loadBlock}>
        <View style={styles.loadHead}>
          <Text style={[styles.loadLabel, { color: colors.muted }]}>ЗАГРУЗКА КАНАЛА</Text>
          <Text style={[styles.loadValue, { color: colors.textSoft }]}>
            {busy != null ? `${Math.round(busy)}%` : '—'}
          </Text>
        </View>
        <Bar colors={colors} value={busy ?? 0} tone={bandBarTone(radio.band)} style={styles.loadBar} />
      </View>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />
      <Text style={[styles.listLabel, { color: colors.muted }]}>
        ПОДКЛЮЧЕНО · {associated.length}
      </Text>

      {associated.length ? (
        associated.map((client, index) => {
          const name = clientName(client);
          const clientTone = signalTone(client.signal);
          const paletteByTone = toneColors(colors, clientTone);
          const maxRate = Math.max(client.rx_rate ?? 0, client.tx_rate ?? 0);
          const hasRate = client.rx_rate != null || client.tx_rate != null;

          return (
            <View
              key={`${client.mac}-${client.iface}`}
              style={[
                styles.clientRow,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
              ]}
            >
              <View style={[styles.avatar, { backgroundColor: paletteByTone.bg }]}>
                <Text style={[styles.avatarText, { color: paletteByTone.fg }]}>{initials(name)}</Text>
              </View>
              <View style={styles.clientMain}>
                <Text style={[styles.clientName, { color: colors.text }]} numberOfLines={1}>
                  {name}
                </Text>
                <Text style={[styles.clientSub, { color: colors.muted }]} numberOfLines={1}>
                  {client.ip ?? 'без IP'} ·{' '}
                  {client.signal != null ? `${client.signal} dBm` : 'сигнал неизвестен'}
                </Text>
              </View>
              <View style={styles.clientRate}>
                <Text style={[styles.clientRateValue, { color: colors.textSoft }]}>
                  {hasRate ? formatMbps(maxRate / 1_000_000) : '—'}
                </Text>
                <Text style={[styles.clientRateUnit, { color: colors.muted }]}>Мбит/с</Text>
              </View>
            </View>
          );
        })
      ) : (
        <Text style={[styles.noClients, { color: colors.muted }]}>
          На этом радио пока нет подключённых устройств
        </Text>
      )}
    </Card>
  );
}

function Fact({ colors, label, value }: { colors: ThemeColors; label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={[styles.factLabel, { color: colors.muted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.factValue, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  summaryCard: {
    flex: 1,
    borderRadius: radius.cardSmall,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 11,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
  },
  summaryLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  summaryValue: {
    marginTop: 6,
    fontSize: 23,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: -0.9,
    fontVariant: ['tabular-nums'],
  },
  summaryUnit: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0,
  },
  summaryBar: {
    marginTop: 8,
  },
  radioCard: {
    marginBottom: 12,
    paddingHorizontal: 16,
    paddingTop: 15,
    paddingBottom: 14,
  },
  radioHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  bandMark: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bandMarkText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  radioTitle: {
    flex: 1,
    minWidth: 0,
  },
  ssid: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  radioSub: {
    marginTop: 4,
    fontSize: 10.5,
  },
  facts: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: radius.input + 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  fact: {
    flex: 1,
    minWidth: 0,
  },
  factLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  factValue: {
    marginTop: 5,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  loadBlock: {
    marginTop: 10,
  },
  loadHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  loadLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  loadValue: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  loadBar: {
    marginTop: 7,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginTop: 14,
    marginBottom: 11,
  },
  listLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 2,
  },
  clientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
  clientMain: {
    flex: 1,
    minWidth: 0,
  },
  clientName: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  clientSub: {
    marginTop: 3,
    fontSize: 10,
    fontFamily: monoFont,
    letterSpacing: -0.2,
  },
  clientRate: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  clientRateValue: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  clientRateUnit: {
    marginTop: 2,
    fontSize: 9,
  },
  noClients: {
    paddingVertical: 12,
    fontSize: 11.5,
    lineHeight: 16,
  },
  emptyCard: {
    padding: 18,
  },
  emptyText: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
});
