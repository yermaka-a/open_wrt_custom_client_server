const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Нужно, чтобы Drizzle мог импортировать .sql-файлы миграций.
config.resolver.sourceExts.push('sql');

module.exports = config;
