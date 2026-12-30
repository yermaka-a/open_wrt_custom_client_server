#!/bin/sh
# Установка JSON API OpenWrt Dashboard (чтение + подтверждаемые действия).
#
# Запуск на роутере от root из каталога backend:
#   sh install.sh
#
# Переменные (необязательно):
#   DASHBOARD_PORT=51900 LAN_IP=192.168.1.1 AWG_IP=10.10.10.1
#
# API слушает только указанные адреса LAN и AmneziaWG, не WAN.
# Read-токен: /etc/ucode-dashboard/token (права 600).
# Write-passkey: /etc/ucode-dashboard/write_token (права 600) — только для действий.
# Telegram-подтверждения: /usr/bin/dashboard-telegram.sh.

set -u

SCRIPT_DIR=$(CDPATH= cd "$(dirname "$0")" && pwd) || exit 1
PORT="${DASHBOARD_PORT:-51900}"
LAN_IP="${LAN_IP:-192.168.1.1}"
AWG_IP="${AWG_IP:-10.10.10.1}"
ETC_DIR="/etc/ucode-dashboard"
WWW_DIR="/www/dashboard-api"
TOKEN_FILE="$ETC_DIR/token"
WRITE_TOKEN_FILE="$ETC_DIR/write_token"
TELEGRAM_HELPER="/usr/bin/dashboard-telegram.sh"
PODKOP_HELPER="/usr/bin/dashboard-podkop.sh"
PODKOP_JQ_DIR="/usr/share/ucode-dashboard"
PODKOP_JQ_FILE="$PODKOP_JQ_DIR/podkop-convert.jq"
ZAPRET_HELPER="/usr/bin/dashboard-zapret.sh"

die() {
	printf 'install.sh: %s\n' "$*" >&2
	exit 1
}

[ "$(id -u 2>/dev/null || echo 1)" = "0" ] || die "запустите от root"
[ -f "$SCRIPT_DIR/api.uc" ] || die "рядом с install.sh нет api.uc"
[ -f /usr/lib/uhttpd_ucode.so ] || die "не установлен uhttpd-mod-ucode"

mkdir -p "$ETC_DIR" "$WWW_DIR" || die "не удалось создать каталоги"
chmod 700 "$ETC_DIR" 2>/dev/null || :

# Один раз сохраняем исходный конфиг uhttpd для отката.
if [ ! -f "$ETC_DIR/uhttpd.config.bak" ] && [ -f /etc/config/uhttpd ]; then
	cp /etc/config/uhttpd "$ETC_DIR/uhttpd.config.bak" 2>/dev/null || :
	chmod 600 "$ETC_DIR/uhttpd.config.bak" 2>/dev/null || :
fi

cp "$SCRIPT_DIR/api.uc" "$ETC_DIR/api.uc" || die "не удалось установить api.uc"
chmod 644 "$ETC_DIR/api.uc" 2>/dev/null || :

[ -f "$SCRIPT_DIR/dashboard-telegram.sh" ] || die "рядом с install.sh нет dashboard-telegram.sh"
cp "$SCRIPT_DIR/dashboard-telegram.sh" "$TELEGRAM_HELPER" || die "не удалось установить dashboard-telegram.sh"
chmod 755 "$TELEGRAM_HELPER" 2>/dev/null || :

mkdir -p "$PODKOP_JQ_DIR" || die "не удалось создать $PODKOP_JQ_DIR"
[ -f "$SCRIPT_DIR/dashboard-podkop.sh" ] || die "рядом с install.sh нет dashboard-podkop.sh"
[ -f "$SCRIPT_DIR/podkop-convert.jq" ] || die "рядом с install.sh нет podkop-convert.jq"
cp "$SCRIPT_DIR/dashboard-podkop.sh" "$PODKOP_HELPER" || die "не удалось установить dashboard-podkop.sh"
cp "$SCRIPT_DIR/podkop-convert.jq" "$PODKOP_JQ_FILE" || die "не удалось установить podkop-convert.jq"
chmod 755 "$PODKOP_HELPER" 2>/dev/null || :
chmod 644 "$PODKOP_JQ_FILE" 2>/dev/null || :

# Helper v2 проверяет кандидата через sing-box check и откатывается при ошибке.
# Маркер включает действие podkop_update в API (без него — action_disabled).
PODKOP_SAFE_MARKER="/etc/ucode-dashboard/podkop-update-safe"
printf 'safe-helper-v2\n' > "$PODKOP_SAFE_MARKER" || die "не удалось создать маркер безопасности Podkop"
chmod 600 "$PODKOP_SAFE_MARKER" 2>/dev/null || :

# Helper Zapret сохраняет исходную/предыдущую конфигурацию и откатывается при
# ошибке. Маркер включает действия zapret_apply/zapret_restore в API.
[ -f "$SCRIPT_DIR/dashboard-zapret.sh" ] || die "рядом с install.sh нет dashboard-zapret.sh"
cp "$SCRIPT_DIR/dashboard-zapret.sh" "$ZAPRET_HELPER" || die "не удалось установить dashboard-zapret.sh"
chmod 755 "$ZAPRET_HELPER" 2>/dev/null || :
ZAPRET_SAFE_MARKER="/etc/ucode-dashboard/zapret-apply-safe"
printf 'safe-helper-v1\n' > "$ZAPRET_SAFE_MARKER" || die "не удалось создать маркер безопасности Zapret"
chmod 600 "$ZAPRET_SAFE_MARKER" 2>/dev/null || :

if [ ! -s "$TOKEN_FILE" ]; then
	TOKEN=$(head -c 32 /dev/urandom | base64 | tr -d '=\n' | tr '+/' '-_') || \
		die "не удалось сгенерировать токен"
	[ "${#TOKEN}" -ge 32 ] || die "получился слишком короткий токен"
	(umask 077; printf '%s\n' "$TOKEN" > "$TOKEN_FILE") || die "не удалось записать токен"
	chmod 600 "$TOKEN_FILE" 2>/dev/null || :
	unset TOKEN
fi

if [ ! -s "$WRITE_TOKEN_FILE" ]; then
	WTOKEN=$(head -c 32 /dev/urandom | base64 | tr -d '=\n' | tr '+/' '-_') || \
		die "не удалось сгенерировать write-токен"
	[ "${#WTOKEN}" -ge 32 ] || die "получился слишком короткий write-токен"
	(umask 077; printf '%s\n' "$WTOKEN" > "$WRITE_TOKEN_FILE") || die "не удалось записать write-токен"
	chmod 600 "$WRITE_TOKEN_FILE" 2>/dev/null || :
	unset WTOKEN
fi

# Отдельный instance uhttpd для API.
uci -q delete uhttpd.dashboard >/dev/null 2>&1 || :
uci set uhttpd.dashboard=uhttpd || die "uci set dashboard failed"
uci set uhttpd.dashboard.enabled='1'
uci set uhttpd.dashboard.home="$WWW_DIR"
uci add_list uhttpd.dashboard.listen_http="${LAN_IP}:${PORT}"
uci add_list uhttpd.dashboard.listen_http="${AWG_IP}:${PORT}"
uci add_list uhttpd.dashboard.ucode_prefix="/api=${ETC_DIR}/api.uc"
uci set uhttpd.dashboard.script_timeout='60'
uci set uhttpd.dashboard.network_timeout='20'
uci set uhttpd.dashboard.no_dirlists='1'
uci set uhttpd.dashboard.no_symlinks='1'
uci set uhttpd.dashboard.rfc1918_filter='1'
uci commit uhttpd || die "uci commit uhttpd failed"

/etc/init.d/uhttpd restart || die "не удалось перезапустить uhttpd"

printf '\nAPI установлен.\n'
printf '  Адрес LAN: http://%s:%s/api/overview\n' "$LAN_IP" "$PORT"
printf '  Адрес AWG: http://%s:%s/api/overview\n' "$AWG_IP" "$PORT"
printf '  Токен:     %s (права 600)\n' "$TOKEN_FILE"
printf '  Write-passkey: %s (права 600)\n' "$WRITE_TOKEN_FILE"
printf '  Проверка:  curl -H "Authorization: Bearer $(cat %s)" http://%s:%s/api/health\n' \
	"$TOKEN_FILE" "$LAN_IP" "$PORT"
printf '\nТокен не выводится. Посмотреть: cat %s\n' "$TOKEN_FILE"
printf 'Write-passkey не выводится. Посмотреть: cat %s\n' "$WRITE_TOKEN_FILE"
printf 'Telegram-подтверждения используют %s (или /etc/ucode-dashboard/telegram.conf).\n' \
	"/etc/awg-telegram.conf"
exit 0
