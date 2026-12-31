# OpenWrt Dashboard — мобильный клиент

Expo-приложение для мониторинга и подтверждаемого управления роутером OpenWrt:
шесть вкладок (Обзор, Wi-Fi, Клиенты, VPN, Ресурсы, Настройки), две темы,
polling `/api/overview`, fallback LAN → AmneziaWG, локальная история и тренды
в SQLite (Drizzle ORM), удалённые действия с Telegram-подтверждением,
скрытый экран «Обход» (`/bypass`) с состоянием Podkop и Zapret.
Бэкенд и контракт API — в соседнем каталоге `../backend` и `../docs/API.md`.

## Запуск (Expo Go)

Требуется Node.js и Expo Go с поддержкой SDK 58.

```powershell
npm install
npx expo start
```

Откройте QR-код в Expo Go. Если телефон и компьютер в разных сетях:

```powershell
npx expo start --tunnel
```

В приложении откройте **Настройки**, вставьте API-токен
(`cat /etc/ucode-dashboard/token` на роутере) и нажмите «Сохранить и проверить».
Адреса по умолчанию:

- LAN — `http://192.168.1.1:51900`;
- VPN — `http://10.10.10.1:51900`.

Для управления откройте **Настройки → Управление роутером**, вставьте отдельный
write-passkey (`cat /etc/ucode-dashboard/write_token` на роутере) и сохраните.
Тяжёлые действия требуют 6-значный код из Telegram-бота; без кода не
выполняются. Код отправляется через `/etc/awg-telegram.conf` (или
`/etc/ucode-dashboard/telegram.conf`).

Для просмотра обхода откройте **Настройки → Обход блокировок** (или
**Управление роутером → Обход**). Экран `/bypass` показывает:

- **Podkop**: список серверов, задержку URL-test (кнопка «Проверить все»),
  выбранный узел; **выбор узла нажатием** (write-passkey, без кода;
  «Вернуть автовыбор» включает URL-test обратно); обновление подписки — только после ввода write-passkey и
  кода из Telegram. Пока helper обновляет подписку, приложение раз в 2 секунды
  опрашивает `/api/podkop` и показывает фазу; при ошибке helper откатывается
  на прежний список. Кнопка заблокирована, если backend сообщает
  `subscription.update_supported=false` (на роутере нет маркера безопасного
  helper);
- **Zapret**: статус `nfqws`, активный комментарий стратегии, режим и порты,
  список 11 встроенных пресетов. Нажатие на пресет запускает применение
  (write-passkey + код из Telegram); приложение опрашивает `/api/zapret` и
  показывает фазу. Перед применением helper сохраняет исходную конфигурацию,
  при ошибке откатывается; кнопка «Вернуть исходную настройку» возвращает
  пользовательскую стратегию, сохранённую перед первым применением пресета.

URL подписки, VLESS-ссылки и Reality-ключи в приложение не возвращаются.

## Стек

- Expo SDK 58.1.5, React 19.3.0, React Native 0.88.2, TypeScript;
- Expo Router (`src/app/`, `Tabs` из `expo-router/js-tabs`);
- `expo-sqlite` + Drizzle ORM ^0.45.4, миграции `drizzle-kit`;
- `expo-secure-store` для read-токена и write-passkey, `expo-clipboard`, `expo-linear-gradient`,
  `react-native-svg`, `@expo/vector-icons`.

Стили — `StyleSheet` с токенами из `../design/tokens.json`; NativeWind не
подключён (официальный `expo-tailwind-setup` удалён из `expo/skills`
31.08.2026, а NativeWind v5 — RC).

## Структура

```text
src/
  app/           маршруты Expo Router: _layout, index, wifi, clients, vpn, resources, settings, manage, bypass
  screens/       экраны (Обзор, Wi-Fi, Клиенты, VPN, Ресурсы, Настройки, Управление, Обход)
  components/    Screen, TabBar, Sparkline, ui (Card, LivePill, Bar, ...)
  state/         DashboardProvider: миграции, polling, fallback, настройки
  api/           HTTP-клиент, токен, таймауты, ошибки
  db/            Drizzle-схема, соединение, репозиторий
  lib/           форматирование, расчёт скоростей, тексты ошибок действий
  theme/         токены обеих тем
  types/         типы ответов API
drizzle/         SQL-миграции + migrations.js (встраиваются в бандл)
```

## База данных

- `settings` — одна строка: `lan_url`, `vpn_url`, `interval_sec`, `theme`;
- `latest_snapshot` — последний полный ответ `/api/overview`;
- `history` — сырая точка на каждый успешный опрос; хранится **24 часа**
  (обычно шаг 5 с), жёсткий лимит 20 000 строк;
- `history_minute` — минутные агрегаты (суммы/максимумы) за **30 дней**, лимит 45 000;
- `history_hour` — часовые агрегаты за **год**, лимит 10 000;
- `history_day` — суточные агрегаты за **5 лет**, лимит 2 000.

Один опрос = одна транзакция: сырая точка + upsert минутного бакета. Snapshot
пишется не чаще раза в 60 с, очистка — раз в 10 минут и по жёстким лимитам
строк. Часовые/суточные агрегаты пересобираются из закрытых минут/часов.
Тренды на экране «Ресурсы»: 1 ч / 24 ч (сырые), 7 д / 30 д (минуты),
1 год (часы), 5 лет (сутки). Длинные тренды строятся только за периоды, когда
приложение было открыто.

Токены в БД не пишутся — только в `expo-secure-store`. Миграции применяются
при старте через `useMigrations`; при изменении схемы:

```powershell
npm run db:generate
```

## Проверки

```powershell
npx @expo/agent-cli typecheck
npx @expo/agent-cli lint
npx expo export --platform android --no-bytecode --output-dir dist
```

`--no-bytecode` нужен только на этой Windows-машине: Hermes-компилятор не
может записать `.hbc` во временную папку. JS-бандл при этом собирается.

## Сборка APK (Windows, проверено 2026-12-31)

Нужны Node 22, JDK 17, Android SDK (platform `android-36`,
`build-tools;36.0.0`, NDK `27.1.12297006`). Нативные зависимости
зафиксированы в `package.json`: `react-native-reanimated@4.7.1`,
`react-native-worklets@0.13.3`, `react-native-gesture-handler@3.3.0` —
это версии, совместимые с Expo SDK 58 / RN 0.88. Более новые 4.9.0/0.15.0
требовали правки `expo-modules-core`, а 4.8.1/0.14.3 не собираются с RN 0.88.

На Windows путь к проекту получается длиннее 260 символов (CMake/ninja
падает на `mkdir(CMakeFiles/...): No such file or directory`, в том числе
на codegen `react-native-gesture-handler`). Junction не помогает — Gradle
раскрывает реальный путь. Поэтому собираем из короткой **реальной** копии:

1. Скопировать `mobile` в `C:\owd` (можно robocopy `/E`, исключив
   `android\build`, `android\app\build`, `android\.gradle`, `.cxx`, `.expo`,
   `dist`). После изменений исходников — синхронизировать копию.
2. Прописать `C:\owd\android\local.properties`:
   `sdk.dir=C:\\Users\\<user>\\AppData\\Local\\Android\\Sdk` (вместо `<user>` —
   имя пользователя Windows).
3. В `C:\owd\android\app\build.gradle` в блок `android { … }` добавить
   короткий staging-каталог CMake:

   ```groovy
   externalNativeBuild {
       cmake {
           buildStagingDirectory = new File("C:/b/app")
       }
   }
   ```

4. Удалить все `node_modules\**\android\.cxx` и `android\app\.cxx`
   (после смены версий нативных модулей это обязательно — иначе CMake
   собирает смесь старых заголовков и новых исходников).
5. Собрать:

```powershell
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-17'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
cd C:\owd\android
.\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```

APK: `android/app/build/outputs/apk/release/app-release.apk`. Package —
`com.openwrt.dashboard`. Release подписан debug-keystore из Expo-шаблона
(для установки на телефон достаточно; для магазина нужен собственный
keystore). Собранный APK (arm64-v8a, 34.45 МБ, версия 1.1.0) лежит в
`../artifacts/openwrt-dashboard-1.1.0-arm64.apk`.

Иконки (`assets/icon.png`, `android-icon-{foreground,background,monochrome}.png`,
`favicon.png`, `splash-icon.png`) генерируются скриптом
`../design/generate_icons.py`; после изменения иконок нужно повторить
`expo prebuild` и сборку APK.

## Ограничения

- запуск на реальном телефоне/эмуляторе ещё не проверялся;
- Telegram-подтверждение и write-API проверены на роутере через `curl`;
  экран «Управление» и скрытый маршрут `/manage` на устройстве ещё не
  проверялись;
- экран «Обход» (`/bypass`) и новые read-эндпоинты `/api/podkop*` и
  `/api/zapret` на устройстве ещё не проверялись; обновление подписки Podkop
  и применение/возврат пресетов Zapret проверены на роутере через API/helper,
  но не через UI на телефоне;
- web-платформа не настраивалась (`react-native-web` не установлен);
- `android.package` / `ios.bundleIdentifier` заданы (`com.openwrt.dashboard`);
- cleartext HTTP уже разрешён: iOS — `NSAllowsArbitraryLoads`, Android —
  `expo-build-properties` (`usesCleartextTraffic: true`).

Подробности и история решений — в `../docs/CONTEXT.md` и
`../docs/DECISIONS.md`.
