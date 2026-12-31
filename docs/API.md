# API дашборда — контракт v0.3.0

JSON API на роутере. Текущая реализация — `uhttpd` + `ucode`
(`backend/api.uc`), отдельный listener на порту `51900`. Чтение состояния —
`GET /api/health`, `GET /api/overview`, `GET /api/podkop`, `GET /api/podkop/ping`,
`GET /api/zapret`; управляющие действия — `POST
/api/actions/*` с отдельным write-passkey и подтверждением тяжёлых действий
кодом из Telegram.

## Базовые адреса

| Сеть | Базовый URL |
|---|---|
| Домашняя LAN | `http://192.168.1.1:51900` |
| Через AmneziaWG | `http://10.10.10.1:51900` |

WAN-адрес не слушается. Read-запросы — `GET`; действия — `POST`. Ответы —
`application/json; charset=utf-8`, с `Cache-Control: no-store`.

## Аутентификация

**Чтение** требует read-токен:

```http
Authorization: Bearer <token>
```

или

```http
X-API-Key: <token>
```

Токен хранится в `/etc/ucode-dashboard/token` (права `600`). В репозиторий и
чат не попадает. Для проверки:

```sh
TOKEN=$(cat /etc/ucode-dashboard/token)
curl -H "Authorization: Bearer $TOKEN" http://192.168.1.1:51900/api/health
```

Без токена или с неверным токеном API отвечает `401`, не обращаясь к `ubus`
и не собирая данные. Ротация: заменить содержимое файла токена; перезапуск
`uhttpd` не нужен.

**Действия** (`/api/actions/*`) требуют отдельный write-passkey:

```http
X-Write-Key: <write_passkey>
```

Read-токен для действий не принимается. Write-passkey хранится в
`/etc/ucode-dashboard/write_token` (права `600`), генерируется
`backend/install.sh` один раз и в ответах/логах не выводится. В приложении
хранится отдельно в SecureStore. Запрос действия без passkey → `401`.

## `GET /api/health`

Лёгкая проверка доступности. Один вызов `ubus system info` и один вызов
статуса WAN.

```json
{
  "ok": true,
  "api_version": "0.3.0",
  "ts": 1798571510,
  "uptime": 9230,
  "wan_up": true
}
```

| Поле | Тип | Описание |
|---|---|---|
| `ok` | bool | `true`, если обработчик отработал |
| `api_version` | string | версия контракта |
| `ts` | int | Unix time ответа, секунды |
| `uptime` | int\|null | uptime роутера, секунды |
| `wan_up` | bool\|null | статус интерфейса WAN |

## `GET /api/overview`

Полный снимок состояния для главного экрана. Выполняет `ubus`-вызовы
`system`, `network.interface.wan`, `network.interface.awg0`, `iwinfo`
(`devices`, `info`, `assoclist`, `survey`), читает `/tmp/dhcp.leases`,
`/proc/net/dev`, `/proc/loadavg`, thermal sysfs и один раз запускает
`/usr/bin/awg show`.

На тестовом роутере (0.2.0): **~95–100 мс, ~6,1 КБ** (зависит от числа
клиентов и процессов). `/api/health` — ~5 мс.

### Корневые поля

| Поле | Тип | Описание |
|---|---|---|
| `ts` | int | Unix time снимка, секунды |
| `api_version` | string | `0.3.0` |
| `system` | object | платформа, версии, uptime, load |
| `resources` | object | RAM, flash/tmpfs, температура |
| `wan` | object | параметры WAN |
| `wifi` | array | Wi-Fi радио (AP) |
| `clients` | array | подключённые Wi-Fi клиенты |
| `processes` | array | топ процессов по RSS (до 12) |
| `awg` | object | AmneziaWG и peer’ы |
| `network` | object | счётчики интерфейсов из `/proc/net/dev` |

### `system`

| Поле | Тип | Описание |
|---|---|---|
| `model` | string | модель платы, например `Cudy WR3000S v1` |
| `board` | string | board name |
| `hostname` | string | hostname |
| `kernel` | string | версия ядра |
| `release` | string | версия OpenWrt |
| `revision` | string | revision сборки |
| `uptime` | int | секунды |
| `load` | number[3] | load average 1/5/15 минут (float) |

### `resources`

| Поле | Тип | Единицы | Описание |
|---|---|---|---|
| `memory.total` | int | байты | всего RAM |
| `memory.free` | int | байты | свободно |
| `memory.available` | int | байты | доступно |
| `memory.shared` | int | байты | shared |
| `memory.buffered` | int | байты | buffered |
| `memory.cached` | int | байты | cached |
| `memory.slab` | int\|null | байты | Slab из `/proc/meminfo` |
| `memory.sreclaimable` | int\|null | байты | освобождаемый slab |
| `memory.sunreclaim` | int\|null | байты | неосвобождаемый slab |
| `memory.kernel_stack` | int\|null | байты | стеки ядра |
| `memory.page_tables` | int\|null | байты | таблицы страниц |
| `memory.committed_as` | int\|null | байты | Committed_AS |
| `memory.swap_total` | int\|null | байты | всего swap |
| `memory.swap_free` | int\|null | байты | свободно swap |
| `storage.root_total` | int | КиБ | размер корня |
| `storage.root_used` | int | КиБ | занято |
| `storage.root_free` | int | КиБ | свободно |
| `storage.tmp_total` | int | КиБ | размер tmpfs |
| `storage.tmp_used` | int | КиБ | занято в /tmp |
| `storage.tmp_free` | int | КиБ | свободно в /tmp |
| `temp_c` | number\|null | °C | температура `thermal_zone0`, если датчик есть |
| `flash` | object\|null | | UBI-статистика (см. ниже) |

`storage` — значения из `ubus system info` (`root`/`tmp`), они в КиБ.
`memory` — в байтах. Поля начиная с `slab` добавлены в 0.2.0; на старых
клиентах они игнорируются.

#### `resources.flash`

| Поле | Тип | Описание |
|---|---|---|
| `device` | string | UBI-устройство, обычно `ubi0` |
| `total_eraseblocks` | int | число PEB |
| `bad_peb_count` | int\|null | число bad PEB |
| `max_erase_count` | int\|null | максимум стираний среди PEB |
| `eraseblock_size` | int\|null | размер PEB, байты |
| `rootfs_data_bytes` | int\|null | размер тома `rootfs_data`, байты |

Если UBI/sysfs недоступны — `flash: null`. `max_erase_count` — не процент
износа, а счётчик стираний самого изношенного PEB; не использовать как
линейный индикатор ресурса без учёта типа NAND.

### `wan`

| Поле | Тип | Описание |
|---|---|---|
| `up` | bool | поднят ли WAN |
| `proto` | string | например `dhcp` |
| `uptime` | int | секунды с поднятия |
| `device` | string | L3-устройство (`wan`, `pppoe-wan` и т.п.) |
| `ipv4` | string\|null | IPv4-адрес WAN |
| `prefix` | int\|null | длина маски |
| `gateway` | string\|null | шлюз по умолчанию |
| `dns` | string[] | DNS-серверы |

`ipv4` — адрес на WAN, а не гарантированно публичный IP (при CGNAT/двойном NAT
он может быть приватным).

### `wifi[]`

Элемент массива — одно радио/AP:

| Поле | Тип | Описание |
|---|---|---|
| `device` | string | имя интерфейса, например `phy0-ap0` |
| `phy` | string | физическое радио, например `phy0` |
| `ssid` | string | SSID |
| `bssid` | string | BSSID |
| `mode` | string | обычно `Master` |
| `channel` | int | номер канала |
| `frequency` | int | МГц |
| `band` | string\|null | `2.4GHz`, `5GHz` или `6GHz` |
| `htmode` | string | ширина/режим, например `HE20`, `HE80` |
| `hwmode` | string | `ax`/`n`/`ac` и т.п. |
| `txpower` | int | dBm |
| `country` | string | код страны |
| `quality` | int | качество |
| `quality_max` | int | максимум качества |
| `signal` | int | dBm |
| `noise` | int | dBm |
| `bitrate` | int | бит/с |
| `encryption` | object | `enabled`, `wpa[]`, `authentication[]`, `ciphers[]` |
| `clients` | int | число assoclist-клиентов |
| `channel_busy_pct` | number\|null | загрузка текущего канала, %, из `iwinfo survey` (`busy_time/active_time`) |

### `clients[]`

Объединение `iwinfo assoclist` и `/tmp/dhcp.leases` по MAC (без учёта
регистра). Wi-Fi клиенты без DHCP-аренды всё равно попадают в список с
`ip: null`, `hostname: null`.

| Поле | Тип | Единицы/источник | Описание |
|---|---|---|---|
| `mac` | string | | MAC клиента |
| `iface` | string | | AP-интерфейс |
| `band` | string\|null | | диапазон |
| `ip` | string\|null | DHCP lease | IP-адрес |
| `hostname` | string\|null | DHCP lease | имя (`*` → `null`) |
| `lease_expires` | int\|null | Unix time | конец аренды |
| `signal` | int | dBm | текущий сигнал |
| `signal_avg` | int | dBm | средний сигнал |
| `noise` | int | dBm | шум |
| `connected_time` | int | секунды (iwinfo) | время подключения |
| `inactive` | int | мс (iwinfo) | время с последней активности |
| `rx_rate` | int\|null | бит/с | текущая RX-скорость |
| `tx_rate` | int\|null | бит/с | текущая TX-скорость |
| `rx_bytes` | int\|null | байты | принято |
| `tx_bytes` | int\|null | байты | передано |
| `rx_packets` | int\|null | пакеты | принято пакетов |
| `tx_packets` | int\|null | пакеты | передано пакетов |
| `tx_failed` | int\|null | пакеты | неудачных передач |
| `tx_retries` | int\|null | пакеты | повторов передач |

Счётчики клиента сбрасываются при реконнекте; приложение должно учитывать это
при построении истории.

**Единицы скоростей Wi-Fi:** `iwinfo` (`info.bitrate`, `assoclist[].rx.rate`,
`tx.rate`) отдаёт значения в **кбит/с** (например, `65000` = 65 Мбит/с).
API переводит их в бит/с (`× 1000`) в соответствии с контрактом; приложение
делит на `1 000 000` и показывает Мбит/с. Это **link rate** Wi-Fi-соединения
(текущая negotiated-скорость), а не фактическая пропускная способность
трафика. Фактическая скорость WAN считается отдельно — по дельте байтов
`network.wan.rx_bytes`/`tx_bytes` на клиенте.

### `processes[]`

Топ процессов по RSS, до 12, по убыванию. Поле добавлено в 0.2.0.

| Поле | Тип | Описание |
|---|---|---|
| `pid` | int | PID |
| `name` | string | comm процесса (без аргументов командной строки) |
| `rss_kb` | int | резидентная память, КиБ |

Командная строка (`/proc/<pid>/cmdline`) намеренно не отдаётся: в аргументах
могут быть токены и пароли.

### `awg`

| Поле | Тип | Описание |
|---|---|---|
| `iface` | string | `awg0` |
| `up` | bool\|null | статус интерфейса AmneziaWG |
| `listen_port` | int\|null | порт из `awg show` |
| `peers` | array | список peer’ов |

Элемент `peers[]`:

| Поле | Тип | Описание |
|---|---|---|
| `name` | string | описание из UCI (`description`), fallback `peer-N` |
| `allowed_ips` | string[] | CIDR из `awg show` |
| `latest_handshake_s` | int\|null | давность handshake, секунды (`now` → 0) |
| `rx_bytes` | number\|null | принято от peer’а, байты |
| `tx_bytes` | number\|null | передано peer’у, байты |

Публичные ключи peer’ов и интерфейса в ответ не включаются. Приватные и
preshared-ключи не читаются и не возвращаются.

### `network`

Объект, ключ — имя интерфейса (`wan`, `br-lan`, `awg0`, `phy0-ap0`, `eth0`,
`lan1`…), значение:

| Поле | Тип | Описание |
|---|---|---|
| `rx_bytes` | int | принято байт |
| `rx_packets` | int | принято пакетов |
| `rx_errors` | int | ошибки RX |
| `rx_dropped` | int | дропы RX |
| `tx_bytes` | int | передано байт |
| `tx_packets` | int | передано пакетов |
| `tx_errors` | int | ошибки TX |
| `tx_dropped` | int | дропы TX |

`lo` исключён. Скорость (байт/с) не отдаётся — приложение вычисляет её по
дельте между снимками.

## `GET /api/podkop`

Состояние Podkop: список серверов, выбранный узел и метаданные подписки.
Только чтение; URL подписки, VLESS-ссылки и Reality-ключи в ответ **не
возвращаются**. Список узлов строится из **текущих** ссылок
`podkop.main.urltest_proxy_links`; `/etc/ucode-dashboard/podkop-state.json`
используется только для красивых меток и статистики подписки, если состав
ссылок совпадает. Выбранный узел/режим берутся из Clash API Podkop
`http://192.168.1.1:9090/proxies`.

```json
{
  "ok": true,
  "api_version": "0.3.0",
  "subscription": {
    "configured": true,
    "update_supported": true,
    "updating": false,
    "update_phase": null,
    "update_error": null,
    "updated_at": 1798571510,
    "count": 7,
    "candidate_count": 11,
    "finalmask_skipped": 5,
    "state_matches": true
  },
  "selected": "main-1-out",
  "mode": "auto",
  "auto_selected": "main-1-out",
  "node_count": 7,
  "nodes": [
    {
      "tag": "main-1-out",
      "label": "🇩🇪Германия · backup-vkc",
      "profile": "🇩🇪Германия",
      "component": "backup-vkc",
      "delay_ms": 231,
      "selected": true
    }
  ],
  "tested": false,
  "clash_api": true
}
```

| Поле | Тип | Описание |
|---|---|---|
| `subscription.configured` | bool | на роутере сохранён URL подписки (сам URL не отдаётся) |
| `subscription.update_supported` | bool | установлен проверенный helper (маркер `podkop-update-safe`); `false` → действие `podkop_update` отвечает `action_disabled` |
| `subscription.updating` | bool | helper сейчас применяет обновление (статус в `/tmp/ucode-dashboard/podkop-update.json`); приложение опрашивает `/api/podkop` |
| `subscription.update_phase` | string\|null | фаза: `starting`, `download`, `convert`, `validate`, `backup`, `apply`, `reload`, `verify`, `rollback` |
| `subscription.update_error` | string\|null | код последней ошибки обновления (`null` при успехе); устаревший `running` старше 180 с превращается в `timeout` |
| `subscription.updated_at` | int\|null | время последнего успешного обновления, unix-секунды |
| `subscription.count` | int | фактическое число ссылок в `urltest_proxy_links` (живое значение) |
| `subscription.candidate_count` | int\|null | совместимых outbound’ов до дедупликации; только если `state_matches=true` |
| `subscription.finalmask_skipped` | int\|null | пропущено узлов с `finalmask`; только если `state_matches=true` |
| `subscription.state_matches` | bool | `true`, если `podkop-state.json` соответствует текущим ссылкам; `false` — список изменяли вручную (метки берутся из фрагмента ссылки или «Узел N») |
| `selected` | string\|null | тег активного узла: `main-out` в ручном режиме или выбор URL-test в авторежиме |
| `mode` | string | `auto` — активен URL-test (`main-out` указывает на `main-urltest-out`); `manual` — пользователь закрепил узел кнопкой |
| `auto_selected` | string\|null | текущий выбор URL-test (`main-urltest-out.now`) независимо от ручного закрепления |
| `node_count` | int | число узлов |
| `nodes[].tag` | string | тег outbound’а Podkop (`main-N-out`) |
| `nodes[].label` | string | человекочитаемое имя узла |
| `nodes[].profile` | string\|null | профиль из подписки |
| `nodes[].component` | string\|null | имя outbound’а внутри профиля |
| `nodes[].delay_ms` | int\|null | задержка из истории Clash API; `null` — нет данных |
| `nodes[].selected` | bool | активный узел (ручной выбор или выбор URL-test) |
| `tested` | bool | `true` только для `/api/podkop/ping` |
| `clash_api` | bool | удалось ли прочитать Clash API Podkop |

Если state-файла нет или он устарел (например, ты удалил/добавил ссылки в
Podkop вручную), показываются только текущие ссылки: метки декодируются из
фрагмента `#...` VLESS-ссылки, а при его отсутствии используются «Узел N».
Удалённые ссылки исчезают из ответа сразу после изменения UCI-конфига Podkop.
Задержки берутся из истории Clash API; для `/api/podkop/ping` — из свежего
URL-test.

## `GET /api/podkop/ping`

Запускает URL-test по группе `main-urltest-out` через Clash API и возвращает
ту же структуру, что `/api/podkop`, но с `tested: true` и свежими
`delay_ms`. Узлы, не ответившие за 3 секунды, получают `delay_ms: null`.
Запрос может занять несколько секунд.

## `GET /api/zapret`

Статус zapret, список встроенных стратегий и состояние применения. URL-ключи
и произвольный текст `NFQWS_OPT` не возвращаются.

```json
{
  "ok": true,
  "api_version": "0.3.0",
  "service": { "running": true, "nfqws_running": true, "enabled": true },
  "active": {
    "comment": "Custom_YouTube_Discord_Strategy",
    "strategy": null,
    "mode_filter": "hostlist",
    "nfqws_enable": true,
    "ports_tcp": "80,443,2053,2083,2087,2096,8443",
    "ports_udp": "443,19294-19344,50000-50100",
    "fwtype": "nftables",
    "flowoffload": "none"
  },
  "presets": [
    { "id": "v1_by_StressOzz", "label": "v1 · StressOzz", "summary": "fake + multidisorder для TCP/443, fake для UDP/443." }
  ],
  "apply_supported": true,
  "applying": false,
  "apply_phase": null,
  "apply_error": null,
  "backup": {
    "available": true,
    "comment": "Custom_YouTube_Discord_Strategy"
  }
}
```

`active.strategy` — id встроенного пресета, если комментарий в `NFQWS_OPT`
имеет вид `Strategy__<id>`; для пользовательской стратегии он `null`, а
`active.comment` содержит исходный комментарий. Если `NFQWS_OPT` пуст,
стратегия считается `empty`. `presets` — 11 встроенных стратегий из
`/opt/zapret/def-cfg.sh`.

| Поле | Тип | Описание |
|---|---|---|
| `service.running` / `service.nfqws_running` / `service.enabled` | bool | init-статус, процесс `nfqws`, автозагрузка |
| `active.comment` | string\|null | комментарий `--comment=…` из `NFQWS_OPT` |
| `active.strategy` | string\|null | id активного встроенного пресета (`Strategy__<id>`) |
| `apply_supported` | bool | установлен безопасный helper (маркер `/etc/ucode-dashboard/zapret-apply-safe`) |
| `applying` | bool | helper сейчас применяет пресет/возвращает исходную конфигурацию |
| `apply_phase` | string\|null | `starting`, `validate`, `backup`, `reset`, `restart`, `verify`, `restore`, `rollback` |
| `apply_error` | string\|null | код последней ошибки; устаревший `running` старше 180 с → `timeout` |
| `backup.available` | bool | есть сохранённая исходная конфигурация Zapret |
| `backup.comment` | string\|null | комментарий исходной стратегии (для отображения) |

## Действия: `POST /api/actions/*`

Требуют отдельный `X-Write-Key` (write-passkey). Read-токен не подходит.
Тело запроса не используется: параметры передаются заголовками. Тяжёлые
действия **не выполняются** по `/actions/request` — сервер генерирует
6-значный код, отправляет его в Telegram и ждёт `/actions/confirm`.
Лёгкие действия (`client_kick`, `podkop_select`) выполняются сразу после request.

### `POST /api/actions/request`

Заголовки:

```http
X-Write-Key: <write_passkey>
X-Action: <action>
X-Action-Target: <target>     # если нужно действию
X-Action-Arg: <arg>           # если нужно действию (например, MAC)
```

| `X-Action` | Тяжесть | `X-Action-Target` / `X-Action-Arg` | Что делает |
|---|---|---|---|
| `client_kick` | лёгкое | target = Wi-Fi iface (`phy0-ap0`), arg = MAC | `hostapd.<iface> del_client` |
| `podkop_select` | лёгкое | target = `main-N-out` или `auto` | переключение селектора `main-out` через Clash API (`PUT /proxies/main-out`); `auto` возвращает `main-urltest-out` |
| `wan_reconnect` | тяжёлое | — | `network.interface.wan` down → up |
| `service_restart` | тяжёлое | target = `dnsmasq` / `firewall` / `odhcpd` | `rc init restart` |
| `wifi_radio_restart` | тяжёлое | target = `radio0` / `radio1` | `network.wireless` down → up |
| `reboot` | тяжёлое | — | `system.reboot` |
| `podkop_update` | тяжёлое | target = URL подписки (https), пусто — использовать сохранённый | обновление `urltest_proxy_links` из подписки; без маркера `podkop-update-safe` → `action_disabled` |
| `zapret_apply` | тяжёлое | target = id пресета из `presets` (белый список) | сброс настроек Zapret к выбранному встроенному пресету, `sync_config`, `restart`, проверка; с бэкапом и откатом |
| `zapret_restore` | тяжёлое | — | возврат исходной (пользовательской) конфигурации Zapret, сохранённой перед первым применением пресета |

Ответ для тяжёлого действия (`200`):

```json
{
  "ok": true,
  "action": "service_restart",
  "target": "dnsmasq",
  "arg": "",
  "requires_code": true,
  "request_id": "c95ad5b4-825a-43d6-989a-ee453df67b1b",
  "expires_in": 120,
  "attempts": 5
}
```

`request_id` и код хранятся в `/tmp/ucode-dashboard/pending/` (RAM, права
600). Код живёт 120 секунд; попыток — 5; запрос нового кода — не чаще раза
в 10 секунд (`429 rate_limited`). Telegram-сообщение отправляется через
`/usr/bin/dashboard-telegram.sh`: конфиг `/etc/ucode-dashboard/telegram.conf`,
если есть, иначе `/etc/awg-telegram.conf` (`TG_TOKEN`, `TG_CHAT_ID`). Если
отправка не удалась — `502 telegram_failed`, действие не выполняется.

Лёгкие действия (`client_kick`, `podkop_select`) возвращают `200` с
`requires_code: false` и `executed: true` (либо `502 action_failed`).
`podkop_select` принимает только `auto` или `main-N-out`, проверяет наличие
узла в Clash API и не требует кода из Telegram — достаточно write-passkey.
Ручной выбор сохраняется до перезагрузки/перезапуска Podkop или до выбора
`auto`; URL-test при этом продолжает работать в фоне (`auto_selected`).

**`podkop_update`**: URL подписки — секрет, поэтому в аудит он не пишется
(`target`/`arg` в audit.log заменяются на `-`), а в ответах не
возвращается. Confirm **не ждёт** завершения: helper (`/usr/bin/dashboard-podkop.sh`)
запускается отдельной сессией (`setsid`), а confirm сразу возвращает
`executed: true`. Дальше клиент опрашивает `GET /api/podkop` и смотрит
`subscription.updating`, `update_phase`, `update_error`, `updated_at`.

Порядок работы helper’а:
1. скачать подписку и сконвертировать Xray JSON → VLESS
   (`/usr/share/ucode-dashboard/podkop-convert.jq`; `fp` нормализуется к
   поддерживаемому sing-box значению, например `hellofirefox_120` → `firefox`);
2. собрать из `.singbox` кандидата и прогнать `sing-box check` — **до любых
   изменений**; при ошибке `update_error=candidate_invalid`, Podkop не тронут;
3. сохранить `/etc/config/podkop` и `/etc/sing-box/config.json`, заменить
   `podkop.main.urltest_proxy_links`, выполнить reload и ждать появления
   `main-N-out` в Clash API;
4. при любой ошибке после начала применения — rollback: вернуть конфиги,
   reload и дождаться прежнего набора outbound’ов;
5. при успехе записать `/etc/ucode-dashboard/podkop-state.json` (метки, время,
   счётчики) и статус `state=ok`.

Без маркера `/etc/ucode-dashboard/podkop-update-safe` backend отвечает
`400 action_disabled`. Маркер создаётся `install.sh` вместе с helper v2.
Проверено на роутере 2026-12-31: подписка обновилась с 6 до 7 узлов, все 7
отвечают URL-test (246–616 мс), Podkop и DNS продолжили работу.

**`zapret_apply` / `zapret_restore`**: тоже асинхронные. Confirm сразу
возвращает `executed: true`, helper `/usr/bin/dashboard-zapret.sh` запускается
через `setsid`; прогресс — в `/tmp/ucode-dashboard/zapret-apply.json`, клиент
опрашивает `GET /api/zapret` (`applying`, `apply_phase`, `apply_error`).
Без маркера `/etc/ucode-dashboard/zapret-apply-safe` оба действия отвечают
`400 action_disabled`.

Порядок `zapret_apply`:
1. проверить id пресета по белому списку (11 встроенных стратегий);
2. сохранить `/etc/config/zapret` и `/opt/zapret/config`:
   `original.*` (первая пользовательская конфигурация, не перезаписывается) и
   `previous.*` (для немедленного отката) в
   `/etc/ucode-dashboard/zapret-backup/` (каталог 700, файлы 600);
3. выполнить `/opt/zapret/restore-def-cfg.sh sync <preset>` (сброс UCI к
   дефолтам + выбранная стратегия + `sync_config.sh`);
4. перезапустить `/etc/init.d/zapret`, дождаться статуса `running` и процесса
   `nfqws`, проверить что в `/opt/zapret/config` появился
   `--comment=Strategy__<preset>`;
5. при любой ошибке после начала применения — вернуть `previous.*`,
   перезапустить zapret и дождаться `running`.

`zapret_restore` возвращает `original.*` и перезапускает zapret. Проверено на
роутере 2026-12-31: применение `v6_by_StressOzz` и возврат
`Custom_YouTube_Discord_Strategy` прошли успешно, `run_on_boot=1` сохранён,
Podkop/DNS/AdBlock-Fast не затронуты. **Важно:** применение пресета сбрасывает
остальные настройки Zapret к дефолтам (так работает штатный
`restore-def-cfg.sh`), поэтому в UI есть предупреждение и кнопка возврата
исходной конфигурации.

### `POST /api/actions/confirm`

```http
X-Write-Key: <write_passkey>
X-Request-Id: <request_id>
X-Confirm-Code: <6 цифр>
```

Успех:

```json
{ "ok": true, "action": "service_restart", "target": "dnsmasq", "arg": "", "accepted": false, "executed": true }
```

- неверный код → `422 invalid_code`; после 5 ошибок запрос удаляется → `429 too_many_attempts`;
- истёк/уже использован/не найден → `410 expired_or_missing`;
- успешный confirm одноразовый: повторный → `410`;
- для `reboot` и `wifi_radio_restart` ответ `accepted: true` отправляется
  **до** выполнения; клиент должен считать потерю соединения после confirm
  вероятным успехом и проверить статус по `/api/overview`.

Аудит действий (без кодов и passkey): `/tmp/ucode-dashboard/audit.log` —
`ts action target arg result source`. Файл в RAM, ограничен последними
~16 КБ.

## Ошибки

Тело ошибки:

```json
{ "ok": false, "error": "unauthorized", "api_version": "0.3.0" }
```

| HTTP | `error` | Когда |
|---|---|---|
| 200 | — | успех |
| 400 | `invalid_target`, `invalid_arg`, `unknown_action`, `invalid_request`, `action_disabled` | неверные параметры действия или действие отключено на роутере |
| 401 | `unauthorized` | нет/неверный read-токен или write-passkey |
| 404 | `not_found` | неизвестный путь |
| 405 | `method_not_allowed` | не `GET` для read или не `POST` для действий |
| 410 | `expired_or_missing` | код истёк/использован/запрос не найден |
| 422 | `invalid_code` | неверный код подтверждения |
| 429 | `rate_limited`, `too_many_attempts` | слишком частый запрос кода / попытки |
| 502 | `telegram_failed`, `action_failed` | Telegram недоступен / действие не выполнено |
| 503 | `token_not_configured` | нет файла токена/он пуст |
| 503 | `write_not_configured` | нет write-passkey (запись отключена) |
| 503 | `ubus_unavailable` | не удалось подключиться к ubus |
| 500 | `internal_error` | необработанная ошибка обработчика |

## Примеры

```sh
TOKEN=$(cat /etc/ucode-dashboard/token)

# health
curl -sS -H "Authorization: Bearer $TOKEN" \
  http://192.168.1.1:51900/api/health | jq

# overview
curl -sS -H "Authorization: Bearer $TOKEN" \
  http://192.168.1.1:51900/api/overview | jq '.system, .wan'

# через AmneziaWG (с телефона, подключённого к AWG)
curl -sS -H "Authorization: Bearer $TOKEN" \
  http://10.10.10.1:51900/api/health
```

Действия (write-passkey не печатать):

```sh
W=$(cat /etc/ucode-dashboard/write_token)

# запросить код для перезапуска dnsmasq (код придёт в Telegram)
curl -sS -X POST -H "X-Write-Key: $W" \
  -H "X-Action: service_restart" -H "X-Action-Target: dnsmasq" \
  http://192.168.1.1:51900/api/actions/request

# подтвердить кодом из Telegram
curl -sS -X POST -H "X-Write-Key: $W" \
  -H "X-Request-Id: <request_id>" -H "X-Confirm-Code: <6 цифр>" \
  http://192.168.1.1:51900/api/actions/confirm
```

## Политика изменения контракта

- версия контракта — `api_version`; при несовместимых изменениях увеличивать
  версию и обновлять этот файл;
- новые поля добавлять обратносовместимо; существующие не переименовывать без
  версии;
- отсутствующие данные — `null`/`[]`, а не выдуманные значения;
- не добавлять секреты, произвольные команды и firmware/factory-reset;
- новые действия — только через whitelist, отдельный write-passkey и
  подтверждение тяжёлых действий; read-токен не должен давать запись.
