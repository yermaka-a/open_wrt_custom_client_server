# OpenWrt Dashboard — свой сервер и мобильный клиент для роутера

Лёгкий JSON API на роутере (`uhttpd` + `ucode`) и нативный мобильный клиент
(Expo / React Native, Android/iOS) для мониторинга и управляемого
администрирования домашнего роутера OpenWrt. Проверено на **Cudy WR3000S**
(OpenWrt 25.12.7, aarch64), но подход подходит и для других роутеров OpenWrt
с `uhttpd`/`ucode` — нужно лишь поправить адреса и имена интерфейсов.

![Иконка и превью](artifacts/icon-preview.png)

## Зачем это нужно

- **Удобный мобильный дашборд вместо LuCI.** Штатный веб-интерфейс OpenWrt
  неудобен с телефона. Здесь — приложение с шестью вкладками, тёмной и светлой
  темами, локальной историей и трендами, которое открывается по LAN дома или
  через AmneziaWG вне дома.
- **Без облака и подписок.** Приложение общается напрямую с роутером; данные
  истории хранятся только на телефоне. API слушает только LAN и AmneziaWG и
  не публикуется в WAN.
- **Безопасное удалённое управление.** Чтение и действия разделены: отдельный
  read-токен и отдельный write-passkey. Тяжёлые действия (перезагрузка,
  перезапуск служб, WAN, Wi-Fi, обновление подписки Podkop, смена пресета
  Zapret) выполняются только после одноразового 6-значного кода из Telegram.
- **Управление обходом блокировок.** Podkop: список серверов, реальные задержки
  URL-test, выбор узла нажатием и обновление подписки с предварительной
  проверкой `sing-box check` и автоматическим откатом. Zapret: 11 встроенных
  пресетов, применение с бэкапом/откатом и возврат исходной конфигурации.
- **Экономично для роутера.** В рантайме API пишет только в `/tmp` (tmpfs);
  во флэш — только редкие действия (сохранение URL подписки, метаданные
  обновления, бэкапы Zapret). Постоянное потребление RAM нашим API-инстансом —
  порядка **1,6 МБ** (подробности ниже).
- **Полезные мелочи.** Клиенты Wi-Fi, каналы и загрузка, память/UBI/процессы,
  VPN AmneziaWG, скорость WAN и Wi-Fi, тренды за 1 ч / 24 ч / 7 д / 30 д /
  1 год / 5 лет, отключение Wi-Fi-клиента, перезапуск dnsmasq/firewall/odhcpd.

## Возможности

### Сервер (`backend/`)

- API **0.3.0**:
  - чтение: `GET /api/health`, `/api/overview`, `/api/podkop`, `/api/podkop/ping`,
    `/api/zapret`;
  - действия: `POST /api/actions/request` и `POST /api/actions/confirm`.
- Read-токен и write-passkey — разные секреты в файлах с правами `600`:
  `/etc/ucode-dashboard/token` и `/etc/ucode-dashboard/write_token`.
- OTP для тяжёлых действий: 6 цифр, TTL 120 с, 5 попыток, не чаще одного
  запроса в 10 с; сообщение отправляется в Telegram-бота.
- Белый список действий, без произвольных shell-команд и raw UCI:
  `client_kick`, `wan_reconnect`, `service_restart` (dnsmasq / firewall /
  odhcpd), `wifi_radio_restart` (radio0 / radio1), `reboot`,
  `podkop_update`, `podkop_select`, `zapret_apply`, `zapret_restore`.
  `client_kick` и `podkop_select` — лёгкие (только write-passkey), остальные —
  с кодом из Telegram.
- В ответы API не попадают: токены, пароли Wi-Fi, приватные/preshared-ключи
  AmneziaWG, URL подписки Podkop, VLESS/Reality-ключи.
- Аудит действий — `/tmp/ucode-dashboard/audit.log` (RAM, без секретов).
- Helpers:
  - `dashboard-podkop.sh` + `podkop-convert.jq` — Xray JSON → стандартные
    VLESS-ссылки, нормализация uTLS-отпечатков под sing-box, дедупликация,
    dry-run `sing-box check`, асинхронное применение, ожидание Clash API,
    откат при ошибке;
  - `dashboard-zapret.sh` — бэкап исходной/предыдущей конфигурации,
    `restore-def-cfg.sh sync <пресет>`, `sync_config.sh`, перезапуск и проверка
    сервиса/`nfqws`, откат при ошибке, возврат исходной конфигурации;
  - `dashboard-telegram.sh` — отправка текста (OTP) в Telegram.

### Клиент (`mobile/`)

- Expo SDK 58, React Native 0.88, TypeScript, Expo Router, SQLite + Drizzle ORM.
- **6 вкладок**: Обзор, Wi-Fi, Клиенты, VPN, Ресурсы, Настройки.
- Скрытые экраны (без нижней панели):
  - **Управление роутером** (`/manage`) — из «Настроек»: write-passkey,
    действия WAN/службы/Wi-Fi, отключение клиента, перезагрузка, OTP-карточка;
  - **Обход** (`/bypass`) — из «Настроек» и «Управления»: Podkop (узлы,
    задержки, выбор нажатием, возврат автовыбора, обновление подписки) и
    Zapret (статус, 11 пресетов, возврат исходной конфигурации).
- **VPN**: AmneziaWG и компактный блок «Podkop · обход» — текущий сервер,
  режим `автовыбор/вручную`, переключение узлов нажатием (write-passkey) и
  возврат автовыбора; полные настройки — по ссылке «Все настройки».
- **«Ресурсы»**: плашки и заголовки карточек нажимаемые — открывают модалку с
  расшифровкой значения (ОЗУ, кэш, swap, overlay, UBI, температура, тренды).
- Локальная история: сырые точки **24 часа** (шаг опроса, обычно 5 с),
  минутные агрегаты **30 дней**, часовые — **год**, суточные — **5 лет**;
  жёсткие лимиты строк (20 000 / 45 000 / 10 000 / 2 000); snapshot не чаще
  раза в 60 с, очистка раз в 10 минут. Тренды: 1 ч, 24 ч, 7 д, 30 д, 1 год, 5 лет.
- Fallback LAN → AmneziaWG, две темы, SecureStore для read-токена и
  write-passkey (в SQLite они не пишутся).
- Wi-Fi: `iwinfo` отдаёт скорость в кбит/с; API переводит в бит/с, приложение
  показывает **Мбит/с**. Это link rate Wi-Fi-соединения, а не фактическая
  пропускная способность; фактическая скорость WAN считается на клиенте по
  дельте счётчиков байтов.

## Архитектура

```text
┌──────────────────────────────┐         LAN 192.168.1.1:51900
│  Телефон: Expo / React Native│───────  или AmneziaWG 10.10.10.1:51900
│  SQLite (история)            │         (только эти адреса, не WAN)
│  SecureStore (токены)        │
└──────────────┬───────────────┘
               │ HTTP JSON + Bearer / X-Write-Key
┌──────────────▼───────────────┐
│ uhttpd.dashboard (ucode API) │
│  /api/overview → ubus/iwinfo │
│  /api/podkop  → Clash API    │
│  /api/zapret  → UCI + init   │
│  /api/actions → Telegram OTP │
└───────┬──────────────┬───────┘
        │              │
  Podkop/sing-box   zapret/nfqws   Telegram Bot API (OTP)
```

- API работает в отдельном экземпляре `uhttpd` (`uhttpd.dashboard`), не трогая
  настройки LuCI, и слушает заданные LAN/AWG-адреса.
- Секреты (URL подписки, VLESS-ключи, конфиги) остаются на роутере;
  приложение получает только метки, задержки и статусы.
- Клиент не требует сервера в интернете: всё взаимодействие идёт напрямую с
  роутером по LAN или через уже настроенный AmneziaWG.

## Требования

**Роутер**

- OpenWrt 25.12+ с `uhttpd`, `ubus`, `ucode`, `uhttpd-mod-ucode` (проверено на
  25.12.7; на более старых версиях имена пакетов могут отличаться).
- Пакеты: `curl`, `jq`, `grep`, `sed`, `ca-bundle` (для HTTPS-подписки и
  Telegram). В OpenWrt 25.12 используется `apk`; в старых — `opkg`.
- Для раздела Podkop: установленный **Podkop** с `sing-box` и режимом
  `proxy_config_type=urltest` (проверено на Podkop 0.7.24 / sing-box 1.13.21).
- Для раздела Zapret: установленный **zapret** с `/opt/zapret/restore-def-cfg.sh`
  и `/opt/zapret/sync_config.sh` (проверено на zapret-72).
- Для VPN-вкладки и удалённого доступа извне: настроенный AmneziaWG с адресом
  роутера в туннеле (по умолчанию `10.10.10.1`).
- Telegram-бот: `TG_TOKEN` и `TG_CHAT_ID` (можно переиспользовать
  `/etc/awg-telegram.conf` или создать отдельный
  `/etc/ucode-dashboard/telegram.conf`).

**Клиент**

- Для разработки: Node.js 22, npm, Expo Go SDK 58 на телефоне.
- Для сборки APK: JDK 17, Android SDK (platform `android-36`,
  `build-tools;36.0.0`, NDK `27.1.12297006`) — подробности и обход
  особенностей Windows в [mobile/README.md](mobile/README.md).
- Готовый APK: `com.openwrt.dashboard`, версия 1.1.0, `minSdk 24`
  (Android 7+), `targetSdk 36`, ABI `arm64-v8a`. Release-сборка подписана
  debug-keystore из Expo-шаблона (для установки на телефон достаточно; для
  публикации в магазине нужен собственный keystore). **APK не хранится в git —
  соберите его локально по инструкции ниже.**

## Развёртывание сервера

Все команды ниже — на роутере от `root` (или через SSH с компьютера).

1. Установите зависимости:

   ```sh
   apk update
   apk add uhttpd-mod-ucode ucode curl jq grep sed ca-bundle
   ```

   На старых OpenWrt: `opkg update && opkg install ...`.

2. Скопируйте `backend/` на роутер и запустите установщик:

   ```sh
   scp -O -r backend root@192.168.1.1:/tmp/
   ssh root@192.168.1.1
   sh /tmp/backend/install.sh
   ```

   При необходимости переопределите адреса/порт (значения по умолчанию —
   `DASHBOARD_PORT=51900`, `LAN_IP=192.168.1.1`, `AWG_IP=10.10.10.1`):

   ```sh
   LAN_IP=192.168.1.1 AWG_IP=10.10.10.1 DASHBOARD_PORT=51900 sh /tmp/backend/install.sh
   ```

   Установщик кладёт `api.uc` и helpers в `/etc/ucode-dashboard` и
   `/usr/bin`, создаёт read-токен и write-passkey (если их ещё нет), отдельный
   экземпляр `uhttpd.dashboard` с `ucode_prefix=/api=...` и перезапускает
   `uhttpd`. Скрипт идемпотентен — повторный запуск обновляет API и helpers,
   не меняя уже созданные токены.

3. Токены (не выводятся установщиком и не коммитятся):

   ```sh
   cat /etc/ucode-dashboard/token        # read-токен — в приложение: Настройки → API-токен
   cat /etc/ucode-dashboard/write_token  # write-passkey — в приложение: Управление роутером
   ```

   Оба файла имеют права `600`. Read-токен даёт только чтение; для действий
   нужен отдельный write-passkey.

4. Telegram. Создайте бота через @BotFather, узнайте `chat_id` и создайте файл
   `/etc/ucode-dashboard/telegram.conf` (права `600`):

   ```ini
   TG_TOKEN=123456789:AA...
   TG_CHAT_ID=123456789
   ```

   Если уже настроен `/etc/awg-telegram.conf` с теми же полями, его можно не
   дублировать — он используется как запасной. Проверка отправки:

   ```sh
   printf 'OpenWrt Dashboard: тест' | /usr/bin/dashboard-telegram.sh; echo $?
   ```

5. Проверьте API:

   ```sh
   T=$(cat /etc/ucode-dashboard/token)
   curl -sS -H "Authorization: Bearer $T" http://192.168.1.1:51900/api/health | jq
   curl -sS -H "Authorization: Bearer $T" http://192.168.1.1:51900/api/overview | jq '.system, .wan, .wifi'
   ```

   Через туннель AmneziaWG тот же API доступен по `http://10.10.10.1:51900`.

### Podkop (необязательно)

API читает состояние из Clash API Podkop (`http://192.168.1.1:9090/proxies`) и
`/etc/ucode-dashboard/podkop-state.json`. Первое обновление подписки сохраняет
URL в `/etc/ucode-dashboard/podkop-subscription` (600) — в приложение и логи
URL не возвращается.

- `podkop_update` (тяжёлое действие): helper скачивает подписку, конвертирует
  Xray JSON → VLESS, **проверяет кандидата через `sing-box check`**, делает
  бэкап `/etc/config/podkop` и `/etc/sing-box/config.json`, применяет список и
  ждёт появления `main-N-out` в Clash API. При ошибке возвращает прежнюю
  конфигурацию и перезапускает Podkop.
- `podkop_select` (лёгкое): `PUT /proxies/main-out` с `main-N-out` или `auto`;
  закрепляет узел или возвращает автовыбор URL-test.
- Подписка с Xray-специфичными `finalmask` не поддерживается sing-box: такие
  узлы пропускаются и их количество показывается в интерфейсе. uTLS-отпечатки
  вроде `hellofirefox_120` нормализуются к поддерживаемым (`firefox` и т.п.).
- **Важно:** не запускайте `https-dns-proxy` одновременно с Podkop — он
  переписывает `dhcp.@dnsmasq[0].server` и ломает DNS-маршрутизацию Podkop.
  Для DoH используйте встроенный `podkop.settings.dns_type=doh`.

### Zapret (необязательно)

`zapret_apply` (target — id одного из 11 пресетов) и `zapret_restore`.
Helper сохраняет `original.*` (исходная пользовательская конфигурация) и
`previous.*` в `/etc/ucode-dashboard/zapret-backup/` (каталог 700, файлы 600),
применяет `/opt/zapret/restore-def-cfg.sh sync <пресет>`, перезапускает
`/etc/init.d/zapret`, ждёт `running` и процесс `nfqws`, проверяет
`--comment=Strategy__<пресет>` в `/opt/zapret/config`. При ошибке — откат;
`zapret_restore` возвращает исходную конфигурацию. Штатный сброс настроек
Zapret сбрасывает и остальные параметры к дефолтам — приложение предупреждает
об этом и предлагает вернуть сохранённую исходную конфигурацию.

## Сборка и установка клиента

### Вариант 1: Expo Go (для разработки)

```sh
cd mobile
npm install
npx expo start
```

Откройте QR-код в Expo Go (SDK 58). Телефон и компьютер должны быть в одной
сети; если сеть изолирована — `npx expo start --tunnel`.

При первом запуске создаются локальная БД и миграции Drizzle. В **Настройках**
введите read-токен и нажмите «Сохранить и проверить». Адреса по умолчанию:

- LAN — `http://192.168.1.1:51900`;
- VPN — `http://10.10.10.1:51900`.

Затем откройте **Настройки → Управление роутером**, вставьте write-passkey.
Тяжёлые действия запросят код из Telegram.

### Вариант 2: локальная сборка APK

Нужны JDK 17 и Android SDK (platform 36, build-tools 36.0.0, NDK 27.1.12297006).
Кратко (Windows):

```powershell
cd mobile
npm install
npx expo prebuild --platform android --no-install
# при необходимости: короткий путь C:\owd, short CMake staging dir, build-tools 36.0.0
cd C:\owd\android
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-17'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
.\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Готовый APK: `android/app/build/outputs/apk/release/app-release.apk`
(в этой сборке — 34.45 МБ, arm64-v8a, `com.openwrt.dashboard`).
Подробная пошаговая инструкция с обходом длинных путей Windows, версиями
нативных модулей и скриншотами-превью — в [mobile/README.md](mobile/README.md).

После установки APK на телефон откройте приложение и пройдите те же шаги:
read-токен в «Настройках», write-passkey в «Управлении роутером».

## API (кратко)

Полный контракт — в [docs/API.md](docs/API.md).

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/health` | доступность, версия API, WAN |
| GET | `/api/overview` | система, память/флэш, WAN, Wi-Fi, клиенты, VPN, сеть, процессы |
| GET | `/api/podkop` | узлы Podkop, выбранный узел, режим `auto`/`manual`, статус подписки |
| GET | `/api/podkop/ping` | URL-test по всем узлам через Clash API |
| GET | `/api/zapret` | статус zapret, активная стратегия, 11 пресетов, статус применения |
| POST | `/api/actions/request` | запрос действия; тяжёлое — отправляет OTP в Telegram |
| POST | `/api/actions/confirm` | подтверждение одноразовым кодом |

Аутентификация: `Authorization: Bearer <read-token>` или `X-API-Key` для
чтения; `X-Write-Key: <write-passkey>` для действий. Параметры действий
передаются заголовками `X-Action`, `X-Action-Target`, `X-Action-Arg`.

## Безопасность и хранение секретов

- В репозитории **нет** токенов, паролей, ключей, URL подписки и конфигов
  роутера. Файлы `/etc/ucode-dashboard/token`, `write_token`,
  `podkop-subscription`, `zapret-backup/*`, `/etc/awg-telegram.conf` с правами
  `600` создаются/хранятся только на роутере.
- Read-токен и write-passkey на телефоне лежат в SecureStore (Keychain/Keystore),
  история — в SQLite; в БД токены не попадают.
- API слушает только LAN и AmneziaWG; **не пробрасывайте порт 51900 в WAN**.
  Соединение внутри LAN/AWG — plain HTTP; для внешнего доступа используйте
  AmneziaWG (или свой TLS-прокси).
- Действия — только из белого списка. Тяжёлые действия требуют OTP; OTP
  хранится только в `/tmp` (RAM), TTL 120 с, 5 попыток, rate limit 10 с.
- В `audit.log` не пишутся URL подписки и секреты; аудит тоже в `/tmp`.
- APK в репозитории не хранится и подписан debug-keystore для sideloading;
  для публикации в магазине создайте собственный keystore и не коммитьте его.
- Если токен или URL подписки «засветился» — замените содержимое
  соответствующего файла на роутере (ротация read/write-токена) и обновите
  его в приложении; URL подписки перевыпустите у провайдера.

## Ресурсы роутера (замеры на Cudy WR3000S)

- Всего RAM ~234 МиБ; свободно/доступно ~76–78 МиБ; swap не используется.
- Наш `uhttpd` dashboard — **~1,6 МиБ RSS**; helpers запускаются редко и
  кратковременно. Крупнейшие потребители — `sing-box` (~37 МиБ, Podkop),
  `dnsmasq` (~9 МиБ), `hostapd`/`wpa_supplicant`, `banip`, `nfqws` (~1,4 МиБ).
- В рантайме API пишет только в `/tmp/ucode-dashboard` (tmpfs, ~16 КБ).
- Во флэш пишутся только редкие действия: URL подписки (53 Б), метаданные
  успешного обновления (~1,1 КБ), бэкапы Zapret (~28 КБ). Каталог
  `/etc/ucode-dashboard` вместе с бэкапом API — ~144 КБ.
- Подробнее — [docs/ANALYTICS.md](docs/ANALYTICS.md) и
  [docs/CONTEXT.md](docs/CONTEXT.md).

## Структура репозитория

| Путь | Назначение |
|---|---|
| `backend/api.uc` | ucode-обработчик API (`/api/health`, `/api/overview`, `/api/podkop*`, `/api/zapret`, `/api/actions/*`) |
| `backend/install.sh` | установка на роутер: API, helpers, токены, `uhttpd.dashboard` |
| `backend/dashboard-telegram.sh` | отправка OTP/текста через Telegram-бота |
| `backend/dashboard-podkop.sh`, `backend/podkop-convert.jq` | обновление подписки Podkop: конвертация, проверка, применение, откат |
| `backend/dashboard-zapret.sh` | применение пресетов Zapret: бэкап, проверка, откат, возврат исходной конфигурации |
| `backend/README.md` | подробно о сервере, API и эксплуатации |
| `mobile/` | Expo-приложение: `src/app` (маршруты), `src/screens`, `src/db` (Drizzle), `assets` |
| `mobile/README.md` | сборка, запуск, APK, особенности Windows, ограничения |
| `design/` | дизайн-концепт (скриншоты, `prototype.html`, токены), генератор иконок `generate_icons.py` |
| `docs/API.md` | контракт API: поля, единицы, ошибки, примеры |
| `docs/DECISIONS.md` | архитектурные решения и обоснования |
| `docs/CONTEXT.md` | журнал разработки и заметки по эксплуатации |
| `docs/ANALYTICS.md` | замеры RAM/flash/UBI и нагрузки API |
| `docs/ANALYSIS-*.md` | анализ расширений, подписки Podkop и стратегий Zapret |
| `artifacts/icon-preview.png` | превью иконки (APK в git не хранится) |

## Ограничения и известные особенности

- Проверено на Cudy WR3000S / OpenWrt 25.12.7; на других роутерах проверьте
  имена интерфейсов (`phy0-ap0`, `phy1-ap0`, `awg0`) и адреса.
- APK собран, но запуск именно на реальном телефоне ещё не проверялся —
  проверьте ввод токенов, оба маршрута (LAN/AWG), экраны «Обход» и
  «Управление». В репозитории нет APK: соберите его локально.
- `https-dns-proxy` конфликтует с Podkop (см. выше). AdBlock-Fast при
  недоступности `o0.pages.dev` требует другого зеркала списка (например,
  jsDelivr).
- Встроенная поддержка Xray `finalmask` отсутствует (sing-box его не
  поддерживает); такие узлы пропускаются.
- Это домашний инструмент для доверенной сети, а не публичный сервис: нет
  TLS-терминации, ролей пользователей и защиты от физического доступа к
  роутеру/телефону.
- Скриншоты UI находятся в `design/` (дизайн-концепт); актуальное приложение
  может выглядеть немного иначе.

## Документация

- [docs/API.md](docs/API.md) — API-контракт.
- [backend/README.md](backend/README.md) — серверная часть и эксплуатация.
- [mobile/README.md](mobile/README.md) — клиент, сборка APK, ограничения.
- [design/README.md](design/README.md) — дизайн-концепт.
- [docs/DECISIONS.md](docs/DECISIONS.md) — почему сделано именно так.
- [docs/CONTEXT.md](docs/CONTEXT.md) — журнал разработки, замеры, заметки.

Проект использует OpenWrt (`uhttpd`, `ucode`, `ubus`), Podkop (`sing-box`),
zapret (`nfqws`), Expo / React Native. Лицензия шаблона Expo — в
[mobile/LICENSE](mobile/LICENSE).
