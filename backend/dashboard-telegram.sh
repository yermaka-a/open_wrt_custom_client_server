#!/bin/sh
# Отправка одного текстового сообщения в Telegram для подтверждения действий
# OpenWrt Dashboard. Текст читается из stdin. Токен бота берётся из
# /etc/ucode-dashboard/telegram.conf (если есть) или из /etc/awg-telegram.conf.
#
# Коды возврата: 0 — отправлено; 2 — нет конфига; 3/4 — нет TG_TOKEN/TG_CHAT_ID;
# 5 — пустое сообщение; 6 — Telegram/curl вернул не 200.

set -u

PATH="/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
CONFIG_FILE="${DASHBOARD_TG_CONFIG:-}"

if [ -z "$CONFIG_FILE" ]; then
	if [ -r /etc/ucode-dashboard/telegram.conf ]; then
		CONFIG_FILE="/etc/ucode-dashboard/telegram.conf"
	else
		CONFIG_FILE="/etc/awg-telegram.conf"
	fi
fi

[ -r "$CONFIG_FILE" ] || exit 2
. "$CONFIG_FILE"

[ -n "${TG_TOKEN:-}" ] || exit 3
[ -n "${TG_CHAT_ID:-}" ] || exit 4

msg=$(cat) || exit 5
[ -n "$msg" ] || exit 5

TG_API_BASE="${TG_API_BASE:-https://api.telegram.org}"

code=$(curl -sS -m 10 -o /dev/null -w '%{http_code}' \
	-X POST "${TG_API_BASE%/}/bot${TG_TOKEN}/sendMessage" \
	--data-urlencode "chat_id=${TG_CHAT_ID}" \
	--data-urlencode "text=${msg}" \
	--data-urlencode "disable_web_page_preview=true" 2>/dev/null) || code="000"

[ "$code" = "200" ] || exit 6
exit 0
