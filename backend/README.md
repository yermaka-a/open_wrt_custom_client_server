# Серверная часть OpenWrt Dashboard

Лёгкий JSON API для роутера OpenWrt на `uhttpd` + `ucode` (API **0.3.0**) плюс
shell-helper'ы для Telegram-подтверждений, обновления подписки Podkop и
применения пресетов Zapret. Приложение и полное описание — в корневом
[README](../README.md); контракт API — в [docs/API.md](../docs/API.md).

## Состав

| Файл | Куда ставится | Назначение |
|---|---|---|
| `api.uc` | `/etc/ucode-dashboard/api.uc` | обработчик `/api/*` (uhttpd `ucode_prefix`) |
| `dashboard-telegram.sh` | `/usr/bin/dashboard-telegram.sh` | отправка текста в Telegram (OTP) |
| `dashboard-podkop.sh` | `/usr/bin/dashboard-podkop.sh` | обновление подписки Podkop (`update`/`validate`) |
| `podkop-convert.jq` | `/usr/share/ucode-dashboard/podkop-convert.jq` | Xray JSON → VLESS-ссылки + dry-run outbound'ы |
| `dashboard-zapret.sh` | `/usr/bin/dashboard-zapret.sh` | применение/возврат пресетов Zapret |
| `install.sh` | запускается с роутера | установка/обновление |

## Установка

На роутере от `root`:

```sh
apk update
apk add uhttpd-mod-ucode ucode curl jq grep sed ca-bundle
scp -O -r backend root@192.168.1.1:/tmp/
ssh root@192.168.1.1
sh /tmp/backend/install.sh
```

`install.sh`:

1. создаёт `/etc/ucode-dashboard` (700) и `/www/dashboard-api`;
2. один раз сохраняет `/etc/config/uhttpd` в
   `/etc/ucode-dashboard/uhttpd.config.bak`;
3. копирует `api.uc` и helpers, выставляет права;
4. создаёт маркеры безопасности `podkop-update-safe` и `zapret-apply-safe`
   (без них соответствующие действия возвращают `action_disabled`);
5. генерирует read-токен и write-passkey, если файлов ещё нет
   (`/etc/ucode-dashboard/token`, `/etc/ucode-dashboard/write_token`, 600);
6. создаёт отдельный UCI-экземпляр `uhttpd.dashboard`:
   - `listen_http`: `LAN_IP:PORT` и `AWG_IP:PORT`;
   - `ucode_prefix=/api=/etc/ucode-dashboard/api.uc`;
   - `script_timeout=60`, `network_timeout=20`, `no_dirlists=1`,
     `no_symlinks=1`, `rfc1918_filter=1`;
7. перезапускает `uhttpd` (LuCI при этом кратковременно недоступен).

Переменные установщика: `DASHBOARD_PORT` (51900), `LAN_IP` (192.168.1.1),
`AWG_IP` (10.10.10.1). Скрипт идемпотентен: токены не перегенерируются, файлы
обновляются.

API слушает только указанные адреса и не должен пробрасываться в WAN.

## Токены и Telegram

- Read-токен: `/etc/ucode-dashboard/token` → `Authorization: Bearer <token>`
  или `X-API-Key`. Нужен приложению в «Настройках».
- Write-passkey: `/etc/ucode-dashboard/write_token` → `X-Write-Key`. Нужен в
  «Управлении роутером»; read-токен для действий не принимается.
- Telegram: `/etc/ucode-dashboard/telegram.conf` (если есть) или
  `/etc/awg-telegram.conf`; нужны `TG_TOKEN` и `TG_CHAT_ID`. Формат:

  ```ini
  TG_TOKEN=123456789:AA...
  TG_CHAT_ID=123456789
  ```

  Файл — `600`, в репозиторий не коммитится.

Ротация токена: заменить содержимое файла на роутере (перезапуск `uhttpd` не
требуется — токен читается на каждый запрос) и обновить его в приложении.

## API

| Метод | Путь | Доступ |
|---|---|---|
| GET | `/api/health` | read |
| GET | `/api/overview` | read |
| GET | `/api/podkop` | read |
| GET | `/api/podkop/ping` | read (URL-test, может занять несколько секунд) |
| GET | `/api/zapret` | read |
| POST | `/api/actions/request` | write-passkey |
| POST | `/api/actions/confirm` | write-passkey + request_id + OTP |

Действия (`X-Action`):

| Действие | Тяжесть | Target / Arg | Что делает |
|---|---|---|---|
| `client_kick` | лёгкое | target = Wi-Fi iface, arg = MAC | отключение клиента через `hostapd` |
| `podkop_select` | лёгкое | `main-N-out` или `auto` | закрепление узла / возврат автовыбора URL-test |
| `wan_reconnect` | тяжёлое | — | `network.interface.wan` down → up |
| `service_restart` | тяжёлое | `dnsmasq` / `firewall` / `odhcpd` | перезапуск службы |
| `wifi_radio_restart` | тяжёлое | `radio0` / `radio1` | down → up Wi-Fi-радио |
| `reboot` | тяжёлое | — | перезагрузка роутера |
| `podkop_update` | тяжёлое | URL подписки (или пусто — сохранённый) | обновление списка узлов Podkop |
| `zapret_apply` | тяжёлое | id одного из 11 пресетов | сброс настроек Zapret к пресету + перезапуск |
| `zapret_restore` | тяжёлое | — | возврат исходной конфигурации Zapret |

Тяжёлые действия: `request` отправляет 6-значный код в Telegram и возвращает
`request_id`; `confirm` проверяет код (TTL 120 с, 5 попыток, rate limit 10 с).
OTP и pending-запросы хранятся в `/tmp/ucode-dashboard` (RAM). Для `reboot` и
`wifi_radio_restart` ответ `accepted: true` отправляется до выполнения.

Асинхронные helpers (`podkop_update`, `zapret_apply`, `zapret_restore`)
запускаются отдельной сессией `setsid`; `confirm` сразу возвращает
`executed: true`, а прогресс пишется в `/tmp/ucode-dashboard/*.json` и виден в
`GET /api/podkop` / `GET /api/zapret` (`updating`/`updating_error`,
`applying`/`apply_phase`/`apply_error`).

## Podkop: обновление подписки

Требуется Podkop с `sing-box` (`/usr/bin/sing-box`) и режим
`proxy_config_type=urltest`. Helper работает так:

1. скачивает подписку (https, таймаут 20 с, лимит 512 КБ);
2. конвертирует Xray JSON → обычные `vless://` (`podkop-convert.jq`):
   - пропускает outbound'ы с `finalmask` (не поддерживается sing-box);
   - нормализует `fp` (например, `hellofirefox_120` → `firefox`), потому что
     sing-box не знает Xray-отпечатки;
   - дедуплицирует серверы (предпочитая профиль страны, а не «Автовыбор»);
3. **до любых изменений** собирает `{outbounds: .singbox}` и запускает
   `sing-box check`; при ошибке Podkop не трогается;
4. сохраняет `/etc/config/podkop` и `/etc/sing-box/config.json`, заменяет
   `podkop.main.urltest_proxy_links`, перезапускает Podkop, ждёт
   `main-N-out` в Clash API;
5. при любой ошибке после начала применения (включая аварийный выход)
   выполняет откат: возвращает конфиги, перезапускает Podkop и ждёт прежний
   набор outbound'ов;
6. при успехе пишет `/etc/ucode-dashboard/podkop-state.json` (метки, время,
   счётчики) и статус `ok`.

URL подписки хранится в `/etc/ucode-dashboard/podkop-subscription` (600),
никогда не возвращается в API и не пишется в аудит. Приложение получает только
метки, задержки и статусы. `podkop_select` вызывает
`PUT /proxies/main-out` в Clash API (`main-urltest-out` для `auto`).

Список узлов в `GET /api/podkop` всегда строится из текущих
`podkop.main.urltest_proxy_links`; `podkop-state.json` используется только для
меток и статистики подписки, если состав ссылок совпадает
(`subscription.state_matches=true`). Если ссылки удаляли или добавляли вручную,
удалённые узлы исчезают из ответа сразу, а метки берутся из фрагмента ссылки
`#...` (или «Узел N»).

Режим только проверки (ничего не меняет):

```sh
/usr/bin/dashboard-podkop.sh validate
```

## Zapret: пресеты

Требуется установленный zapret, `/opt/zapret/restore-def-cfg.sh`,
`/opt/zapret/sync_config.sh`, `/etc/config/zapret` и `/opt/zapret/config`.

- `zapret_apply <preset>`: сохраняет `original.{conf,opt,comment}` (первая
  пользовательская конфигурация, не перезаписывается) и
  `previous.{conf,opt}` в `/etc/ucode-dashboard/zapret-backup/`, вызывает
  `restore-def-cfg.sh sync <preset>`, перезапускает `/etc/init.d/zapret`,
  ждёт `running` и процесс `nfqws`, проверяет
  `--comment=Strategy__<preset>` в `/opt/zapret/config`. При ошибке
  возвращает `previous.*` и перезапускает сервис.
- `zapret_restore`: возвращает `original.*` и перезапускает zapret.
- Штатный `restore-def-cfg.sh` сбрасывает остальные параметры Zapret к
  дефолтам — это поведение пресетов; приложение предупреждает и даёт вернуть
  исходную конфигурацию.

Белый список пресетов: `empty`, `v1_by_StressOzz`…`v7_by_StressOzz`,
`v9_by_StressOzz`, `ALT7_by_Flowseal`, `TLS_AUTO_ALT3_by_Flowseal`.

## Файлы и запись во флэш

Постоянные (флэш, `/etc/ucode-dashboard`):

- `token`, `write_token` — создаются установщиком;
- `podkop-subscription` (53 Б) — при сохранении/смене URL;
- `podkop-state.json` (~1,1 КБ) — после успешного обновления подписки;
- `podkop-update-safe`, `zapret-apply-safe` — маркеры;
- `zapret-backup/*` (~28 КБ) — при применении/возврате пресета Zapret;
- `api.uc.bak-*` — резервные копии API при обновлениях (можно удалять).

Временные (RAM, `/tmp/ucode-dashboard`): `pending/`, `audit.log`, `last-otp`,
`otp-message.txt`, `podkop-update.json`, `zapret-apply.json`. Периодических
записей во флэш у сервера нет; логи идут в `logd` (RAM). На Cudy WR3000S
каталог `/etc/ucode-dashboard` занимает ~144 КБ (с бэкапом API).

## Обновление и откат

- Обновление: скопировать новый `backend/` на роутер и снова запустить
  `sh /tmp/backend/install.sh` (токены сохраняются, helper'ы обновляются,
  маркеры перезаписываются).
- Перед обновлением можно сохранить текущий `api.uc` в
  `/etc/ucode-dashboard/api.uc.bak-YYYYMMDD` и вернуть его при проблемах,
  после чего перезапустить `/etc/init.d/uhttpd`.
- Удаление сервера (осторожно, не удаляйте чужие файлы):

  ```sh
  uci -q delete uhttpd.dashboard
  uci commit uhttpd
  /etc/init.d/uhttpd restart
  rm -rf /etc/ucode-dashboard /www/dashboard-api
  rm -f /usr/bin/dashboard-telegram.sh /usr/bin/dashboard-podkop.sh /usr/bin/dashboard-zapret.sh
  rm -rf /usr/share/ucode-dashboard
  ```

  Перед удалением убедитесь, что `dashboard-telegram.sh` не используется
  другими вашими скриптами.

## Проверка после изменений

```sh
ucode -T -c -o /tmp/api.chk.bin /etc/ucode-dashboard/api.uc && echo API_OK
for f in install.sh dashboard-podkop.sh dashboard-zapret.sh dashboard-telegram.sh; do
  sh -n "/tmp/backend/$f" && echo "$f OK"
done
T=$(cat /etc/ucode-dashboard/token)
for ep in health overview podkop zapret; do
  curl -sS -H "Authorization: Bearer $T" "http://192.168.1.1:51900/api/$ep" | jq -c '{ok,api_version}'
done
```

## Частые проблемы

- **`https-dns-proxy` и Podkop.** `https-dns-proxy` переписывает
  `dhcp.@dnsmasq[0].server` на `127.0.0.1#5053/5054` и ломает DNS-маршрутизацию
  Podkop (`dns_configured=0`, `dhcp_config_status=0`). Не запускайте их
  одновременно; для DoH используйте встроенный
  `podkop.settings.dns_type=doh`.
- **AdBlock-Fast не скачивает список.** Если `o0.pages.dev` недоступен,
  замените URL списка на зеркало jsDelivr (например,
  `https://cdn.jsdelivr.net/gh/badmojr/1Hosts@master/Lite/domains.txt`) и
  установите `grep`/`sed`.
- **Podkop не поднимается после обновления подписки.** Helper v2 проверяет
  кандидата `sing-box check` до изменений и откатывается при ошибке; если
  раньше использовалась небезопасная версия — обновите helper через
  `install.sh`.
- **Действие отвечает `action_disabled`.** Нет маркера
  `/etc/ucode-dashboard/podkop-update-safe` или `zapret-apply-safe` — запустите
  `install.sh`.
- **API отвечает 401.** Проверьте read-токен (`cat /etc/ucode-dashboard/token`);
  для действий нужен именно write-passkey (`X-Write-Key`), а не read-токен.
- **Telegram не приходит.** Проверьте `TG_TOKEN`/`TG_CHAT_ID` и тест из раздела
  «Токены и Telegram»; OTP-файлы и аудит лежат в `/tmp/ucode-dashboard`.
