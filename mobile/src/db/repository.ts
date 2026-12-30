import { eq, gt } from 'drizzle-orm';

import { buildRateSeries, downsample } from '../lib/metrics';
import type { OverviewResponse, Source } from '../types/api';
import { db, expoDb } from './index';
import { history, latestSnapshot, settings, type HistoryRow } from './schema';

export interface AppSettings {
  lanUrl: string;
  vpnUrl: string;
  intervalSec: number;
  theme: 'dark' | 'light';
}

export const DEFAULT_SETTINGS: AppSettings = {
  lanUrl: 'http://192.168.1.1:51900',
  vpnUrl: 'http://10.10.10.1:51900',
  intervalSec: 5,
  theme: 'dark',
};

/** Сырые точки: 24 часа (5 с при опросе 5 с). */
export const HISTORY_RETENTION_MS = 24 * 60 * 60 * 1000;
export const HISTORY_WINDOW_MS = 60 * 60 * 1000;

/** Агрегаты для трендов. */
export const HISTORY_MINUTE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const HISTORY_HOUR_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;
export const HISTORY_DAY_RETENTION_MS = 5 * 365 * 24 * 60 * 60 * 1000;

/** Жёсткие лимиты строк (защита от неограниченного роста). */
export const HISTORY_RAW_MAX_ROWS = 20000;
export const HISTORY_MINUTE_MAX_ROWS = 45000;
export const HISTORY_HOUR_MAX_ROWS = 10000;
export const HISTORY_DAY_MAX_ROWS = 2000;

export const SNAPSHOT_MIN_INTERVAL_MS = 60_000;
export const CLEANUP_INTERVAL_MS = 10 * 60_000;

const INSERT_HISTORY_SQL = `INSERT INTO history (ts, source, wan_up, mem_used, mem_total, temp_c, clients, clients_24, clients_5, wan_rx_bytes, wan_tx_bytes, awg_handshake_s, awg_up) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

const UPSERT_SNAPSHOT_SQL = `INSERT INTO latest_snapshot (id, ts, source, payload) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET ts = excluded.ts, source = excluded.source, payload = excluded.payload`;

const UPSERT_MINUTE_SQL = `INSERT INTO history_minute (bucket_ts, samples, mem_used_sum, mem_used_max, temp_sum, temp_max, clients_sum, clients_max, wan_rx_delta, wan_tx_delta, down_sum, down_max, up_sum, up_max) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(bucket_ts) DO UPDATE SET samples = history_minute.samples + 1, mem_used_sum = COALESCE(history_minute.mem_used_sum, 0) + COALESCE(excluded.mem_used_sum, 0), mem_used_max = MAX(COALESCE(history_minute.mem_used_max, 0), COALESCE(excluded.mem_used_max, 0)), temp_sum = COALESCE(history_minute.temp_sum, 0) + COALESCE(excluded.temp_sum, 0), temp_max = MAX(COALESCE(history_minute.temp_max, 0), COALESCE(excluded.temp_max, 0)), clients_sum = COALESCE(history_minute.clients_sum, 0) + COALESCE(excluded.clients_sum, 0), clients_max = MAX(COALESCE(history_minute.clients_max, 0), COALESCE(excluded.clients_max, 0)), wan_rx_delta = COALESCE(history_minute.wan_rx_delta, 0) + COALESCE(excluded.wan_rx_delta, 0), wan_tx_delta = COALESCE(history_minute.wan_tx_delta, 0) + COALESCE(excluded.wan_tx_delta, 0), down_sum = COALESCE(history_minute.down_sum, 0) + COALESCE(excluded.down_sum, 0), down_max = MAX(COALESCE(history_minute.down_max, 0), COALESCE(excluded.down_max, 0)), up_sum = COALESCE(history_minute.up_sum, 0) + COALESCE(excluded.up_sum, 0), up_max = MAX(COALESCE(history_minute.up_max, 0), COALESCE(excluded.up_max, 0))`;

const ROLLUP_HOUR_SQL = `INSERT INTO history_hour (bucket_ts, samples, mem_used_sum, mem_used_max, temp_sum, temp_max, clients_sum, clients_max, wan_rx_delta, wan_tx_delta, down_sum, down_max, up_sum, up_max) SELECT (bucket_ts / 3600000) * 3600000, SUM(samples), SUM(mem_used_sum), MAX(mem_used_max), SUM(temp_sum), MAX(temp_max), SUM(clients_sum), MAX(clients_max), SUM(wan_rx_delta), SUM(wan_tx_delta), SUM(down_sum), MAX(down_max), SUM(up_sum), MAX(up_max) FROM history_minute WHERE bucket_ts >= ? AND bucket_ts < ? GROUP BY 1 ON CONFLICT(bucket_ts) DO UPDATE SET samples = excluded.samples, mem_used_sum = excluded.mem_used_sum, mem_used_max = excluded.mem_used_max, temp_sum = excluded.temp_sum, temp_max = excluded.temp_max, clients_sum = excluded.clients_sum, clients_max = excluded.clients_max, wan_rx_delta = excluded.wan_rx_delta, wan_tx_delta = excluded.wan_tx_delta, down_sum = excluded.down_sum, down_max = excluded.down_max, up_sum = excluded.up_sum, up_max = excluded.up_max`;

const ROLLUP_DAY_SQL = `INSERT INTO history_day (bucket_ts, samples, mem_used_sum, mem_used_max, temp_sum, temp_max, clients_sum, clients_max, wan_rx_delta, wan_tx_delta, down_sum, down_max, up_sum, up_max) SELECT (bucket_ts / 86400000) * 86400000, SUM(samples), SUM(mem_used_sum), MAX(mem_used_max), SUM(temp_sum), MAX(temp_max), SUM(clients_sum), MAX(clients_max), SUM(wan_rx_delta), SUM(wan_tx_delta), SUM(down_sum), MAX(down_max), SUM(up_sum), MAX(up_max) FROM history_hour WHERE bucket_ts >= ? AND bucket_ts < ? GROUP BY 1 ON CONFLICT(bucket_ts) DO UPDATE SET samples = excluded.samples, mem_used_sum = excluded.mem_used_sum, mem_used_max = excluded.mem_used_max, temp_sum = excluded.temp_sum, temp_max = excluded.temp_max, clients_sum = excluded.clients_sum, clients_max = excluded.clients_max, wan_rx_delta = excluded.wan_rx_delta, wan_tx_delta = excluded.wan_tx_delta, down_sum = excluded.down_sum, down_max = excluded.down_max, up_sum = excluded.up_sum, up_max = excluded.up_max`;

const AGGREGATE_SELECTS: Record<'minute' | 'hour' | 'day', string> = {
  minute:
    'SELECT bucket_ts, samples, mem_used_sum, mem_used_max, temp_sum, temp_max, clients_sum, clients_max, wan_rx_delta, wan_tx_delta, down_sum, down_max, up_sum, up_max FROM history_minute WHERE bucket_ts >= ? ORDER BY bucket_ts ASC',
  hour: 'SELECT bucket_ts, samples, mem_used_sum, mem_used_max, temp_sum, temp_max, clients_sum, clients_max, wan_rx_delta, wan_tx_delta, down_sum, down_max, up_sum, up_max FROM history_hour WHERE bucket_ts >= ? ORDER BY bucket_ts ASC',
  day: 'SELECT bucket_ts, samples, mem_used_sum, mem_used_max, temp_sum, temp_max, clients_sum, clients_max, wan_rx_delta, wan_tx_delta, down_sum, down_max, up_sum, up_max FROM history_day WHERE bucket_ts >= ? ORDER BY bucket_ts ASC',
};

let lastSnapshotAt = 0;
let lastCleanupAt = 0;
let rollupReady = false;
let lastMinuteBucket = 0;

function mapSettings(row: typeof settings.$inferSelect): AppSettings {
  return {
    lanUrl: row.lanUrl,
    vpnUrl: row.vpnUrl,
    intervalSec: row.intervalSec,
    theme: row.theme === 'light' ? 'light' : 'dark',
  };
}

export async function loadSettings(): Promise<AppSettings> {
  const rows = await db.select().from(settings).where(eq(settings.id, 1)).limit(1);

  if (!rows.length) {
    await db.insert(settings).values({
      id: 1,
      ...DEFAULT_SETTINGS,
      updatedAt: Date.now(),
    });
    return DEFAULT_SETTINGS;
  }

  return mapSettings(rows[0]);
}

export async function saveSettingsRow(next: AppSettings): Promise<void> {
  const now = Date.now();

  await db
    .insert(settings)
    .values({ id: 1, ...next, updatedAt: now })
    .onConflictDoUpdate({
      target: settings.id,
      set: {
        lanUrl: next.lanUrl,
        vpnUrl: next.vpnUrl,
        intervalSec: next.intervalSec,
        theme: next.theme,
        updatedAt: now,
      },
    });
}

export interface StoredSnapshot {
  data: OverviewResponse;
  source: Source;
  ts: number;
}

export async function loadLatestSnapshot(): Promise<StoredSnapshot | null> {
  const rows = await db.select().from(latestSnapshot).where(eq(latestSnapshot.id, 1)).limit(1);
  if (!rows.length) return null;

  try {
    const data = JSON.parse(rows[0].payload) as OverviewResponse;
    const source: Source = rows[0].source === 'vpn' ? 'vpn' : 'lan';
    return { data, source, ts: rows[0].ts };
  } catch {
    return null;
  }
}

function handshakeMetric(data: OverviewResponse): number | null {
  const values = (data.awg?.peers ?? [])
    .map((peer) => peer.latest_handshake_s)
    .filter((value): value is number => typeof value === 'number');

  return values.length ? Math.min(...values) : null;
}

function buildHistoryRow(data: OverviewResponse, source: Source, ts: number) {
  const memory = data.resources?.memory ?? null;
  const memUsed = memory ? Math.max(0, memory.total - memory.available) : null;
  const radios = data.wifi ?? [];
  const clients24 = radios
    .filter((radio) => radio.band === '2.4GHz')
    .reduce((sum, radio) => sum + (radio.clients ?? 0), 0);
  const clients5 = radios
    .filter((radio) => radio.band === '5GHz')
    .reduce((sum, radio) => sum + (radio.clients ?? 0), 0);
  const wanStats = data.network?.wan ?? null;

  return {
    ts,
    source,
    wanUp: data.wan?.up ?? null,
    memUsed,
    memTotal: memory?.total ?? null,
    tempC: data.resources?.temp_c ?? null,
    clients: data.clients?.length ?? null,
    clients24,
    clients5,
    wanRxBytes: wanStats?.rx_bytes ?? null,
    wanTxBytes: wanStats?.tx_bytes ?? null,
    awgHandshakeS: handshakeMetric(data),
    awgUp: data.awg?.up ?? null,
  };
}

export async function getRecentHistory(sinceMs = Date.now() - HISTORY_WINDOW_MS): Promise<HistoryRow[]> {
  return db.select().from(history).where(gt(history.ts, sinceMs)).orderBy(history.ts);
}

/**
 * Записывает сырую точку и минутный агрегат в одной транзакции.
 * Snapshot пишется не чаще раза в 60 с, очистка — не чаще раза в 10 минут.
 * Часовые и суточные агрегаты пересобираются из закрытых минут/часов.
 */
export async function recordSample(data: OverviewResponse, source: Source): Promise<HistoryRow[]> {
  const now = Date.now();
  const payload = JSON.stringify(data);
  const row = buildHistoryRow(data, source, now);
  const minuteBucket = Math.floor(now / 60000) * 60000;
  const dayBucket = Math.floor(now / 86400000) * 86400000;

  const needSnapshot = lastSnapshotAt === 0 || now - lastSnapshotAt >= SNAPSHOT_MIN_INTERVAL_MS;
  const needCleanup = lastCleanupAt === 0 || now - lastCleanupAt >= CLEANUP_INTERVAL_MS;
  const needInitialRollup = !rollupReady;
  const needMinuteRollup = rollupReady && lastMinuteBucket !== 0 && minuteBucket !== lastMinuteBucket;
  const previousMinuteBucket = lastMinuteBucket;

  await expoDb.withExclusiveTransactionAsync(async (txn) => {
    const prev = await txn.getFirstAsync<{
      ts: number;
      wan_rx_bytes: number | null;
      wan_tx_bytes: number | null;
    }>('SELECT ts, wan_rx_bytes, wan_tx_bytes FROM history ORDER BY ts DESC LIMIT 1');

    const currentRx = data.network?.wan?.rx_bytes ?? null;
    const currentTx = data.network?.wan?.tx_bytes ?? null;
    const deltaSec = prev && now > prev.ts ? (now - prev.ts) / 1000 : 0;
    const rxDelta =
      prev && currentRx != null && prev.wan_rx_bytes != null && currentRx >= prev.wan_rx_bytes
        ? currentRx - prev.wan_rx_bytes
        : 0;
    const txDelta =
      prev && currentTx != null && prev.wan_tx_bytes != null && currentTx >= prev.wan_tx_bytes
        ? currentTx - prev.wan_tx_bytes
        : 0;
    const downMbps = deltaSec > 0 ? (rxDelta * 8) / deltaSec / 1_000_000 : 0;
    const upMbps = deltaSec > 0 ? (txDelta * 8) / deltaSec / 1_000_000 : 0;

    await txn.runAsync(INSERT_HISTORY_SQL, [
      row.ts,
      row.source,
      row.wanUp == null ? null : row.wanUp ? 1 : 0,
      row.memUsed,
      row.memTotal,
      row.tempC,
      row.clients,
      row.clients24,
      row.clients5,
      row.wanRxBytes,
      row.wanTxBytes,
      row.awgHandshakeS,
      row.awgUp == null ? null : row.awgUp ? 1 : 0,
    ]);

    await txn.runAsync(UPSERT_MINUTE_SQL, [
      minuteBucket,
      row.memUsed,
      row.memUsed,
      row.tempC,
      row.tempC,
      row.clients,
      row.clients,
      rxDelta,
      txDelta,
      downMbps,
      downMbps,
      upMbps,
      upMbps,
    ]);

    if (needInitialRollup) {
      // После запуска приложения пересобираем агрегаты из всех доступных минут.
      await txn.runAsync(ROLLUP_HOUR_SQL, [0, minuteBucket + 60_000]);
      await txn.runAsync(ROLLUP_DAY_SQL, [0, dayBucket + 86_400_000]);
    } else if (needMinuteRollup) {
      const prevHour = Math.floor(previousMinuteBucket / 3_600_000) * 3_600_000;
      const prevDay = Math.floor(previousMinuteBucket / 86_400_000) * 86_400_000;
      await txn.runAsync(ROLLUP_HOUR_SQL, [prevHour, prevHour + 3_600_000]);
      await txn.runAsync(ROLLUP_DAY_SQL, [prevDay, prevDay + 86_400_000]);
    }

    if (needSnapshot) {
      await txn.runAsync(UPSERT_SNAPSHOT_SQL, [now, source, payload]);
    }

    if (needCleanup) {
      await txn.runAsync('DELETE FROM history WHERE ts < ?', [now - HISTORY_RETENTION_MS]);
      await txn.runAsync('DELETE FROM history_minute WHERE bucket_ts < ?', [now - HISTORY_MINUTE_RETENTION_MS]);
      await txn.runAsync('DELETE FROM history_hour WHERE bucket_ts < ?', [now - HISTORY_HOUR_RETENTION_MS]);
      await txn.runAsync('DELETE FROM history_day WHERE bucket_ts < ?', [now - HISTORY_DAY_RETENTION_MS]);

      const trimTable = async (table: string, key: string, cap: number) => {
        const countRow = await txn.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
        const excess = (countRow?.n ?? 0) - cap;
        if (excess > 0) {
          await txn.runAsync(
            `DELETE FROM ${table} WHERE ${key} IN (SELECT ${key} FROM ${table} ORDER BY ${key} ASC LIMIT ?)`,
            [excess],
          );
        }
      };

      await trimTable('history', 'id', HISTORY_RAW_MAX_ROWS);
      await trimTable('history_minute', 'bucket_ts', HISTORY_MINUTE_MAX_ROWS);
      await trimTable('history_hour', 'bucket_ts', HISTORY_HOUR_MAX_ROWS);
      await trimTable('history_day', 'bucket_ts', HISTORY_DAY_MAX_ROWS);
    }
  });

  if (needSnapshot) lastSnapshotAt = now;
  if (needCleanup) lastCleanupAt = now;
  rollupReady = true;
  lastMinuteBucket = minuteBucket;

  return getRecentHistory(now - HISTORY_WINDOW_MS);
}

export type TrendPeriod = '1h' | '24h' | '7d' | '30d' | '1y' | '5y';

export interface TrendPoint {
  ts: number;
  down: number | null;
  up: number | null;
  memUsed: number | null;
  tempC: number | null;
  clients: number | null;
}

export interface TrendSummary {
  samples: number;
  downAvg: number | null;
  downMax: number | null;
  upAvg: number | null;
  upMax: number | null;
  memAvg: number | null;
  memMax: number | null;
  tempAvg: number | null;
  tempMax: number | null;
  clientsAvg: number | null;
  clientsMax: number | null;
}

export interface TrendData {
  period: TrendPeriod;
  points: TrendPoint[];
  summary: TrendSummary;
}

interface AggregateDbRow {
  bucket_ts: number;
  samples: number;
  mem_used_sum: number | null;
  mem_used_max: number | null;
  temp_sum: number | null;
  temp_max: number | null;
  clients_sum: number | null;
  clients_max: number | null;
  wan_rx_delta: number | null;
  wan_tx_delta: number | null;
  down_sum: number | null;
  down_max: number | null;
  up_sum: number | null;
  up_max: number | null;
}

const TREND_CONFIG: Record<TrendPeriod, { kind: 'raw' | 'minute' | 'hour' | 'day'; windowMs: number }> = {
  '1h': { kind: 'raw', windowMs: 3_600_000 },
  '24h': { kind: 'raw', windowMs: 86_400_000 },
  '7d': { kind: 'minute', windowMs: 7 * 86_400_000 },
  '30d': { kind: 'minute', windowMs: 30 * 86_400_000 },
  '1y': { kind: 'hour', windowMs: 365 * 86_400_000 },
  '5y': { kind: 'day', windowMs: 5 * 365 * 86_400_000 },
};

function average(total: number, count: number): number | null {
  return count > 0 ? total / count : null;
}

export async function getTrend(period: TrendPeriod): Promise<TrendData> {
  const now = Date.now();
  const config = TREND_CONFIG[period];
  const from = now - config.windowMs;

  if (config.kind === 'raw') {
    const rows = await db.select().from(history).where(gt(history.ts, from)).orderBy(history.ts);
    const rates = buildRateSeries(rows);
    const rateByTs = new Map(rates.map((rate) => [rate.ts, rate]));

    let downTotal = 0;
    let upTotal = 0;
    let downCount = 0;
    let upCount = 0;
    let memTotal = 0;
    let memCount = 0;
    let tempTotal = 0;
    let tempCount = 0;
    let clientsTotal = 0;
    let clientsCount = 0;
    let downMax: number | null = null;
    let upMax: number | null = null;
    let memMax: number | null = null;
    let tempMax: number | null = null;
    let clientsMax: number | null = null;

    const points: TrendPoint[] = rows.map((row) => {
      const rate = rateByTs.get(row.ts);
      const down = rate ? rate.down : null;
      const up = rate ? rate.up : null;

      if (down != null) {
        downTotal += down;
        downCount += 1;
        downMax = downMax == null ? down : Math.max(downMax, down);
      }
      if (up != null) {
        upTotal += up;
        upCount += 1;
        upMax = upMax == null ? up : Math.max(upMax, up);
      }
      if (row.memUsed != null) {
        memTotal += row.memUsed;
        memCount += 1;
        memMax = memMax == null ? row.memUsed : Math.max(memMax, row.memUsed);
      }
      if (row.tempC != null) {
        tempTotal += row.tempC;
        tempCount += 1;
        tempMax = tempMax == null ? row.tempC : Math.max(tempMax, row.tempC);
      }
      if (row.clients != null) {
        clientsTotal += row.clients;
        clientsCount += 1;
        clientsMax = clientsMax == null ? row.clients : Math.max(clientsMax, row.clients);
      }

      return {
        ts: row.ts,
        down,
        up,
        memUsed: row.memUsed,
        tempC: row.tempC,
        clients: row.clients,
      };
    });

    return {
      period,
      points: downsample(points, 90),
      summary: {
        samples: rows.length,
        downAvg: average(downTotal, downCount),
        downMax,
        upAvg: average(upTotal, upCount),
        upMax,
        memAvg: average(memTotal, memCount),
        memMax,
        tempAvg: average(tempTotal, tempCount),
        tempMax,
        clientsAvg: average(clientsTotal, clientsCount),
        clientsMax,
      },
    };
  }

  const rows = await expoDb.getAllAsync<AggregateDbRow>(AGGREGATE_SELECTS[config.kind], [from]);

  let totalSamples = 0;
  let downTotal = 0;
  let upTotal = 0;
  let memTotal = 0;
  let tempTotal = 0;
  let clientsTotal = 0;
  let downMax: number | null = null;
  let upMax: number | null = null;
  let memMax: number | null = null;
  let tempMax: number | null = null;
  let clientsMax: number | null = null;

  const points: TrendPoint[] = rows.map((row) => {
    const samples = row.samples > 0 ? row.samples : 1;
    totalSamples += row.samples;

    const down = row.down_sum != null ? row.down_sum / samples : null;
    const up = row.up_sum != null ? row.up_sum / samples : null;
    const memUsed = row.mem_used_sum != null ? row.mem_used_sum / samples : null;
    const tempC = row.temp_sum != null ? row.temp_sum / samples : null;
    const clients = row.clients_sum != null ? row.clients_sum / samples : null;

    if (row.down_sum != null) downTotal += row.down_sum;
    if (row.up_sum != null) upTotal += row.up_sum;
    if (row.mem_used_sum != null) memTotal += row.mem_used_sum;
    if (row.temp_sum != null) tempTotal += row.temp_sum;
    if (row.clients_sum != null) clientsTotal += row.clients_sum;

    if (row.down_max != null) downMax = downMax == null ? row.down_max : Math.max(downMax, row.down_max);
    if (row.up_max != null) upMax = upMax == null ? row.up_max : Math.max(upMax, row.up_max);
    if (row.mem_used_max != null) memMax = memMax == null ? row.mem_used_max : Math.max(memMax, row.mem_used_max);
    if (row.temp_max != null) tempMax = tempMax == null ? row.temp_max : Math.max(tempMax, row.temp_max);
    if (row.clients_max != null) clientsMax = clientsMax == null ? row.clients_max : Math.max(clientsMax, row.clients_max);

    return { ts: row.bucket_ts, down, up, memUsed, tempC, clients };
  });

  const sampleCount = totalSamples > 0 ? totalSamples : 1;

  return {
    period,
    points: downsample(points, 90),
    summary: {
      samples: totalSamples,
      downAvg: totalSamples > 0 ? downTotal / sampleCount : null,
      downMax,
      upAvg: totalSamples > 0 ? upTotal / sampleCount : null,
      upMax,
      memAvg: totalSamples > 0 ? memTotal / sampleCount : null,
      memMax,
      tempAvg: totalSamples > 0 ? tempTotal / sampleCount : null,
      tempMax,
      clientsAvg: totalSamples > 0 ? clientsTotal / sampleCount : null,
      clientsMax,
    },
  };
}
