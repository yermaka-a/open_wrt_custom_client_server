import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';

import { ApiError, fetchPodkop, requestAction } from '../api/client';
import { Screen } from '../components/Screen';
import { Card, IconBox, LivePill, SectionHeader, type Tone } from '../components/ui';
import { actionErrorMessage } from '../lib/actionError';
import { formatAgeAgo, formatBytes } from '../lib/format';
import { useDashboard } from '../state/DashboardProvider';
import { monoFont, radius, type ThemeColors } from '../theme/tokens';
import type { AwgPeer, PodkopResponse } from '../types/api';

function latestHandshake(peers: AwgPeer[]): number | null {
  const values = peers
    .map((peer) => peer.latest_handshake_s)
    .filter((value): value is number => typeof value === 'number');
  return values.length ? Math.min(...values) : null;
}

export function VpnScreen() {
  const { data, colors, token, writeKey, connection, settings } = useDashboard();
  const baseUrl = connection?.baseUrl ?? settings.lanUrl;
  const router = useRouter();
  const awg = data?.awg;
  const peers = awg?.peers ?? [];
  const handshake = latestHandshake(peers);
  const up = awg?.up === true;
  const active = up && handshake != null && handshake <= 180;
  const keyReady = writeKey.trim().length > 0;

  const [podkop, setPodkop] = useState<PodkopResponse | null>(null);
  const [podkopLoading, setPodkopLoading] = useState(false);
  const [podkopError, setPodkopError] = useState<string | null>(null);
  const [podkopNotice, setPodkopNotice] = useState<string | null>(null);
  const [podkopActionError, setPodkopActionError] = useState<string | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);

  const loadPodkop = useCallback(async () => {
    if (!token) return;
    setPodkopLoading(true);
    setPodkopError(null);
    try {
      const result = await fetchPodkop(baseUrl, token);
      setPodkop(result.data);
    } catch (err) {
      if (err instanceof ApiError && err.kind === 'unauthorized') {
        setPodkopError('Токен не принят');
      } else if (err instanceof ApiError && err.status === 404) {
        setPodkopError('Podkop API недоступен на роутере');
      } else if (err instanceof ApiError && (err.kind === 'network' || err.kind === 'timeout')) {
        setPodkopError('Нет соединения с роутером');
      } else {
        setPodkopError('Не удалось получить узлы Podkop');
      }
    } finally {
      setPodkopLoading(false);
    }
  }, [baseUrl, token]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPodkop();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadPodkop]);

  const selectPodkop = async (target: string, title: string) => {
    if (switching != null) return;
    if (!keyReady) {
      setPodkopActionError('Сначала сохраните write-passkey в «Управлении роутером».');
      return;
    }
    setSwitching(target);
    setPodkopNotice(null);
    setPodkopActionError(null);
    try {
      const result = await requestAction(baseUrl, writeKey, 'podkop_select', target);
      if (!result.executed) {
        setPodkopActionError('Роутер не переключил сервер.');
        return;
      }
      setPodkopNotice(target === 'auto' ? 'Включён автовыбор сервера (URL-test).' : `Выбран сервер: ${title}`);
      await loadPodkop();
    } catch (err) {
      setPodkopActionError(actionErrorMessage(err));
    } finally {
      setSwitching(null);
    }
  };

  const stateLabel = awg?.up == null ? 'Нет данных' : up ? (active ? 'Активен' : 'Поднят') : 'Выключен';
  const stateTone: Tone = active ? 'accent' : awg?.up == null ? 'muted' : up ? 'amber' : 'muted';

  return (
    <Screen title="AmneziaWG" subtitle={data ? `VPN · ${awg?.iface ?? '—'}` : undefined}>
      {data && awg ? (
        <>
          <LinearGradient
            colors={[colors.surface, colors.violetSoft]}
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
            <View style={styles.heroHead}>
              <IconBox colors={colors} name="shield-checkmark-outline" tone="violet" size={44} />
              <View style={styles.heroCopy}>
                <Text style={[styles.heroEyebrow, { color: colors.muted }]}>VPN-ТУННЕЛЬ</Text>
                <Text style={[styles.heroTitle, { color: colors.text }]}>
                  {up ? 'AmneziaWG активен' : 'AmneziaWG недоступен'}
                </Text>
                <Text style={[styles.heroSub, { color: colors.muted }]} numberOfLines={1}>
                  {awg.iface} · {awg.listen_port != null ? `порт ${awg.listen_port}` : 'порт неизвестен'}
                </Text>
              </View>
            </View>

            <View style={styles.heroPillRow}>
              <LivePill colors={colors} label={stateLabel} tone={stateTone} />
              <Text style={[styles.heroHandshake, { color: colors.muted }]} numberOfLines={1}>
                {handshake != null ? `Handshake ${formatAgeAgo(handshake)}` : 'Handshake ещё не было'}
              </Text>
            </View>

            <View style={styles.factGrid}>
              <Fact colors={colors} label="Интерфейс" value={awg.iface} mono />
              <Fact
                colors={colors}
                label="Порт"
                value={awg.listen_port != null ? String(awg.listen_port) : '—'}
              />
              <Fact
                colors={colors}
                label="Handshake"
                value={handshake != null ? formatAgeAgo(handshake) : '—'}
              />
              <Fact colors={colors} label="Peers" value={String(peers.length)} />
            </View>
          </LinearGradient>

          <SectionHeader
            colors={colors}
            title="Podkop · обход"
            actionLabel={podkopLoading ? 'Обновляем…' : 'Все настройки'}
            onAction={() => router.push('/bypass')}
          />
          <Card colors={colors} style={styles.podkopCard}>
            {podkopError ? (
              <Text style={[styles.podkopHint, { color: colors.muted }]}>{podkopError}</Text>
            ) : podkop ? (
              <>
                <View style={styles.podkopHead}>
                  <View style={styles.podkopHeadCopy}>
                    <Text style={[styles.podkopCurrentLabel, { color: colors.muted }]}>ТЕКУЩИЙ СЕРВЕР</Text>
                    <Text style={[styles.podkopCurrent, { color: colors.text }]} numberOfLines={1}>
                      {podkop.nodes.find((node) => node.selected)?.label ?? 'не выбран'}
                    </Text>
                  </View>
                  <LivePill
                    colors={colors}
                    label={podkop.mode === 'manual' ? 'вручную' : 'автовыбор'}
                    tone={podkop.mode === 'manual' ? 'amber' : 'blue'}
                  />
                </View>
                <Text style={[styles.podkopHint, { color: colors.muted }]}>
                  Нажмите на сервер, чтобы переключить Podkop. Это не меняет туннель AmneziaWG.
                </Text>
                {podkopNotice ? (
                  <Text style={[styles.podkopHint, { color: colors.accent }]}>{podkopNotice}</Text>
                ) : null}
                {podkopActionError ? (
                  <Text style={[styles.podkopHint, { color: colors.red }]}>{podkopActionError}</Text>
                ) : null}
                {podkop.nodes.length ? (
                  podkop.nodes.map((node, index) => {
                    const disabled = node.selected || switching != null;
                    return (
                      <Pressable
                        key={node.tag}
                        onPress={() => void selectPodkop(node.tag, node.label)}
                        disabled={disabled}
                        accessibilityRole="button"
                        accessibilityLabel={node.selected ? `${node.label}: выбран` : `Переключиться на ${node.label}`}
                        accessibilityState={{ selected: node.selected, disabled }}
                        style={({ pressed }) => [
                          styles.podkopRow,
                          index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                          { opacity: node.selected ? 1 : switching != null ? 0.45 : pressed ? 0.7 : 1 },
                        ]}
                      >
                        <View style={styles.podkopRowCopy}>
                          <Text style={[styles.podkopName, { color: colors.text }]} numberOfLines={1}>
                            {node.label}
                          </Text>
                          <Text style={[styles.podkopSub, { color: colors.muted }]} numberOfLines={1}>
                            {node.delay_ms != null ? `${node.delay_ms} мс` : podkop.tested ? 'не отвечает' : 'нет данных'}
                          </Text>
                        </View>
                        {node.selected ? (
                          <LivePill colors={colors} label="выбран" tone="accent" />
                        ) : switching === node.tag ? (
                          <ActivityIndicator size="small" color={colors.muted} />
                        ) : (
                          <Ionicons name="chevron-forward" size={15} color={colors.faint} />
                        )}
                      </Pressable>
                    );
                  })
                ) : (
                  <Text style={[styles.podkopHint, { color: colors.muted }]}>
                    Podkop не вернул узлы. Проверьте настройки на экране «Обход».
                  </Text>
                )}
                {podkop.mode === 'manual' ? (
                  <Pressable
                    onPress={() => void selectPodkop('auto', 'автовыбор')}
                    disabled={switching != null}
                    accessibilityRole="button"
                    accessibilityLabel="Вернуть автовыбор сервера"
                    style={({ pressed }) => [
                      styles.podkopAutoButton,
                      { backgroundColor: colors.surface2, borderColor: colors.border, opacity: switching != null ? 0.45 : pressed ? 0.7 : 1 },
                    ]}
                  >
                    {switching === 'auto' ? (
                      <ActivityIndicator size="small" color={colors.textSoft} />
                    ) : (
                      <Ionicons name="sync-outline" size={15} color={colors.textSoft} />
                    )}
                    <Text style={[styles.podkopAutoText, { color: colors.textSoft }]}>Вернуть автовыбор (URL-test)</Text>
                  </Pressable>
                ) : null}
                {!keyReady ? (
                  <Text style={[styles.podkopHint, { color: colors.amber }]}>
                    Для переключения нужен write-passkey: «Настройки → Управление роутером».
                  </Text>
                ) : null}
              </>
            ) : (
              <Text style={[styles.podkopHint, { color: colors.muted }]}>Загружаем Podkop…</Text>
            )}
          </Card>

          <SectionHeader
            colors={colors}
            title="Peers"
            meta={peers.length ? `${peers.length} настроено` : undefined}
          />

          {peers.length ? (
            peers.map((peer) => <PeerCard key={peer.name} peer={peer} colors={colors} />)
          ) : (
            <Card colors={colors} style={styles.emptyCard}>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>Peer’ов нет</Text>
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                Интерфейс {up ? 'поднят' : 'не поднят'}, но клиенты AmneziaWG ещё не настроены или не подключались.
              </Text>
            </Card>
          )}

          <Card colors={colors} style={styles.noteCard}>
            <View style={[styles.noteIcon, { backgroundColor: colors.violetSoft }]}>
              <Ionicons name="lock-closed-outline" size={18} color={colors.violet} />
            </View>
            <View style={styles.noteCopy}>
              <Text style={[styles.noteTitle, { color: colors.text }]}>Ключи остаются на роутере</Text>
              <Text style={[styles.noteText, { color: colors.muted }]}>
                API отдаёт только состояние интерфейса, handshake и счётчики трафика. Приватные и
                preshared-ключи в приложение не передаются.
              </Text>
            </View>
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

function Fact({
  colors,
  label,
  value,
  mono,
}: {
  colors: ThemeColors;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <View
      style={[
        styles.fact,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Text style={[styles.factLabel, { color: colors.muted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text
        style={[styles.factValue, { color: colors.text }, mono && styles.mono]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

function PeerCard({ peer, colors }: { peer: AwgPeer; colors: ThemeColors }) {
  const handshake = peer.latest_handshake_s;
  const active = handshake != null && handshake <= 180;
  const tone: Tone = active ? 'accent' : handshake != null ? 'amber' : 'muted';
  const statusLabel = active ? 'Связь есть' : handshake != null ? 'Давно' : 'Нет данных';

  return (
    <Card colors={colors} style={styles.peerCard}>
      <View style={styles.peerHead}>
        <IconBox colors={colors} name="phone-portrait-outline" tone="violet" size={36} />
        <View style={styles.peerCopy}>
          <Text style={[styles.peerName, { color: colors.text }]} numberOfLines={1}>
            {peer.name}
          </Text>
          <Text style={[styles.peerIps, { color: colors.muted }]} numberOfLines={1}>
            {peer.allowed_ips?.length ? peer.allowed_ips.join(', ') : 'allowed IP не указаны'}
          </Text>
        </View>
        <LivePill colors={colors} label={statusLabel} tone={tone} />
      </View>

      <View style={styles.peerTrafficRow}>
        <TrafficTile
          colors={colors}
          icon="arrow-down-outline"
          tone="violet"
          label="Принято"
          value={formatBytes(peer.rx_bytes)}
        />
        <TrafficTile
          colors={colors}
          icon="arrow-up-outline"
          tone="blue"
          label="Передано"
          value={formatBytes(peer.tx_bytes)}
        />
      </View>

      <View style={[styles.peerFooter, { borderTopColor: colors.border }]}>
        <Ionicons name="time-outline" size={12} color={colors.muted} />
        <Text style={[styles.peerFooterText, { color: colors.muted }]} numberOfLines={1}>
          Последний handshake: {formatAgeAgo(handshake)}
        </Text>
      </View>
    </Card>
  );
}

function TrafficTile({
  colors,
  icon,
  tone,
  label,
  value,
}: {
  colors: ThemeColors;
  icon: 'arrow-down-outline' | 'arrow-up-outline';
  tone: 'violet' | 'blue';
  label: string;
  value: string;
}) {
  const fg = tone === 'violet' ? colors.violet : colors.blue;
  const bg = tone === 'violet' ? colors.violetSoft : colors.blueSoft;

  return (
    <View style={[styles.trafficTile, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
      <View style={[styles.trafficIcon, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={14} color={fg} />
      </View>
      <View style={styles.trafficCopy}>
        <Text style={[styles.trafficLabel, { color: colors.muted }]} numberOfLines={1}>
          {label}
        </Text>
        <Text style={[styles.trafficValue, { color: colors.text }]} numberOfLines={1}>
          {value}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 17,
    paddingTop: 17,
    paddingBottom: 16,
    shadowOffset: { width: 0, height: 12 },
    shadowRadius: 24,
    overflow: 'hidden',
  },
  heroHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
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
    marginTop: 4,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  heroSub: {
    marginTop: 4,
    fontSize: 10.5,
    fontFamily: monoFont,
    letterSpacing: -0.2,
  },
  heroPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 9,
    marginTop: 14,
  },
  heroHandshake: {
    fontSize: 10.5,
    flexShrink: 1,
  },
  factGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  fact: {
    flexGrow: 1,
    flexBasis: '46%',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 11,
    paddingVertical: 10,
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
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  mono: {
    fontFamily: monoFont,
    fontSize: 12,
  },
  peerCard: {
    marginBottom: 10,
    borderRadius: radius.cardSmall,
    paddingHorizontal: 15,
    paddingTop: 13,
    paddingBottom: 11,
    shadowOffset: { width: 0, height: 7 },
    shadowRadius: 16,
  },
  peerHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  peerCopy: {
    flex: 1,
    minWidth: 0,
  },
  peerName: {
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  peerIps: {
    marginTop: 4,
    fontSize: 10.5,
    fontFamily: monoFont,
    letterSpacing: -0.25,
  },
  peerTrafficRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 13,
  },
  trafficTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  trafficIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trafficCopy: {
    flex: 1,
    minWidth: 0,
  },
  trafficLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  trafficValue: {
    marginTop: 3,
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
  peerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 11,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  peerFooterText: {
    fontSize: 10,
    flexShrink: 1,
  },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 11,
    marginTop: 4,
    marginBottom: 6,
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
  emptyCard: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 24,
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptyText: {
    marginTop: 7,
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: 'center',
  },
  podkopCard: {
    borderRadius: radius.cardSmall,
    paddingHorizontal: 14,
    paddingTop: 13,
    paddingBottom: 12,
  },
  podkopHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  podkopHeadCopy: {
    flex: 1,
    minWidth: 0,
  },
  podkopCurrentLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  podkopCurrent: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
  },
  podkopHint: {
    marginTop: 7,
    fontSize: 10.5,
    lineHeight: 15,
  },
  podkopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 10,
  },
  podkopRowCopy: {
    flex: 1,
    minWidth: 0,
  },
  podkopName: {
    fontSize: 12,
    fontWeight: '600',
  },
  podkopSub: {
    marginTop: 2,
    fontSize: 9.5,
    fontFamily: monoFont,
  },
  podkopAutoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 8,
    paddingVertical: 10,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  podkopAutoText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
});
