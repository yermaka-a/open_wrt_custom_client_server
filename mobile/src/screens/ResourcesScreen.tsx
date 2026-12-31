import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Screen } from '../components/Screen';
import { Sparkline } from '../components/Sparkline';
import { Bar, Card, LivePill, SectionHeader, type Tone } from '../components/ui';
import { getTrend, type TrendData, type TrendPeriod } from '../db/repository';
import { formatBytes, formatMbps, formatTime, formatUptime, percent } from '../lib/format';
import { useDashboard } from '../state/DashboardProvider';
import { monoFont, radius, type ThemeColors } from '../theme/tokens';

const PERIODS: { label: string; value: TrendPeriod }[] = [
  { label: '1 ч', value: '1h' },
  { label: '24 ч', value: '24h' },
  { label: '7 д', value: '7d' },
  { label: '30 д', value: '30d' },
  { label: '1 год', value: '1y' },
  { label: '5 лет', value: '5y' },
];

interface InfoItem {
  title: string;
  value: string;
  description: string;
}

const INFO: Record<string, string> = {
  'mem.used':
    '«Занято» = всего − доступно (MemAvailable). Это память, которую нельзя быстро вернуть системе: приложения, ядро и невытесняемый кэш. В busybox free поле used меньше, потому что там вычитается весь кэш.',
  'mem.available':
    'MemAvailable — оценка ядра, сколько памяти можно выделить новым приложениям без использования swap. Учитывает свободную память и ту часть кэша, которую ядро может освободить.',
  'mem.free':
    'MemFree — память, которая прямо сейчас вообще не используется. Обычно она небольшая: свободную RAM ядро отдаёт под файловый кэш.',
  'mem.cached':
    'Cached — файловый кэш. Он ускоряет чтение и при нехватке памяти может быть освобождён ядром (полностью или частично).',
  'mem.shared':
    'Shmem — разделяемая память: tmpfs (включая /tmp) и общие сегменты процессов.',
  'mem.slab': 'Slab — служебные структуры ядра (кэш объектов).',
  'mem.sreclaimable':
    'SReclaimable — часть Slab, которую ядро может освободить при нехватке памяти.',
  'mem.sunreclaim':
    'SUnreclaim — часть Slab, которую нельзя освободить без выгрузки или перезагрузки.',
  'mem.kernel_stack': 'Kernel stack — стековые страницы потоков ядра.',
  'mem.page_tables': 'Page tables — таблицы страниц виртуальной памяти процессов.',
  'mem.committed_as':
    'Committed_AS — объём памяти, уже обещанный процессам. Может превышать RAM за счёт swap и оверкоммита.',
  'mem.swap':
    'Swap — подкачка. Показано «использовано / всего». Если swap не используется, слева 0 Б.',
  'flash.overlay':
    'Overlay — записываемая часть флэш-памяти (UBI): /etc, установленные пакеты и данные сервера. Не путайте с /tmp — он живёт в RAM.',
  'flash.free':
    'Свободное место в overlay. Когда оно закончится, перестанут устанавливаться пакеты и сохраняться настройки.',
  'tmp.used':
    '/tmp — tmpfs в оперативной памяти, не флэш. Здесь временные файлы, логи и статусы API.',
  'tmp.total': 'Максимальный размер tmpfs (/tmp), доступный в RAM.',
  'ubi.peb': 'PEB — физический блок стирания UBI. Общее число блоков в UBI-разделе.',
  'ubi.max_erase':
    'Максимальное число стираний среди PEB. Это не процент износа: ресурс зависит от типа NAND; используйте как относительный показатель.',
  'ubi.bad_peb':
    'Количество плохих PEB, выведенных из использования. Их рост — повод сделать резервную копию.',
  'ubi.peb_size': 'Размер одного физического блока стирания (PEB).',
  'ubi.rootfs_data':
    'Размер тома rootfs_data — области overlay, доступной для записи.',
  temp: 'Температура SoC по thermal_zone0. Под нагрузкой может расти; критический порог зависит от устройства.',
  uptime: 'Время с последней перезагрузки роутера.',
  load: 'Load average — средняя нагрузка на CPU за 1, 5 и 15 минут. Если значений больше числа ядер, процессы ждут CPU.',
  'trend.ram':
    'Средний и максимальный объём занятой RAM за выбранный период. Строится по локальной истории на телефоне.',
  'trend.temp':
    'Средняя и максимальная температура роутера за выбранный период (по локальной истории).',
  'trend.clients':
    'Среднее и максимальное число Wi-Fi клиентов за выбранный период (по локальной истории).',
  'trend.down':
    'Средняя и максимальная скорость входящего трафика WAN за выбранный период. Считается по дельте счётчиков байтов.',
  'trend.up':
    'Средняя и максимальная скорость исходящего трафика WAN за выбранный период. Считается по дельте счётчиков байтов.',
};

function bytesOrDash(value: number | null | undefined): string {
  return value == null ? '—' : formatBytes(value);
}

export function ResourcesScreen() {
  const { data, colors, connection, lastUpdated } = useDashboard();
  const [period, setPeriod] = useState<TrendPeriod>('24h');
  const [trend, setTrend] = useState<TrendData | null>(null);
  const [trendError, setTrendError] = useState<string | null>(null);
  const [info, setInfo] = useState<InfoItem | null>(null);

  const openInfo = (key: string, title: string, value: string) => {
    setInfo({ title, value, description: INFO[key] ?? 'Описание для этого показателя пока не добавлено.' });
  };

  const minuteKey = lastUpdated ? Math.floor(lastUpdated / 60_000) : 0;

  useEffect(() => {
    let cancelled = false;

    getTrend(period)
      .then((result) => {
        if (cancelled) return;
        setTrend(result);
        setTrendError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setTrendError(err instanceof Error ? err.message : 'Не удалось прочитать тренды');
      });

    return () => {
      cancelled = true;
    };
  }, [period, minuteKey]);

  const selectPeriod = (next: TrendPeriod) => {
    if (next === period) return;
    setPeriod(next);
    setTrend(null);
    setTrendError(null);
  };

  const memory = data?.resources.memory ?? null;
  const storage = data?.resources.storage ?? null;
  const flash = data?.resources.flash ?? null;
  const processes = data?.processes ?? [];
  const load = data?.system.load ?? [];
  const maxRss = Math.max(1, ...processes.map((item) => item.rss_kb));

  const memoryUsed = memory ? Math.max(0, memory.total - memory.available) : null;
  const memoryPct = memory && memoryUsed != null ? percent(memoryUsed, memory.total) : 0;
  const memoryTone: Tone = memoryPct >= 85 ? 'amber' : 'accent';
  const swapUsed =
    memory && memory.swap_total != null
      ? Math.max(0, memory.swap_total - (memory.swap_free ?? memory.swap_total))
      : null;
  const swapValue =
    memory && memory.swap_total != null
      ? `${formatBytes(swapUsed ?? 0)} / ${formatBytes(memory.swap_total)}`
      : '—';

  const rootUsed = storage?.root_used ?? null;
  const rootTotal = storage?.root_total ?? null;
  const flashPct = rootUsed != null && rootTotal != null ? percent(rootUsed, rootTotal) : 0;
  const flashTone: Tone =
    flash?.bad_peb_count != null && flash.bad_peb_count > 0 ? 'red' : flashPct >= 85 ? 'amber' : 'accent';

  return (
    <Screen title="Ресурсы" subtitle={data ? 'Память, flash и процессы' : undefined}>
      {data ? (
        <>
          <Text style={[styles.pageHint, { color: colors.muted }]}>
            Нажмите на плашку или заголовок карточки — покажем, что означает значение.
          </Text>
          <Card colors={colors} style={styles.heroCard}>
            <Pressable
              onPress={() =>
                openInfo(
                  'mem.used',
                  'Оперативная память',
                  memory ? `${formatBytes(memoryUsed)} из ${formatBytes(memory.total)} (${memoryPct.toFixed(0)}%)` : '—',
                )
              }
              accessibilityRole="button"
              accessibilityLabel="Подробнее об оперативной памяти"
              style={({ pressed }) => [styles.cardHead, { opacity: pressed ? 0.75 : 1 }]}
            >
              <View style={styles.cardTitleWrap}>
                <Text style={[styles.eyebrow, { color: colors.muted }]}>ОПЕРАТИВНАЯ ПАМЯТЬ</Text>
                <Text style={[styles.heroValue, { color: colors.text }]}>
                  {memory ? formatBytes(memoryUsed) : '—'}
                  <Text style={[styles.heroUnit, { color: colors.muted }]}>
                    {memory ? ` / ${formatBytes(memory.total)}` : ''}
                  </Text>
                </Text>
              </View>
              <View style={styles.headRight}>
                <LivePill colors={colors} label={`${memoryPct.toFixed(0)}%`} tone={memoryTone} />
                <Ionicons name="information-circle-outline" size={16} color={colors.faint} />
              </View>
            </Pressable>

            {memory ? (
              <>
                <Bar colors={colors} value={memoryPct} tone={memoryTone === 'amber' ? 'amber' : 'accent'} style={styles.heroBar} />
                <Text style={[styles.heroNote, { color: colors.muted }]}>
                  «Занято» = всего − доступно. «Доступно» — оценка ядра для новых приложений; «свободно» — полностью незанятая память.
                </Text>
                <View style={styles.detailGrid}>
                  <Detail colors={colors} label="Доступно" value={bytesOrDash(memory.available)} onPress={() => openInfo('mem.available', 'Доступно (MemAvailable)', bytesOrDash(memory.available))} />
                  <Detail colors={colors} label="Свободно" value={bytesOrDash(memory.free)} onPress={() => openInfo('mem.free', 'Свободно (MemFree)', bytesOrDash(memory.free))} />
                  <Detail colors={colors} label="Кэш" value={bytesOrDash(memory.cached)} onPress={() => openInfo('mem.cached', 'Кэш (Cached)', bytesOrDash(memory.cached))} />
                  <Detail colors={colors} label="Shared" value={bytesOrDash(memory.shared)} onPress={() => openInfo('mem.shared', 'Shared (Shmem)', bytesOrDash(memory.shared))} />
                  <Detail colors={colors} label="Slab" value={bytesOrDash(memory.slab)} onPress={() => openInfo('mem.slab', 'Slab', bytesOrDash(memory.slab))} />
                  <Detail colors={colors} label="SReclaimable" value={bytesOrDash(memory.sreclaimable)} onPress={() => openInfo('mem.sreclaimable', 'SReclaimable', bytesOrDash(memory.sreclaimable))} />
                  <Detail colors={colors} label="SUnreclaim" value={bytesOrDash(memory.sunreclaim)} onPress={() => openInfo('mem.sunreclaim', 'SUnreclaim', bytesOrDash(memory.sunreclaim))} />
                  <Detail colors={colors} label="Kernel stack" value={bytesOrDash(memory.kernel_stack)} onPress={() => openInfo('mem.kernel_stack', 'Kernel stack', bytesOrDash(memory.kernel_stack))} />
                  <Detail colors={colors} label="Page tables" value={bytesOrDash(memory.page_tables)} onPress={() => openInfo('mem.page_tables', 'Page tables', bytesOrDash(memory.page_tables))} />
                  <Detail colors={colors} label="Committed AS" value={bytesOrDash(memory.committed_as)} onPress={() => openInfo('mem.committed_as', 'Committed AS', bytesOrDash(memory.committed_as))} />
                  <Detail colors={colors} label="Swap" value={swapValue} onPress={() => openInfo('mem.swap', 'Swap', swapValue)} />
                </View>
              </>
            ) : (
              <Text style={[styles.emptyText, { color: colors.muted }]}>API не вернул данные о памяти.</Text>
            )}
          </Card>

          <Card colors={colors} style={styles.card}>
            <Pressable
              onPress={() =>
                openInfo(
                  'flash.overlay',
                  'Flash · Overlay',
                  rootUsed != null && rootTotal != null
                    ? `${formatBytes(rootUsed * 1024)} из ${formatBytes(rootTotal * 1024)} (${flashPct.toFixed(0)}%)`
                    : '—',
                )
              }
              accessibilityRole="button"
              accessibilityLabel="Подробнее о flash overlay"
              style={({ pressed }) => [styles.cardHead, { opacity: pressed ? 0.75 : 1 }]}
            >
              <View style={styles.cardTitleWrap}>
                <Text style={[styles.eyebrow, { color: colors.muted }]}>FLASH · OVERLAY</Text>
                <Text style={[styles.cardValue, { color: colors.text }]}>
                  {rootUsed != null ? formatBytes(rootUsed * 1024) : '—'}
                  <Text style={[styles.cardUnit, { color: colors.muted }]}>
                    {rootTotal != null ? ` / ${formatBytes(rootTotal * 1024)}` : ''}
                  </Text>
                </Text>
              </View>
              <View style={styles.headRight}>
                <LivePill colors={colors} label={`${flashPct.toFixed(0)}%`} tone={flashTone} />
                <Ionicons name="information-circle-outline" size={16} color={colors.faint} />
              </View>
            </Pressable>
            {storage ? (
              <>
                <Bar colors={colors} value={flashPct} tone={flashTone === 'red' ? 'red' : flashTone === 'amber' ? 'amber' : 'accent'} style={styles.cardBar} />
                <Text style={[styles.heroNote, { color: colors.muted }]}>
                  Overlay — записываемая часть flash. /tmp — tmpfs в RAM, не flash.
                </Text>
                <View style={styles.detailGrid}>
                  <Detail colors={colors} label="Свободно" value={bytesOrDash(storage.root_free != null ? storage.root_free * 1024 : null)} onPress={() => openInfo('flash.free', 'Свободно в overlay', bytesOrDash(storage.root_free != null ? storage.root_free * 1024 : null))} />
                  <Detail colors={colors} label="/tmp занято" value={bytesOrDash(storage.tmp_used != null ? storage.tmp_used * 1024 : null)} onPress={() => openInfo('tmp.used', '/tmp занято', bytesOrDash(storage.tmp_used != null ? storage.tmp_used * 1024 : null))} />
                  <Detail colors={colors} label="/tmp всего" value={bytesOrDash(storage.tmp_total != null ? storage.tmp_total * 1024 : null)} onPress={() => openInfo('tmp.total', '/tmp всего', bytesOrDash(storage.tmp_total != null ? storage.tmp_total * 1024 : null))} />
                  <Detail colors={colors} label="UBI PEB" value={flash ? String(flash.total_eraseblocks) : '—'} onPress={() => openInfo('ubi.peb', 'UBI PEB', flash ? String(flash.total_eraseblocks) : '—')} />
                  <Detail colors={colors} label="Max erase count" value={flash?.max_erase_count != null ? String(flash.max_erase_count) : '—'} onPress={() => openInfo('ubi.max_erase', 'Max erase count', flash?.max_erase_count != null ? String(flash.max_erase_count) : '—')} />
                  <Detail colors={colors} label="Bad PEB" value={flash?.bad_peb_count != null ? String(flash.bad_peb_count) : '—'} onPress={() => openInfo('ubi.bad_peb', 'Bad PEB', flash?.bad_peb_count != null ? String(flash.bad_peb_count) : '—')} />
                  <Detail colors={colors} label="Размер PEB" value={flash?.eraseblock_size != null ? formatBytes(flash.eraseblock_size) : '—'} onPress={() => openInfo('ubi.peb_size', 'Размер PEB', flash?.eraseblock_size != null ? formatBytes(flash.eraseblock_size) : '—')} />
                  <Detail colors={colors} label="rootfs_data" value={flash?.rootfs_data_bytes != null ? formatBytes(flash.rootfs_data_bytes) : '—'} onPress={() => openInfo('ubi.rootfs_data', 'rootfs_data', flash?.rootfs_data_bytes != null ? formatBytes(flash.rootfs_data_bytes) : '—')} />
                </View>
                {flash ? (
                  <Text style={[styles.footnote, { color: colors.muted }]}>
                    max erase count — число стираний самого изношенного PEB, не процент износа.
                  </Text>
                ) : (
                  <Text style={[styles.footnote, { color: colors.muted }]}>UBI-статистика на этом роутере недоступна.</Text>
                )}
              </>
            ) : (
              <Text style={[styles.emptyText, { color: colors.muted }]}>API не вернул данные о хранилище.</Text>
            )}
          </Card>

          <View style={styles.systemGrid}>
            <Pressable
              onPress={() =>
                openInfo(
                  'temp',
                  'Температура',
                  data.resources.temp_c != null ? `${data.resources.temp_c.toFixed(1)} °C` : '—',
                )
              }
              accessibilityRole="button"
              accessibilityLabel="Подробнее о температуре"
              style={({ pressed }) => [styles.systemCardWrap, { opacity: pressed ? 0.75 : 1 }]}
            >
              <Card colors={colors} style={styles.systemCard}>
                <Text style={[styles.eyebrow, { color: colors.muted }]}>ТЕМПЕРАТУРА</Text>
                <Text style={[styles.systemValue, { color: colors.text }]}>
                  {data.resources.temp_c != null ? `${data.resources.temp_c.toFixed(1)} °C` : '—'}
                </Text>
              </Card>
            </Pressable>
            <Pressable
              onPress={() => openInfo('uptime', 'Uptime', formatUptime(data.system.uptime))}
              accessibilityRole="button"
              accessibilityLabel="Подробнее об uptime"
              style={({ pressed }) => [styles.systemCardWrap, { opacity: pressed ? 0.75 : 1 }]}
            >
              <Card colors={colors} style={styles.systemCard}>
                <Text style={[styles.eyebrow, { color: colors.muted }]}>UPTIME</Text>
                <Text style={[styles.systemValue, { color: colors.text }]}>{formatUptime(data.system.uptime)}</Text>
              </Card>
            </Pressable>
            <Pressable
              onPress={() =>
                openInfo(
                  'load',
                  'Load average',
                  load.length ? load.map((item) => (item == null ? '—' : item.toFixed(2))).join(' / ') : '—',
                )
              }
              accessibilityRole="button"
              accessibilityLabel="Подробнее о load average"
              style={({ pressed }) => [styles.systemCardWrap, { opacity: pressed ? 0.75 : 1 }]}
            >
              <Card colors={colors} style={styles.systemCard}>
                <Text style={[styles.eyebrow, { color: colors.muted }]}>LOAD AVG</Text>
                <Text style={[styles.systemValue, { color: colors.text }]} numberOfLines={1}>
                  {load.length ? load.map((item) => (item == null ? '—' : item.toFixed(2))).join(' / ') : '—'}
                </Text>
              </Card>
            </Pressable>
          </View>

          <SectionHeader colors={colors} title="Тренды" meta="RAM · температура · трафик" />
          <Card colors={colors} style={styles.trendCard}>
            <View style={styles.periodRow}>
              {PERIODS.map((option) => {
                const active = option.value === period;
                return (
                  <Pressable
                    key={option.value}
                    onPress={() => selectPeriod(option.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.periodChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.surface2,
                        borderColor: active ? colors.accent + '44' : colors.border,
                        opacity: pressed ? 0.7 : 1,
                      },
                    ]}
                  >
                    <Text style={[styles.periodText, { color: active ? colors.accent : colors.muted }]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {!trend && !trendError ? (
              <View style={styles.trendLoading}>
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={[styles.trendLoadingText, { color: colors.muted }]}>Читаем историю…</Text>
              </View>
            ) : null}

            {trendError ? (
              <Text style={[styles.emptyText, { color: colors.red }]}>{trendError}</Text>
            ) : null}

            {trend ? (
              <>
                <Sparkline
                  colors={colors}
                  down={trend.points.map((point) => point.down ?? 0)}
                  up={trend.points.map((point) => point.up ?? 0)}
                />
                <View style={styles.trendLegend}>
                  <View style={styles.legendItem}>
                    <View style={[styles.legendDot, { backgroundColor: colors.accent }]} />
                    <Text style={[styles.legendText, { color: colors.muted }]}>Загрузка</Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View style={[styles.legendDot, { backgroundColor: colors.blue }]} />
                    <Text style={[styles.legendText, { color: colors.muted }]}>Отдача</Text>
                  </View>
                  <Text style={[styles.legendText, { color: colors.faint }]}>{trend.summary.samples} сэмплов</Text>
                </View>
                <View style={styles.trendGrid}>
                  <TrendMetric
                    colors={colors}
                    label="RAM"
                    value={trend.summary.memAvg != null ? formatBytes(trend.summary.memAvg) : '—'}
                    sub={trend.summary.memMax != null ? `max ${formatBytes(trend.summary.memMax)}` : '—'}
                    onPress={() =>
                      openInfo(
                        'trend.ram',
                        'Тренд RAM',
                        `${trend.summary.memAvg != null ? formatBytes(trend.summary.memAvg) : '—'} в среднем${
                          trend.summary.memMax != null ? `, максимум ${formatBytes(trend.summary.memMax)}` : ''
                        }`,
                      )
                    }
                  />
                  <TrendMetric
                    colors={colors}
                    label="Температура"
                    value={trend.summary.tempAvg != null ? `${trend.summary.tempAvg.toFixed(1)} °C` : '—'}
                    sub={trend.summary.tempMax != null ? `max ${trend.summary.tempMax.toFixed(1)} °C` : '—'}
                    onPress={() =>
                      openInfo(
                        'trend.temp',
                        'Тренд температуры',
                        `${trend.summary.tempAvg != null ? `${trend.summary.tempAvg.toFixed(1)} °C` : '—'} в среднем${
                          trend.summary.tempMax != null ? `, максимум ${trend.summary.tempMax.toFixed(1)} °C` : ''
                        }`,
                      )
                    }
                  />
                  <TrendMetric
                    colors={colors}
                    label="Клиенты"
                    value={trend.summary.clientsAvg != null ? trend.summary.clientsAvg.toFixed(1) : '—'}
                    sub={trend.summary.clientsMax != null ? `max ${trend.summary.clientsMax}` : '—'}
                    onPress={() =>
                      openInfo(
                        'trend.clients',
                        'Тренд клиентов',
                        `${trend.summary.clientsAvg != null ? trend.summary.clientsAvg.toFixed(1) : '—'} в среднем${
                          trend.summary.clientsMax != null ? `, максимум ${trend.summary.clientsMax}` : ''
                        }`,
                      )
                    }
                  />
                  <TrendMetric
                    colors={colors}
                    label="Загрузка WAN"
                    value={trend.summary.downAvg != null ? formatMbps(trend.summary.downAvg) : '—'}
                    sub={trend.summary.downMax != null ? `max ${formatMbps(trend.summary.downMax)} Мбит/с` : '—'}
                    onPress={() =>
                      openInfo(
                        'trend.down',
                        'Загрузка WAN (тренд)',
                        `${trend.summary.downAvg != null ? `${formatMbps(trend.summary.downAvg)} Мбит/с` : '—'} в среднем${
                          trend.summary.downMax != null ? `, максимум ${formatMbps(trend.summary.downMax)} Мбит/с` : ''
                        }`,
                      )
                    }
                  />
                  <TrendMetric
                    colors={colors}
                    label="Отдача WAN"
                    value={trend.summary.upAvg != null ? formatMbps(trend.summary.upAvg) : '—'}
                    sub={trend.summary.upMax != null ? `max ${formatMbps(trend.summary.upMax)} Мбит/с` : '—'}
                    onPress={() =>
                      openInfo(
                        'trend.up',
                        'Отдача WAN (тренд)',
                        `${trend.summary.upAvg != null ? `${formatMbps(trend.summary.upAvg)} Мбит/с` : '—'} в среднем${
                          trend.summary.upMax != null ? `, максимум ${formatMbps(trend.summary.upMax)} Мбит/с` : ''
                        }`,
                      )
                    }
                  />
                </View>
                <Text style={[styles.footnote, { color: colors.muted }]}>
                  Сырые данные: 24 ч (шаг опроса). 7 д / 30 д — минутные агрегаты, 1 год — часовые, 5 лет — суточные.
                  Тренды видны только за периоды, когда приложение было открыто.
                </Text>
              </>
            ) : null}
          </Card>

          <SectionHeader colors={colors} title="Топ процессов" meta={processes.length ? `RSS · ${processes.length}` : undefined} />
          <Text style={[styles.pageHint, { color: colors.muted }]}>
            RSS — резидентная память процесса. Полоска показывает долю от самого крупного процесса, а не от всей RAM.
          </Text>
          <Card colors={colors} style={styles.processCard}>
            {processes.length ? (
              processes.map((item, index) => (
                <View
                  key={`${item.pid}-${item.name}`}
                  style={[styles.processRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
                >
                  <View style={styles.processTop}>
                    <Text style={[styles.processIndex, { color: colors.faint }]}>{String(index + 1).padStart(2, '0')}</Text>
                    <View style={styles.processCopy}>
                      <Text style={[styles.processName, { color: colors.text }]} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={[styles.processPid, { color: colors.muted }]}>pid {item.pid}</Text>
                    </View>
                    <Text style={[styles.processRss, { color: colors.textSoft }]}>
                      {formatBytes(item.rss_kb * 1024)}
                    </Text>
                  </View>
                  <Bar colors={colors} value={percent(item.rss_kb, maxRss)} tone={index === 0 ? 'violet' : 'blue'} style={styles.processBar} />
                </View>
              ))
            ) : (
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                API не вернул список процессов.
              </Text>
            )}
          </Card>

          <Card colors={colors} style={styles.apiCard}>
            <View style={styles.cardHead}>
              <Text style={[styles.eyebrow, { color: colors.muted }]}>API</Text>
              <LivePill colors={colors} label={connection?.source === 'vpn' ? 'Через VPN' : connection?.source === 'lan' ? 'Через LAN' : '—'} tone="blue" />
            </View>
            <View style={styles.apiRows}>
              <ApiRow colors={colors} label="Версия" value={data.api_version} mono />
              <ApiRow colors={colors} label="Задержка" value={connection ? `${connection.latencyMs} мс` : '—'} />
              <ApiRow colors={colors} label="Обновлено" value={formatTime(lastUpdated)} />
              {connection ? <ApiRow colors={colors} label="Адрес" value={connection.baseUrl} mono /> : null}
            </View>
          </Card>
        </>
      ) : null}
      {info ? <InfoModal colors={colors} info={info} onClose={() => setInfo(null)} /> : null}
    </Screen>
  );
}

function Detail({
  colors,
  label,
  value,
  onPress,
}: {
  colors: ThemeColors;
  label: string;
  value: string;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `${label}: ${value}. Подробнее` : undefined}
      style={({ pressed }) => [styles.detail, { backgroundColor: colors.surface2, opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.detailHead}>
        <Text style={[styles.detailLabel, { color: colors.muted }]} numberOfLines={1}>
          {label}
        </Text>
        {onPress ? <Ionicons name="information-circle-outline" size={12} color={colors.faint} /> : null}
      </View>
      <Text style={[styles.detailValue, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
    </Pressable>
  );
}

function ApiRow({ colors, label, value, mono }: { colors: ThemeColors; label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.apiRow}>
      <Text style={[styles.apiLabel, { color: colors.muted }]}>{label}</Text>
      <Text style={[styles.apiValue, { color: colors.textSoft }, mono && styles.mono]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function TrendMetric({
  colors,
  label,
  value,
  sub,
  onPress,
}: {
  colors: ThemeColors;
  label: string;
  value: string;
  sub: string;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `${label}: ${value}, ${sub}. Подробнее` : undefined}
      style={({ pressed }) => [styles.trendMetric, { backgroundColor: colors.surface2, opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.detailHead}>
        <Text style={[styles.detailLabel, { color: colors.muted }]} numberOfLines={1}>
          {label}
        </Text>
        {onPress ? <Ionicons name="information-circle-outline" size={12} color={colors.faint} /> : null}
      </View>
      <Text style={[styles.trendValue, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={[styles.trendSub, { color: colors.muted }]} numberOfLines={1}>
        {sub}
      </Text>
    </Pressable>
  );
}

function InfoModal({ colors, info, onClose }: { colors: ThemeColors; info: InfoItem; onClose: () => void }) {
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Закрыть окно" />
        <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.modalHead}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>{info.title}</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Закрыть">
              <Ionicons name="close" size={20} color={colors.muted} />
            </Pressable>
          </View>
          <Text style={[styles.modalValue, { color: colors.accent }]}>{info.value}</Text>
          <Text style={[styles.modalText, { color: colors.textSoft }]}>{info.description}</Text>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.modalButton,
              { backgroundColor: colors.accentSoft, borderColor: colors.accent + '44', opacity: pressed ? 0.75 : 1 },
            ]}
          >
            <Text style={[styles.modalButtonText, { color: colors.accent }]}>Понятно</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: radius.card,
    paddingHorizontal: 17,
    paddingTop: 16,
    paddingBottom: 14,
    marginBottom: 11,
  },
  card: {
    borderRadius: radius.card,
    paddingHorizontal: 17,
    paddingTop: 15,
    paddingBottom: 14,
    marginBottom: 11,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  eyebrow: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.9,
  },
  heroValue: {
    marginTop: 7,
    fontSize: 25,
    lineHeight: 29,
    fontWeight: '700',
    letterSpacing: -1.1,
    fontVariant: ['tabular-nums'],
  },
  heroUnit: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  heroBar: {
    marginTop: 11,
    height: 5,
  },
  cardValue: {
    marginTop: 7,
    fontSize: 21,
    lineHeight: 25,
    fontWeight: '700',
    letterSpacing: -0.9,
    fontVariant: ['tabular-nums'],
  },
  cardUnit: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  cardBar: {
    marginTop: 10,
    height: 5,
  },
  heroNote: {
    marginTop: 9,
    fontSize: 10.5,
    lineHeight: 15,
  },
  pageHint: {
    marginBottom: 10,
    fontSize: 10.5,
    lineHeight: 15,
  },
  detailGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 13,
  },
  detail: {
    flexBasis: '46%',
    flexGrow: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'transparent',
  },
  detailHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  detailLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  detailValue: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  footnote: {
    marginTop: 10,
    fontSize: 10,
    lineHeight: 14,
  },
  emptyText: {
    marginTop: 10,
    fontSize: 11.5,
    lineHeight: 16,
  },
  systemGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 2,
  },
  systemCardWrap: {
    flex: 1,
    minWidth: 0,
  },
  systemCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.cardSmall,
    paddingHorizontal: 11,
    paddingTop: 11,
    paddingBottom: 10,
  },
  systemValue: {
    marginTop: 6,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  processCard: {
    borderRadius: radius.cardSmall,
    paddingHorizontal: 14,
    paddingVertical: 2,
  },
  trendCard: {
    borderRadius: radius.card,
    paddingHorizontal: 15,
    paddingTop: 13,
    paddingBottom: 12,
  },
  periodRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 9,
  },
  periodChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  periodText: {
    fontSize: 10,
    fontWeight: '700',
  },
  trendLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 22,
    justifyContent: 'center',
  },
  trendLoadingText: {
    fontSize: 11,
  },
  trendLegend: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 2,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  legendText: {
    fontSize: 10,
  },
  trendGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 11,
  },
  trendMetric: {
    flexBasis: '30%',
    flexGrow: 1,
    minWidth: 90,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  trendValue: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  trendSub: {
    marginTop: 2,
    fontSize: 9.5,
    fontVariant: ['tabular-nums'],
  },
  processRow: {
    paddingVertical: 9,
  },
  processTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  processIndex: {
    width: 18,
    fontSize: 9.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  processCopy: {
    flex: 1,
    minWidth: 0,
  },
  processName: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  processPid: {
    marginTop: 2,
    fontSize: 9.5,
    fontFamily: monoFont,
  },
  processRss: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  processBar: {
    marginTop: 6,
    marginLeft: 27,
  },
  apiCard: {
    borderRadius: radius.cardSmall,
    paddingHorizontal: 15,
    paddingTop: 13,
    paddingBottom: 11,
    marginTop: 11,
    marginBottom: 4,
  },
  apiRows: {
    marginTop: 9,
    gap: 6,
  },
  apiRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    alignItems: 'center',
  },
  apiLabel: {
    fontSize: 10,
  },
  apiValue: {
    flexShrink: 1,
    fontSize: 10.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  mono: {
    fontFamily: monoFont,
    letterSpacing: -0.2,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  modalCard: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 14,
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 12,
  },
  modalHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  modalTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  modalValue: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  modalText: {
    marginTop: 10,
    fontSize: 12,
    lineHeight: 18,
  },
  modalButton: {
    marginTop: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  modalButtonText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});
