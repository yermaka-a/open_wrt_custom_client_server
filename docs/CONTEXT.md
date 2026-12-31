# Контекст проекта

Последнее обновление: 2026-12-31 (Asia/Irkutsk).

## Цель

Кастомный мобильный клиент (React Native/Expo) для мониторинга OpenWrt:
красивый дашборд, polling JSON с роутера. Дома — напрямую по LAN, вне дома —
через AmneziaWG. Вся история и производные метрики — на клиенте; API на
роутере лёгкое: чтение — read-only, управляющие действия — только из
whitelist, с отдельным write-passkey и Telegram-подтверждением.

## Обход блокировок: Podkop и Zapret (статус на 2026-12-31)

- **Что сделано и выложено:**
  - API 0.3.0: `GET /api/podkop`, `GET /api/podkop/ping`, `GET /api/zapret`,
    действие `podkop_update` (тяжёлое, URL подписки не пишется в аудит).
    Обновление подписки **асинхронное**: confirm сразу возвращает
    `executed: true`, helper запускается через `setsid`, прогресс —
    `/tmp/ucode-dashboard/podkop-update.json`, API отдаёт
    `subscription.updating/update_phase/update_error`.
  - helper v2 `backend/dashboard-podkop.sh` + `podkop-convert.jq`: Xray JSON →
    VLESS, нормализация `fp` под sing-box, дедупликация, пропуск `finalmask`,
    **`sing-box check` кандидата до изменений**, бэкап конфигов, замена
    `podkop.main.urltest_proxy_links`, reload, ожидание `main-N-out`, rollback
    при любой ошибке (включая аварийный выход). Есть режим `validate`
    (только проверка кандидата).
  - мобильный клиент: скрытый экран «Обход» (`/bypass`) из «Настроек» и
    «Управления»; Podkop: узлы, задержки URL-test, выбранный узел, обновление
    подписки через Telegram-код с опросом статуса; выбор узла по нажатию
    (лёгкое действие `podkop_select`, только write-passkey) и возврат
    автовыбора; Zapret: статус, активная
    стратегия, список 11 пресетов с применением по нажатию, возврат исходной
    конфигурации, подтверждение через Telegram-код и опрос статуса.
  - Zapret: action `zapret_apply` (target = id пресета из белого списка) и
    `zapret_restore`; helper `backend/dashboard-zapret.sh`:
    - сохраняет `original.*` (первая пользовательская конфигурация, не
      перезаписывается) и `previous.*` в `/etc/ucode-dashboard/zapret-backup/`;
    - применяет `/opt/zapret/restore-def-cfg.sh sync <preset>` (сброс к дефолтам
      + стратегия + `sync_config.sh`);
    - перезапускает `/etc/init.d/zapret`, ждёт `running` и процесс `nfqws`,
      проверяет `--comment=Strategy__<preset>` в `/opt/zapret/config`;
    - при ошибке возвращает `previous.*` и перезапускает zapret.
- **Боевой тест Zapret 2026-12-31 прошёл:** применён `v6_by_StressOzz`
  (`Strategy__v6_by_StressOzz`, `running`, `nfqws` работает), затем выполнен
  `zapret_restore` — вернулась исходная `Custom_YouTube_Discord_Strategy`,
  `run_on_boot=1` сохранён, сервис `running`. Бэкап исходной конфигурации:
  `/etc/ucode-dashboard/zapret-backup/original.{conf,opt,comment}` (600).
  Podkop/DNS/AdBlock-Fast не затронуты.
- **Причина сбоя 2026-12-30 найдена:** в 5 из 7 ссылок был
  `fp=hellofirefox_120` — sing-box 1.13.21 не поддерживает такой uTLS-отпечаток
  (`unknown uTLS fingerprint`), поэтому reload с новым списком падал (Reality
  без uTLS тоже не работает). Исправлено в конвертере: отпечаток
  нормализуется к поддерживаемому (`hellofirefox_120` → `firefox`, и т.п.).
  `sing-box check` на кандидате теперь проходит (rc=0).
- **Боевой тест 2026-12-31 прошёл:** подписка применена, Podkop перезапущен
  за ~11 с; узлов **7** (11 кандидатов, 5 `finalmask` пропущены), все 7
  отвечают URL-test: **246–616 мс**, выбран `main-1-out`
  («🇩🇪Германия · backup-vkc», 280 мс). State-файл записан, `update_error=null`,
  `update_supported=true`. Podkop `enabled/running`, `dns_configured=1`,
  `dhcp_config_status=1`, DNS резолвит, AdBlock-Fast блокирует 103 337
  доменов. `dns_type=udp`, `dns_server=1.1.1.1`.
- **Выбор узла Podkop (2026-12-31):** добавлено лёгкое действие
  `podkop_select` (только write-passkey, без кода из Telegram): target =
  `main-N-out` или `auto`. Backend делает `PUT /proxies/main-out` с
  `{"name":"main-N-out"|"main-urltest-out"}` и проверяет наличие узла в
  Clash API. `/api/podkop` теперь отдаёт `mode` (`auto`/`manual`) и
  `auto_selected`; `selected` — фактически активный узел. В приложении узел
  выбирается нажатием, в ручном режиме есть кнопка «Вернуть автовыбор».
  Проверено на роутере: `main-5-out` → `mode=manual`, `auto` → выбран
  `main-4-out`; прежний ручной выбор `main-2-out` восстановлен.
- **Файлы на роутере:** `/usr/bin/dashboard-podkop.sh` (v2),
  `/usr/share/ucode-dashboard/podkop-convert.jq` (новый), маркер
  `/etc/ucode-dashboard/podkop-update-safe` (600),
  `/etc/ucode-dashboard/podkop-subscription` (600 — сохранённый URL подписки,
  нужен для будущих обновлений), `/etc/ucode-dashboard/podkop-state.json`.
  Zapret: `/usr/bin/dashboard-zapret.sh` (755), маркер
  `/etc/ucode-dashboard/zapret-apply-safe` (600), каталог бэкапов
  `/etc/ucode-dashboard/zapret-backup/` (700). API-бэкапы:
  `api.uc.bak-20261231`, `api.uc.bak-20261231-2`, `api.uc.bak-20261231-3`.
  Бэкапы API: `api.uc.bak-20261231` (0.2.0) и `api.uc.bak-20261231-2`
  (предыдущая 0.3.0). Ручной бэкап прежних 6 узлов:
  `/tmp/podkop-manual-backup.conf` (RAM, 600) — можно удалить после
  подтверждения, что новые 7 узлов устраивают.
- **Правило:** перед изменениями Podkop/Zapret проверять кандидата (dry-run
  `sing-box check`), иметь бэкап и rollback; не применять без явного согласия
  пользователя.
- **Следующие шаги:** проверить экран «Обход» на телефоне (Podkop и Zapret);
  при желании — тонкая настройка Zapret (порты, desync-параметры) отдельно от
  пресетов; удалить временный SSH-ключ и `/tmp/podkop-manual-backup.conf`
  после завершения работ.

## Аудит 2026-12-31: Wi-Fi, флэш, RAM, Telegram-бэкап

### Wi-Fi: единицы скорости (исправлено)

- `iwinfo` (`info.bitrate`, `assoclist[].rx.rate`/`tx.rate`) отдаёт скорость в
  **кбит/с**: например `65000` соответствует `65.0 MBit/s` в `iw station dump`.
- В API эти значения передавались как есть, а клиент делил на `1 000 000`,
  занижая скорость Wi-Fi в 1000 раз. Исправлено в `api.uc`: к значениям
  `iwinfo` применяется `× 1000`, API отдаёт бит/с (как и описано в
  `docs/API.md`), приложение показывает Мбит/с делением на `1 000 000`.
- Проверено на роутере: `65 000 000` → 65.0 Мбит/с, `1 200 900 000` → 1200.9
  Мбит/с (совпадает с `iw`). WAN-скорость на «Обзоре»/«Ресурсах» считается
  отдельно и корректно: `(Δбайт × 8) / Δсекунд / 1 000 000` по счётчикам
  `network.wan.rx_bytes/tx_bytes`.

### Запись во флэш

- Наш API в рантайме пишет только в `/tmp/ucode-dashboard` (tmpfs, RAM):
  `pending/`, `audit.log`, `last-otp`, `otp-message.txt`,
  `podkop-update.json`, `zapret-apply.json`. Текущий объём — ~16 КБ.
- Во флэш (`/etc/ucode-dashboard`, overlay) пишутся только редкие действия:
  `podkop-subscription` (53 Б, при смене URL), `podkop-state.json` (~1.1 КБ,
  после успешного обновления подписки), `zapret-backup/*` (~28 КБ, при
  применении/возврате пресета Zapret), а также `install.sh` при установке.
  Периодических записей во флэш у сервера нет; логи идут в `logd` (RAM,
  `log_size=128`, `log_file` не задан).
- Размер `/etc/ucode-dashboard` после уборки старых бэкапов API — ~144 КБ
  (включая актуальный `api.uc.bak-20261231-4` ~42 КБ); свободно на overlay
  ~14.5 МБ из 44.1 МБ. Оставшиеся бэкапы: `api.uc.bak-20261231-4`.
- Cron (не наш): `awg-telegram.sh` каждую минуту и `podkop list_update` раз в
  сутки; `awg-telegram.sh` пишет на флэш состояние только при смене endpoint,
  время отправки — в `/tmp` (RAM).

### RAM (замер 2026-12-31)

- Всего 239 504 КБ (~234 МиБ); `free`: used ~106 296 КБ, available ~78 164 КБ,
  swap 118 780 КБ не используется. Сумма RSS процессов ~88.5 МБ.
- Крупнейшие: `sing-box` ~36.8 МБ (Podkop), `dnsmasq` ~8.9 МБ, `hostapd`
  ~3.4 МБ, `wpa_supplicant` ~2.9 МБ, `rpcd` ~2.8 МБ, `netifd` ~2.4 МБ,
  `banip-service` ~3.5 МБ (2 процесса), `uhttpd` LuCI ~1.8 МБ, **наш
  `uhttpd` dashboard ~1.6 МБ**, `procd` ~1.4 МБ, `nfqws` ~1.35 МБ,
  `logd` ~1.3 МБ.
- Наш сервер занимает ~1.6 МБ RSS постоянно; helper'ы запускаются редко и
  кратковременно. Запас RAM ~76 МиБ — для новых функций (в т.ч. отправки
  конфигурации в Telegram) достаточно; новых демонов не требуется.

### Telegram-бэкап по запросу

- В соседнем проекте уже есть `/usr/bin/awg-telegram.sh` с режимом
  `--force`: он отправляет актуальный клиентский конфиг AmneziaWG (с текущим
  WAN endpoint) в Telegram; `SEND_QR=1`, шаблон `/etc/awg-telegram/client.conf`,
  конфиг бота `/etc/awg-telegram.conf`. Этот же скрипт уже запускается из
  cron раз в минуту и отправляет конфиг при смене IP/по расписанию.
- **Можно добавить действие `telegram_config`** (write-passkey + код из
  Telegram): confirm → `/usr/bin/awg-telegram.sh --force`. Это отправит
  конфиг в чат бота; сервер при этом не пишет флэш (только `/tmp`). Скрипт
  удаляет предыдущее отправленное сообщение, если его message_id сохранён в
  `/tmp` (после перезагрузки он теряется).
- Для полноценного бэкапа конфигурации роутера (tar.gz c `/etc/config`,
  ключами и т.п.) нужен отдельный helper с `sendDocument` и, желательно,
  шифрованием/предупреждением: такие файлы содержат приватные ключи и
  токены. Пока не реализовано.

## Финальная сборка APK и чистка клиента (2026-12-31)

- **APK собран (актуальная версия 1.1.0):** `artifacts/openwrt-dashboard-1.1.0-arm64.apk` — 34.45 МБ,
  `applicationId=com.openwrt.dashboard`, versionCode 2, versionName 1.1.0,
  minSdk 24, targetSdk 36, ABI arm64-v8a, подпись APK Signature Scheme v2
  (debug-keystore из Expo-шаблона). SHA-256:
  `515523516032DE2677592B0DB8B5A8862A0280EFC44FB095C6B60493B8BCC04D`.
  Предыдущая сборка 1.0.0 (34.42 МБ, SHA-256 `AEEC23F1…F12F7CF12B`) заменена.
  Иконка обновлена 2026-12-31: тёмный градиент, бирюзово-синие Wi-Fi-дуги и
  роутер с LED; сгенерированы `icon.png`, adaptive
  foreground/background/monochrome, `favicon.png`, `splash-icon.png`
  (генератор — `design/generate_icons.py`, превью —
  `artifacts/icon-preview.png`; в APK попала новая иконка, проверено
  `mipmap-xxxhdpi/ic_launcher.webp`).
  В JS-бандле проверено наличие `podkop_select` (выбор узла) и отсутствие
  удалённых текстов.
- **Сборка на Windows:** понадобились JDK 17, `build-tools;36.0.0`,
  NDK 27.1.12297006 (Gradle скачал), короткий реальный путь `C:\owd`
  (junction не помогает — Gradle раскрывает реальный путь) и короткий
  `buildStagingDirectory = C:/b/app` для `:app` в `android/app/build.gradle`.
  Нативные версии — официальные для Expo SDK 58: `reanimated 4.7.1`,
  `worklets 0.13.3`, `gesture-handler 3.3.0`; более новые 4.9.0/0.15.0
  требуют правки `expo-modules-core`, 4.8.1/0.14.3 не собираются с RN 0.88.
  WSL проверен — там нет Node/JDK/Android SDK, поэтому сборка осталась на
  Windows. Подробная инструкция — в `mobile/README.md`.
- **Чистка клиента:** убрана устаревшая карточка «Только просмотр» и
  исправлен текст про «7 дней» (реально: сырые 24 ч, минутные 30 д, часовые
  год, суточные 5 лет); сокращены подсказки на экранах «Обход» и
  «Управление»; убран дубль вкладки «Обзор» (скрытые маршруты больше не
  попадают в `TabBar`); исправлены единицы Wi-Fi (кбит/с → бит/с в API);
  добавлен выбор узла Podkop нажатием (`podkop_select`) и возврат автовыбора.
- **Backend-проверки:** синтаксис `api.uc` и всех helper-скриптов OK;
  `/api/health`, `/api/overview`, `/api/podkop`, `/api/zapret` отвечают 200;
  Podkop `running/dns_configured=1`, zapret `running` (Custom_...), AdBlock
  103 337 доменов, DNS резолвит. API-бэкап: `api.uc.bak-20261231-5`.
- **Что осталось:** установить APK на телефон и проверить UI (read/write,
  «Обход», выбор узла, Zapret); затем удалить временный SSH-ключ из
  `/etc/dropbear/authorized_keys`, локальный `%TEMP%\openwrt-dash-key` и при
  желании `C:\owd` (копия для сборки) и `/tmp/podkop-manual-backup.conf`.

## Доработки 2026-12-31 (вечер): Podkop, «Ресурсы», VPN, скорость WAN

- **Podkop: список узлов исправлен.** Причина: `collect_podkop` брал список из
  `podkop-state.json` (7 узлов с последнего обновления подписки), даже если в
  Podkop осталось 5 ссылок. Теперь источник истины —
  `podkop.main.urltest_proxy_links`; state используется только для меток и
  статистики, если состав совпадает (`subscription.state_matches`). Метки при
  ручных правках декодируются из фрагмента `#...` ссылки. Проверено на
  роутере: `uci_links=5`, API вернул 5 узлов
  (`Польша`, `Резерв`, `Германия | Без роутинга`, `Великобритания`, `США`),
  `state_matches=false`, `count=5`. API-бэкап: `api.uc.bak-20261231-6`.
  (Старый `api.uc.bak-20261231-5` можно удалить.)
- **«Ресурсы»: пояснения.** Плашки и заголовки карточек ОЗУ/flash стали
  нажимаемыми — открывается модалка с расшифровкой значения. Добавлены
  описания для всех счётчиков памяти, flash/UBI, температуры, uptime, load
  average и трендов; в ОЗУ добавлена плашка Swap (использовано/всего);
  пояснение «Занято = всего − доступно» переписано по-русски; под списком
  процессов указано, что полоска — доля от крупнейшего процесса, а не от всей
  RAM.
- **Podkop на вкладке VPN.** Добавлен компактный блок «Podkop · обход»:
  текущий сервер, режим `авто/вручную`, список узлов с задержкой и
  переключение нажатием (`podkop_select`, только write-passkey), кнопка
  «Вернуть автовыбор (URL-test)» и ссылка «Все настройки» → `/bypass`.
  AmneziaWG и Podkop независимы: переключение Podkop не меняет туннель AWG.
- **Скорость WAN на «Обзоре» проверена.** Формула
  `Δбайт × 8 / Δсек / 1 000 000` корректна; `network.wan.rx_bytes` из
  `/proc/net/dev` совпал с `/sys/class/net/wan/statistics/rx_bytes`
  (`5902246779`). Значения 0.7 / 0.2 Мбит/с — это ~87.5 / 25 КБ/с, нормально
  для простоя/фонового трафика; контрольный 11-секундный замер дал
  0.26 Мбит/с вход и 3.91 Мбит/с выход. Это фактический трафик WAN за
  последний интервал опроса, а не link rate Wi-Fi и не скорость тарифа. На
  «Обзор» добавлено пояснение; средние/максимумы — в «Ресурсах» → «Тренды».
- **Zapret / blockcheck.** `/opt/zapret/blockcheck.sh` на роутере есть
  (64 КБ), но сам скрипт предупреждает: запускать только при отключённых всех
  DPI-bypass средствах и без VPN. То есть для корректного подбора нужно
  временно остановить Zapret (и, вероятно, Podkop), прервав интернет на
  минуты. Поэтому автоматический запуск из приложения не делали и сам
  blockcheck не запускали. Возможный следующий шаг — отдельный асинхронный
  режим «Диагностика» с явным предупреждением и ручным подтверждением, логом в
  `/tmp` и последующим сохранением пользовательской стратегии (с валидацией
  `NFQWS_OPT` и откатом). Сейчас в приложении по-прежнему только 11 пресетов
  и возврат исходной конфигурации.
- **APK 1.1.0:** обновлены иконка, экраны «Ресурсы», «VPN», «Обзор», note в
  «Обходе»; версия `1.1.0` (versionCode 2), package `com.openwrt.dashboard`.
  Файл: `artifacts/openwrt-dashboard-1.1.0-arm64.apk` — 34.45 МБ,
  SHA-256 `515523516032DE2677592B0DB8B5A8862A0280EFC44FB095C6B60493B8BCC04D`,
  подпись тем же debug-сертификатом (`fac61745…`), что и 1.0.0. Старый
  `1.0.0` можно удалить.

## Роутер и сеть (факты)

- Cudy WR3000S v1, MediaTek Filogic 820, aarch64;
- OpenWrt 25.12.7, kernel 6.12.122, revision `r33553-be3d18fc70`;
- LAN: `192.168.1.1/24`;
- AmneziaWG: `awg0`, `10.10.10.1/24`, listen port `51820`; peer телефона
  `amw-phone` (`10.10.10.2/32`); `awg0` в firewall-зоне `lan` (input ACCEPT);
- WAN: DHCP, адрес динамический;
- Wi-Fi: `phy0-ap0` (2.4 ГГц) и `phy1-ap0` (5 ГГц);
- SSH: Dropbear, только пароль; SFTP-server отсутствует — файлы копировать
  `scp -O` (старый протокол) либо через временный ключ/`tar`.

## Что уже установлено на роутере

- `uhttpd`, `uhttpd-mod-ubus`, `uhttpd-mod-ucode` (последний установлен в
  рамках этой задачи);
- `ucode` с модулями `fs`, `ubus`, `uci`, `uloop`, `uclient`, `nl80211`,
  `rtnl`, `digest`, `math`, `html`, `log`;
- `iwinfo`, `iw`, `jq`, `curl`;
- `qrencode` (без PNG) и `awg-qr-png` (Rust, 469 144 байт) — из проекта
  Telegram-уведомлений, к дашборду не относятся напрямую;
- свободно на overlay ~14,8 МБ (до установки API), RAM ~90 МБ.

## Telegram-проект (соседний)

В `openwrt-awg-telegram/` живёт отдельный проект: cron-скрипт отправляет
актуальный конфиг AmneziaWG + QR в Telegram при смене WAN IP и раз в 24 часа
(`RESEND_EVERY_MINUTES=1440`), с удалением предыдущего сообщения. Его не
трогаем при работе над дашбордом. Секретный клиентский конфиг —
`openwrt-awg-telegram/client.conf` (не коммитить, в `.gitignore`).

## Бэкенд дашборда: что сделано

Файлы:

- `/etc/ucode-dashboard/api.uc` (копия `backend/api.uc`, 644);
- `/etc/ucode-dashboard/token` (600, сгенерирован при установке, **не в
  репозитории**);
- `/etc/ucode-dashboard/write_token` (600, отдельный write-passkey для
  действий; в репозитории отсутствует);
- `/usr/bin/dashboard-telegram.sh` (755) — отправка кода подтверждения через
  Telegram-бота; конфиг `/etc/awg-telegram.conf` (или
  `/etc/ucode-dashboard/telegram.conf` с `TG_TOKEN`/`TG_CHAT_ID`);
- `/etc/ucode-dashboard/uhttpd.config.bak` — исходный `/etc/config/uhttpd`
  для отката;
- `/www/dashboard-api/` — пустой docroot отдельного instance;
- UCI: `uhttpd.dashboard` (enabled, home, listen_http
  `192.168.1.1:51900` и `10.10.10.1:51900`, ucode_prefix
  `/api=/etc/ucode-dashboard/api.uc`, script_timeout 20, no_dirlists,
  no_symlinks, rfc1918_filter).

Порт: **51900** (выбран пользователем; 8080 не использовать).

Запуск/проверка:

```sh
# перезапуск uhttpd (оба instance)
/etc/init.d/uhttpd restart
netstat -ltn | grep 51900
# health/overview
TOKEN=$(cat /etc/ucode-dashboard/token)
curl -sS -H "Authorization: Bearer $TOKEN" http://192.168.1.1:51900/api/health
curl -sS -H "Authorization: Bearer $TOKEN" http://192.168.1.1:51900/api/overview | jq
curl -sS -H "Authorization: Bearer $TOKEN" http://10.10.10.1:51900/api/health
```

Токены намеренно не выводятся в чат/логи; при необходимости посмотреть:
`cat /etc/ucode-dashboard/token`. В мобильном приложении он вводится в
разделе «Настройки» и хранится в SecureStore. Write-passkey
(`cat /etc/ucode-dashboard/write_token`) вводится в «Настройки → Управление
роутером» и хранится отдельно в SecureStore.

### Проверено

- `/api/health`: HTTP 200, ~4,8 мс, LAN и AWG-адрес;
- `/api/overview` (0.2.0): HTTP 200, ~95–100 мс, ~6,1 КБ JSON; поля
  `resources.memory` (14 ключей), `resources.flash` (UBI) и `processes`
  (12 процессов) проверены; `top_processes` переписан с разбора
  `/proc/*/status` (~440 мс) на `/proc/<pid>/statm` + `comm` (~99 мс);
- без токена/неверный токен → 401; несуществующий путь → 404; POST → 405;
- `netstat -ltn` показывает только `192.168.1.1:51900` и `10.10.10.1:51900`;
- в `/api/overview` приходят: система, ресурсы, WAN, два Wi-Fi радио,
  клиенты с RSSI/битрейтом/трафиком + DHCP-имена, AWG peer `amw-phone`
  (handshake, allowed IPs, трафик), счётчики интерфейсов;
- ucode-компиляция обработчика (`ucode -T -c`) проходит.
- **write-API проверен на роутере:** без `X-Write-Key`/с read-токеном → 401;
  неизвестное действие/неверный MAC → 400; тяжёлый запрос `service_restart
  dnsmasq` → код ушёл в Telegram; неверный код → 422; верный код → 200,
  dnsmasq перезапущен (PID сменился); повторный confirm → 410; rate limit
  запроса кода → 429. Для `reboot` проверен только запрос кода (в тесте код
  не вводился, перезагрузка не выполнялась). Тестовые Telegram-сообщения
  приходили в чат бота.

### Не проверено / ограничения

- доступ с реального телефона через AmneziaWG (нужен телефон пользователя;
  на роутере `curl http://10.10.10.1:51900` отвечает 200, firewall-зона LAN
  разрешает input);
- мобильное приложение написано и собирается в бандл, но ещё не запускалось
  на реальном телефоне/эмуляторе (в рабочей среде нет подключённого устройства);
- кэш `/api/overview` не реализован (сейчас сборка ~95–100 мс; при желании
  добавить file-cache в `/tmp` с TTL 2–5 с);
- действия `wan_reconnect`, `wifi_radio_restart`, `client_kick`, `reboot`
  не выполнялись на реальном устройстве (кроме `service_restart dnsmasq`),
  чтобы не прерывать связь; подтверждение и API для них проверены только
  частично;
- экран «Управление» и скрытый маршрут `/manage` не запускались на телефоне;
- `connected_time` и `inactive` в clients — единицы iwinfo (секунды и мс
  соответственно); проверить при отображении в UI;
- `awg show` в этой сборке ucode запускается только строкой, не argv-массивом;
- API не отдаёт приватные/preshared-ключи, Wi-Fi PSK, пароли, сырой UCI.

## Установка/обновление бэкенда

`backend/install.sh` идемпотентен: копирует `api.uc` и
`dashboard-telegram.sh` в `/usr/bin/`, один раз создаёт read-токен и
write-passkey (оба 600), один раз сохраняет исходный `uhttpd`-конфиг,
пересоздаёт UCI-секцию `uhttpd.dashboard`, перезапускает uhttpd. Токены,
write-passkey и backup не перезаписываются.

С компьютера (Windows, OpenSSH):

```powershell
scp -O -r .\openwrt-dashboard\backend root@192.168.1.1:/tmp/
```

На роутере:

```sh
apk add uhttpd-mod-ucode   # если ещё нет
sh /tmp/backend/install.sh
```

Если SSH-сессия закрыта, пароль вводит пользователь в терминале; в чат пароль
не писать. При необходимости быстрого деплоя использовался временный
authorized_keys-ключ, который удаляется после операций.

## Следующие шаги

1. **Проверить мобильный клиент на реальном телефоне** через Expo Go:
   ввод read-токена и write-passkey, оба маршрута (LAN дома, AmneziaWG вне
   дома), экран «Ресурсы» и тренды, миграцию БД `0001_clear_ser_duncan`,
   удаление старых сырых строк, реальные действия (перезапуск dnsmasq по коду
   из Telegram, отключение Wi-Fi-клиента), состояния offline/unauthorized.
2. **Standalone-сборка** (по желанию): задать `android.package` и
   `ios.bundleIdentifier` в `app.json`, затем EAS Build. Разрешение cleartext
   HTTP уже настроено (`expo-build-properties` для Android, ATS для iOS).
3. При необходимости добавить конфигурационные действия (Wi-Fi/VPN/firewall)
   с `uci apply rollback` и авто-откатом; сейчас есть только whitelisted
   действия этапа 1.
4. Если появятся несколько клиентов/частый polling — оценить кэш или
   переезд на Rust-демон с тем же контрактом (см. DECISIONS.md).
5. Добавить автотесты API (curl-сценарии на роутере или mock ubus) и
   зафиксировать их в docs.

## Дизайн-концепт (утверждён)

Пользователь попросил сначала спроектировать дизайн и обязательно показать
**две темы — светлую и тёмную**. Подготовлено:

- `design/prototype.html` — интерактивный HTML-прототип: 5 экранов
  (Обзор, Wi-Fi, Клиенты, VPN, Настройки), переключатель «Обе темы / Тёмная /
  Светлая», нижние вкладки, копирование IP, обновление, настройка интервала
  и темы. Демо-данные, без реальных устройств и токенов;
- `design/concept-overview-both.png`, `concept-wifi-both.png`,
  `concept-clients-both.png`, `concept-vpn-both.png`,
  `concept-settings-both.png` — превью обеих тем рядом (1320×1240);
- `design/README.md` — описание визуального направления, экранов, компонентов
  и что доработать;
- `design/tokens.json` — цвета, радиусы, типографика, отступы.

Направление: тёмный «NOC» с мятным акцентом + светлый аналог; системные
шрифты, табличные цифры, моноширинные IP/URL; read-only мониторинг и
отдельный экран подтверждаемого управления, нижняя навигация из 6 вкладок.

**Статус:** пользователь одобрил концепт («шикарно теперь давай писать клиент
с бд»); приложение реализовано по этому направлению. SVG-экспорт для
Figma/Pixso не делался — он остаётся опцией, если понадобится редактируемый
исходник.

## Мобильное приложение (сделано, не проверено на устройстве)

Каталог `mobile/`. Стек: Expo SDK 58.1.5, React 19.3.0, React Native 0.88.2,
TypeScript ~6.0.3, Expo Router ~58.1.2 (`Tabs` из `expo-router/js-tabs`),
expo-sqlite ~58.0.20, Drizzle ORM ^0.45.4, expo-secure-store,
expo-clipboard, expo-linear-gradient, react-native-svg, @expo/vector-icons,
expo-font.

### Структура

- `src/app/_layout.tsx` — `SafeAreaProvider` → `DashboardProvider` → экран
  загрузки/ошибки БД → `Tabs` с кастомным `TabBar`; маршруты `index`, `wifi`,
  `clients`, `vpn`, `resources`, `settings` в `src/app/*.tsx` реэкспортируют
  экраны; `manage` — скрытый маршрут (`href: null`, открывается из
  «Настроек», таббар на нём скрыт);
- `src/screens/` — `OverviewScreen`, `WifiScreen`, `ClientsScreen`,
  `VpnScreen`, `ResourcesScreen` (память/flash/процессы + тренды),
  `SettingsScreen`, `ManagementScreen` (действия с Telegram-кодом);
- `src/state/DashboardProvider.tsx` — миграции (`useMigrations`), загрузка
  настроек из SQLite, read-токена и write-passkey из SecureStore, polling, fallback LAN → VPN,
  статусы `loading/online/offline/unauthorized/unconfigured`, сохранение
  истории и последнего снимка, реакция на возврат из фона;
- `src/db/schema.ts` — таблицы `settings` (одна строка id=1), `latest_snapshot`
  (полный JSON последнего ответа, id=1), `history` (компактная точка на каждый
  успешный опрос), `history_minute`, `history_hour`, `history_day` (агрегаты
  для трендов);
- `src/db/repository.ts` — CRUD настроек, снимок, запись точки истории;
  одна транзакция на опрос, snapshot раз в 60 с, очистка раз в 10 мин +
  жёсткие лимиты (raw 20 000 / minute 45 000 / hour 10 000 / day 2 000);
  raw 24 ч, minute 30 д, hour 1 год, day 5 лет; `getTrend` для 1 ч/24 ч/7 д/
  30 д/1 год/5 лет;
- `src/api/client.ts` — `fetchHealth`, `fetchOverview`, `probeEndpoints`,
  Bearer-токен, таймауты (health 1.8–3 с, overview 5 с), `401` не маскируется;
  `requestAction`/`confirmAction` (POST с `X-Write-Key`, `X-Action`,
  `X-Request-Id`, `X-Confirm-Code`);
- `src/lib/metrics.ts` — скорости WAN по дельте счётчиков, downsample,
  данные для спарклайна; `src/lib/format.ts` — форматирование;
- `src/theme/tokens.ts` — обе темы из `design/tokens.json`;
- `drizzle/` — миграции `0000_overjoyed_sauron.sql` и
  `0001_clear_ser_duncan.sql`, `meta/*`,
  `migrations.js`; `drizzle.config.ts`, `babel.config.js`
  (`babel-plugin-inline-import` для `.sql`), `metro.config.js` (`sql` в
  `sourceExts`).

### Поведение

- при старте: миграции → чтение настроек (дефолты: LAN
  `http://192.168.1.1:51900`, VPN `http://10.10.10.1:51900`, интервал 5 с,
  тема dark) → токен из SecureStore → показ последнего снимка → опрос;
- опрос: активный маршрут кэшируется; при ошибке (кроме 401) кэш сбрасывается
  и проверяются LAN (health 1.8 с), затем VPN (health 3 с), затем overview;
- `401` останавливает автоопрос до ручного refresh/сохранения настроек;
- интервал 5/10/30 с; тема переключается сразу и сохраняется в SQLite;
- настройки URL/токена сохраняются кнопкой «Сохранить и проверить»;
- история: сырая точка на каждый успешный опрос хранится 24 ч; минутные
  агрегаты — 30 дней, часовые — год, суточные — 5 лет; на экране «Ресурсы» —
  периоды 1 ч / 24 ч / 7 д / 30 д / 1 год / 5 лет; при потере сети показывается
  последний снимок с предупреждающим баннером;
- read-токен и write-passkey — только в `expo-secure-store`; в SQLite их нет;
- управление: «Настройки → Управление роутером»; тяжёлые действия (WAN,
  службы, Wi-Fi, reboot) запрашивают 6-значный код в Telegram и выполняются
  только после confirm; лёгкое `client_kick` — сразу после подтверждения.

### Проверки

- `npx @expo/agent-cli typecheck` — без ошибок;
- `npx @expo/agent-cli lint` — без ошибок и предупреждений (eslint-config-expo);
- `npx @expo/agent-cli status` — «expo go compatible», SDK 58.1.5;
- `npx expo-doctor` — 20/20 проверок пройдено;
- `npx expo export --platform android --no-bytecode --output-dir dist` —
  успешно: JS-бандл ~2,6 МБ; в бандле присутствуют SQL миграций (включая
  `CREATE TABLE history_minute/hour/day`), новые экраны и `X-Write-Key`;
- **не проверялось:** запуск на реальном телефоне или эмуляторе (устройство
  не подключено), скриншоты, поведение HTTP к LAN/VPN с телефона,
  экран «Управление»/скрытый `/manage` и запись через write-API с телефона.
  На роутере через curl проверены запрос кода, неверный код, подтверждение
  `service_restart dnsmasq` и rate limit.

### Ограничения и заметки

- экспорт с Hermes-байткодом (`expo export` без `--no-bytecode`) на этой
  Windows-машине падает на записи `.hbc` во временную папку (`permission
  denied`); JS-бандл при этом собирается. Для проверки использован
  `--no-bytecode`; на реальной сборке EAS это не проявляется;
- web-версия не настраивалась (`react-native-web` не установлен);
- в `app.json` пока нет `android.package` и `ios.bundleIdentifier` — нужны
  для standalone/EAS сборки;
- `expo-build-properties` с `android.usesCleartextTraffic: true` добавлен для
  будущих Android-сборок; в Expo Go HTTP работает без него;
- NativeWind не подключался: официальный `expo-tailwind-setup` удалён из
  `expo/skills` 31.08.2026; стили — `StyleSheet` с токенами концепта;
- в `.agents/skills` установлены официальные `expo-design-system`,
  `expo-data-fetching`, `expo-router` и `architecture` (NativeWind v5).
- Telegram-тесты отправили в чат бота код перезапуска dnsmasq (использован)
  и код reboot (не использован, pending удалён; перезагрузка не выполнялась).

### Запуск

```powershell
cd openwrt-dashboard\mobile
npm install
npx expo start
```

Открыть QR в Expo Go; в «Настройках» вставить токен из
`/etc/ucode-dashboard/token`, для управления — write-passkey из
`/etc/ucode-dashboard/write_token` в «Настройки → Управление роутером».
Telegram-код приходит в чат бота из `/etc/awg-telegram.conf`. Если телефон и
компьютер в разных сетях —
`npx expo start --tunnel`. Для проверки состояния роутера без телефона
используйте curl из раздела выше.

## HTTPS DNS Proxy и Podkop (диагностика 2026-12-30)

- `https-dns-proxy-2026.05.06-r1` и `luci-app-https-dns-proxy` установлены;
  в UCI два экземпляра: Cloudflare (`127.0.0.1:5053`) и Google
  (`127.0.0.1:5054`). Сервис был **inactive** и не включён в автозагрузку
  (`/etc/rc.d` без него), поэтому в LuCI таблица выглядела пустой/«не работала».
- После ручного `/etc/init.d/https-dns-proxy start` оба экземпляра поднялись
  и отвечали на DNS-запросы (проверено `nslookup -port=5053/5054`). Но пакет
  с `dnsmasq_config_update='*'` переписал `dhcp.@dnsmasq[0].server`:
  `127.0.0.42` (DNS Podkop) был убран в `doh_backup_server`, вместо него
  добавлены `127.0.0.1#5053` и `127.0.0.1#5054`. После этого Podkop:
  `get_sing_box_status` → `dns_configured=0`, `check_dns_available` →
  `dhcp_config_status=0` — его DNS-маршрутизация ломается.
- **Не запускать HTTPS DNS Proxy одновременно с Podkop.** Для DoH у Podkop
  есть собственный `dns_type=doh` (сейчас выбран `udp`, `dns_server=77.88.8.8`).
  Если нужен отдельный HTTPS DNS Proxy — Podkop DNS использовать нельзя.
- После диагностики прокси остановлен (в автозагрузку не добавлялся), dnsmasq
  возвращён на `127.0.0.42`, `doh_backup_server` пуст, слушателей/правил
  5053/5054 нет; Podkop снова показывает `dhcp_config_status=1` и
  `dns_configured=1`. Постоянные изменения конфигурации не вносились.

## AdBlock-Fast (диагностика и исправление 2026-12-30)

- `adblock-fast-1.2.4-r4` установлен и включён в автозагрузку
  (`/etc/rc.d/S20adblock-fast`). Падал с `Failed to download 1Hosts - Lite`
  и `Failed to create /var/run/adblock-fast/dnsmasq.servers file`.
- Причины: включённый список `1Hosts - Lite` (`@file_url[4]`) ссылался на
  `https://o0.pages.dev/Lite/domains.txt`, который с этого провайдера
  обрывается на TLS (`Connection reset by peer`, проверено и с роутера, и с
  ПК); также не были установлены рекомендованные пакеты `grep` и `sed`.
- Исправлено: URL списка заменён на официальное зеркало jsDelivr
  `https://cdn.jsdelivr.net/gh/badmojr/1Hosts@master/Lite/domains.txt`
  (размер в UCI — `4933386`), установлены `grep`/`sed` через `apk add`;
  AdBlock-Fast перезапущен. Теперь: **103 337 доменов** в `dnsmasq.servers`,
  файл `/var/run/adblock-fast/dnsmasq.servers` создаётся, заблокированный
  `0-1.ir` получает NXDOMAIN, `openwrt.org` резолвится.
- Совместимость: Podkop после запуска AdBlock-Fast остаётся с
  `dns_configured=1` и `dhcp_config_status=1`; `https-dns-proxy` остаётся
  inactive и не добавлен в автозагрузку. `force_dns` AdBlock-Fast использует
  порты 53/853, но dnsmasq продолжает пересылать запросы в Podkop.

## Аналитика ресурсов (2026-12-30)

Проверено на роутере (SSH + локальный `curl`), подробный отчёт —
`docs/ANALYTICS.md`.

- RAM: 239 504 КиБ (233,9 МиБ) доступно ядру; `free` 71,6 МиБ,
  `available` 78,4 МиБ. Приложение показывает ~66% как `total − available` —
  это не утечка, а другое определение, чем `used` у `free` (42,5%).
- overlay: 27 364 / 45 184 КиБ (26,7 / 44,1 МиБ); UBI — 512 PEB,
  `bad_peb_count=0`, `max_ec=3`; `/tmp` (RAM) — 2,0 / 116,9 МиБ.
- 200 запросов `/api/overview` за 14 с: все 200 OK, overlay used не изменился,
  `max_ec` 3→3, доступная память не просела (87 992 → 88 524 КиБ);
  RSS `uhttpd.dashboard` ~1 476 КиБ. Read-обработчики API не пишут на flash:
  только чтение; логи — `logd -S 128` в RAM, `/var -> /tmp`. (Write-действия
  меняют состояние роутера по явному запросу и к этому замеру не относятся.)
- Свежая запись на flash за период наблюдения была только у banIP:
  `/etc/banip/banip.blocklist` (авто-блок-лист по неудачному SSH-входу).
  Наш тестовый SSH-вход добавил IP ПК 192.168.1.228; при попытке очистки
  запись удалили и перезагрузили banIP, но он снова подхватил IP из строки
  `Exit before auth` в `logd`; в итоге IP ПК опять в `blocklist.v4` и
  `firehol1.v4`, при этом API и SSH с ПК работают. Для страховки можно
  добавить IP ПК в `/etc/banip/banip.allowlist` (решение пользователя).
  `awg-telegram` пишет `/etc/awg-telegram/last_endpoint` только при смене WAN
  endpoint; `podkop list_update` использует `mktemp` и nftables.
- Пробел для UI: `resources.storage` API отдаёт, но в мобильном приложении не
  отображается; в API нет UBI wear (`max_ec`, bad PEB), процессов и
  детализации памяти (Slab, SReclaimable и т.п.). Возможное развитие — экран
  «Ресурсы» и поля `resources.flash`/`processes`.

## Полезные факты для продолжения

- `uhttpd` init поддерживает несколько UCI-секций `config uhttpd`: для
  отдельного instance достаточно `uhttpd.dashboard`; перезапуск —
  `/etc/init.d/uhttpd restart` (LuCI кратковременно недоступен).
- ucode-обработчик: template-файл `{% ... %}`, `global.handle_request(env)`,
  ответ — `uhttpd.send("Status: ...\r\n...")`; заголовки запроса в
  `env.headers`, путь после `/api` — `env.PATH_INFO`.
- `uci.cursor().foreach('network', 'amneziawg_awg0', cb)` даёт описания peer’ов
  (проверено); `ubus.connect()` + `bus.call(...)` — данные системы/Wi-Fi/WAN.
- Токен читается на каждый запрос, перезапуск uhttpd после ротации не нужен.
- После правок `backend/api.uc` обязательно скопировать файл в
  `/etc/ucode-dashboard/api.uc` и перезапустить uhttpd.
