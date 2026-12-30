export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const digits = index === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[index]}`;
}

export function formatMemoryPair(used: number | null, total: number | null): string {
  if (used == null || total == null) return '—';
  const unit = 'МБ';
  return `${Math.round(used / 1024 / 1024)} из ${Math.round(total / 1024 / 1024)} ${unit}`;
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds == null || seconds < 0) return '—';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days} д ${hours} ч`;
  if (hours > 0) return `${hours} ч ${minutes} мин`;
  return `${minutes} мин`;
}

export function formatMbps(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (value >= 100) return value.toFixed(0);
  return value.toFixed(1);
}

export function formatAge(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  if (seconds <= 1) return 'сейчас';
  if (seconds < 60) return `${Math.floor(seconds)} с`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} мин`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} ч`;
  return `${Math.floor(seconds / 86400)} д`;
}

export function formatAgeAgo(seconds: number | null | undefined): string {
  if (seconds == null) return '—';
  const age = formatAge(seconds);
  return age === 'сейчас' ? age : `${age} назад`;
}

export function formatTime(timestamp: number | null | undefined): string {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function signalQuality(signal: number | null | undefined): 'excellent' | 'good' | 'weak' | 'unknown' {
  if (signal == null) return 'unknown';
  if (signal >= -60) return 'excellent';
  if (signal >= -70) return 'good';
  return 'weak';
}

export function signalLabel(signal: number | null | undefined): string {
  const quality = signalQuality(signal);
  if (quality === 'excellent') return 'Отличный';
  if (quality === 'good') return 'Хороший';
  if (quality === 'weak') return 'Слабый';
  return 'Нет данных';
}

export function clientName(client: { hostname: string | null; mac: string }): string {
  return client.hostname?.trim() || 'Без имени';
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length || name === 'Без имени') return '?';
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

export function compactChannelWidth(htmode: string | null | undefined): string {
  if (!htmode) return '—';
  const match = htmode.match(/(\d+)/);
  return match ? `${match[1]} МГц` : htmode;
}

export function percent(value: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.min(100, Math.max(0, (value / total) * 100));
}
