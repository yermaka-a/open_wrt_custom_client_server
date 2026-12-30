import { openDatabaseSync } from 'expo-sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';

import * as schema from './schema';

/**
 * Одно соединение на всё приложение. enableChangeListener нужен для live-query
 * Drizzle; WAL и foreign_keys применяем до миграций.
 */
export const expoDb = openDatabaseSync('openwrt-dashboard.db', {
  enableChangeListener: true,
});

expoDb.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

export const db = drizzle(expoDb, { schema });
