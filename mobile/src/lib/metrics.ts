import type { HistoryRow } from '../db/schema';

export interface RatePoint {
  ts: number;
  down: number;
  up: number;
}

export interface ChartData {
  points: RatePoint[];
  down: number[];
  up: number[];
  latestDown: number | null;
  latestUp: number | null;
}

function rate(deltaBytes: number, deltaSeconds: number): number {
  if (deltaBytes < 0 || deltaSeconds <= 0) return 0;
  return (deltaBytes * 8) / deltaSeconds / 1_000_000;
}

/**
 * Скорости считаются на клиенте по дельте сырых счётчиков WAN из истории.
 * API отдаёт только накопительные байты — это часть договорённости.
 */
export function buildRateSeries(rows: HistoryRow[]): RatePoint[] {
  const points: RatePoint[] = [];

  for (let index = 1; index < rows.length; index += 1) {
    const previous = rows[index - 1];
    const current = rows[index];
    const deltaSeconds = (current.ts - previous.ts) / 1000;
    if (deltaSeconds <= 0) continue;

    const down =
      current.wanRxBytes != null && previous.wanRxBytes != null
        ? rate(current.wanRxBytes - previous.wanRxBytes, deltaSeconds)
        : 0;
    const up =
      current.wanTxBytes != null && previous.wanTxBytes != null
        ? rate(current.wanTxBytes - previous.wanTxBytes, deltaSeconds)
        : 0;

    points.push({ ts: current.ts, down, up });
  }

  return points;
}

export function downsample<T>(values: T[], maxPoints: number): T[] {
  if (values.length <= maxPoints) return values;

  const sampled: T[] = [];
  for (let index = 0; index < maxPoints; index += 1) {
    const sourceIndex = Math.min(values.length - 1, Math.round((index / (maxPoints - 1)) * (values.length - 1)));
    sampled.push(values[sourceIndex]);
  }
  return sampled;
}

export function buildChartData(rows: HistoryRow[], maxPoints = 36): ChartData {
  const series = buildRateSeries(rows);
  const sampled = downsample(series, maxPoints);
  const latest = series.length ? series[series.length - 1] : null;

  return {
    points: sampled,
    down: sampled.map((point) => point.down),
    up: sampled.map((point) => point.up),
    latestDown: latest ? latest.down : null,
    latestUp: latest ? latest.up : null,
  };
}
