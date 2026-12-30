import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Настройки приложения (одна строка, id = 1).
 * Токен сюда не попадает — он хранится в expo-secure-store.
 */
export const settings = sqliteTable('settings', {
  id: integer('id').primaryKey(),
  lanUrl: text('lan_url').notNull(),
  vpnUrl: text('vpn_url').notNull(),
  intervalSec: integer('interval_sec').notNull(),
  theme: text('theme').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/**
 * Последний полный снимок /api/overview — для мгновенного показа
 * и офлайн-старта, пока идёт первый запрос.
 */
export const latestSnapshot = sqliteTable('latest_snapshot', {
  id: integer('id').primaryKey(),
  ts: integer('ts').notNull(),
  source: text('source').notNull(),
  payload: text('payload').notNull(),
});

/**
 * Компактная история для графиков. Полный JSON сюда не пишется.
 * ts — миллисекунды; сырые счётчики WAN нужны для расчёта скорости
 * на клиенте (в API готовых скоростей нет).
 */
export const history = sqliteTable(
  'history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ts: integer('ts').notNull(),
    source: text('source').notNull(),
    wanUp: integer('wan_up', { mode: 'boolean' }),
    memUsed: integer('mem_used'),
    memTotal: integer('mem_total'),
    tempC: real('temp_c'),
    clients: integer('clients'),
    clients24: integer('clients_24'),
    clients5: integer('clients_5'),
    wanRxBytes: integer('wan_rx_bytes'),
    wanTxBytes: integer('wan_tx_bytes'),
    awgHandshakeS: integer('awg_handshake_s'),
    awgUp: integer('awg_up', { mode: 'boolean' }),
  },
  (table) => [index('history_ts_idx').on(table.ts)],
);

export type SettingsRow = typeof settings.$inferSelect;
export type HistoryRow = typeof history.$inferSelect;
export type NewHistoryRow = typeof history.$inferInsert;

function aggregateTable(name: string) {
  return sqliteTable(name, {
    bucketTs: integer('bucket_ts').primaryKey(),
    samples: integer('samples').notNull(),
    memUsedSum: integer('mem_used_sum'),
    memUsedMax: integer('mem_used_max'),
    tempSum: real('temp_sum'),
    tempMax: real('temp_max'),
    clientsSum: integer('clients_sum'),
    clientsMax: integer('clients_max'),
    wanRxDelta: integer('wan_rx_delta'),
    wanTxDelta: integer('wan_tx_delta'),
    downSum: real('down_sum'),
    downMax: real('down_max'),
    upSum: real('up_sum'),
    upMax: real('up_max'),
  });
}

export const historyMinute = aggregateTable('history_minute');
export const historyHour = aggregateTable('history_hour');
export const historyDay = aggregateTable('history_day');

export type AggregateRow = typeof historyMinute.$inferSelect;
