#!/bin/sh
# Обновление Podkop из Xray-подписки (версия 2, безопасная).
#
# Режимы:
#   update    — скачать, сконвертировать, проверить кандидата, применить,
#               перезагрузить Podkop и при ошибке откатиться;
#   validate  — только скачать, сконвертировать и проверить кандидата
#               (sing-box check), ничего не меняя.
#
# URL подписки хранится в /etc/ucode-dashboard/podkop-subscription (600) и
# никогда не выводится. VLESS-ссылки и ключи не печатаются.
#
# Применение сделано отказоустойчивым:
#   - до изменения /etc/config/podkop кандидат проверяется `sing-box check`
#     (именно на этом падал прежний helper: Xray-отпечаток hellofirefox_120
#     не поддерживается sing-box);
#   - перед изменением сохраняются /etc/config/podkop и /etc/sing-box/config.json;
#   - при любой ошибке после начала применения (включая аварийный выход)
#     выполняется rollback: возврат конфигов и reload Podkop с ожиданием
#     старого набора outbound'ов;
#   - прогресс пишется в /tmp/ucode-dashboard/podkop-update.json (600),
#     API читает его и показывает состояние в приложении.
#
# Запускается в фоне из API (nohup), поэтому таймаут uhttpd не может
# прервать применение на середине.

set -u

PATH="/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
SUB_FILE="/etc/ucode-dashboard/podkop-subscription"
STATE_FILE="/etc/ucode-dashboard/podkop-state.json"
STATUS_FILE="/tmp/ucode-dashboard/podkop-update.json"
JQ_FILE="/usr/share/ucode-dashboard/podkop-convert.jq"
PODKOP_CFG="/etc/config/podkop"
SINGBOX_CFG="/etc/sing-box/config.json"
CLASH_PROXIES="http://192.168.1.1:9090/proxies"
MODE="${1:-update}"

umask 077
mkdir -p /tmp/ucode-dashboard 2>/dev/null || :

STARTED=$(date +%s 2>/dev/null || echo 0)
ROLLBACK_NEEDED=0
ROLLED_BACK=0
FINISHED=0
OLD_COUNT=0

WORK=$(mktemp -d /tmp/dashboard-podkop.XXXXXX 2>/dev/null) || {
	echo '{"ok":false,"error":"tmp_failed"}'
	exit 1
}
OLDCFG="$WORK/podkop.old"
OLDSB="$WORK/singbox.old"
CONV="$WORK/conv.json"
SB_TEST="$WORK/sing-box-check.json"
PROXIES="$WORK/proxies.json"

cleanup() {
	if [ "$ROLLBACK_NEEDED" = "1" ]; then
		rollback
	fi
	if [ "$MODE" = "update" ] && [ "$FINISHED" = "0" ]; then
		FINISHED=1
		write_status error aborted unknown
	fi
	rm -rf "$WORK" 2>/dev/null || :
}
trap cleanup EXIT

write_status() {
	# $1 state, $2 phase, $3 error code
	state="$1"
	phase="$2"
	err="${3:-}"
	now=$(date +%s 2>/dev/null || echo 0)
	jq -n --arg state "$state" --arg phase "$phase" --arg err "$err" \
		--argjson started "${STARTED:-0}" --argjson now "${now:-0}" \
		'{state:$state, phase:$phase, error:(if $err == "" then null else $err end),
		  started_at:$started, finished_at:(if $state == "running" then null else $now end)}' \
		> "$STATUS_FILE.tmp" 2>/dev/null && mv -f "$STATUS_FILE.tmp" "$STATUS_FILE" 2>/dev/null || :
	chmod 600 "$STATUS_FILE" 2>/dev/null || :
}

fail() {
	# $1 error code, $2 phase
	FINISHED=1
	if [ "$MODE" = "update" ]; then
		write_status error "$2" "$1"
	fi
	echo "{\"ok\":false,\"error\":\"$1\"}"
	exit 1
}

clash_has_tag() {
	tag="$1"
	code=$(curl -sS -m 2 -o "$PROXIES" -w '%{http_code}' "$CLASH_PROXIES" 2>/dev/null)
	[ "$code" = "200" ] && jq -e --arg tag "$tag" '.proxies[$tag] != null' "$PROXIES" >/dev/null 2>&1
}

wait_for_tag() {
	tag="$1"
	limit="${2:-25}"
	i=0
	while [ "$i" -lt "$limit" ]; do
		if clash_has_tag "$tag"; then
			return 0
		fi
		sleep 1
		i=$((i + 1))
	done
	return 1
}

rollback() {
	[ "$ROLLBACK_NEEDED" = "1" ] || return 0
	[ "$ROLLED_BACK" = "1" ] && return 0
	ROLLED_BACK=1
	ROLLBACK_NEEDED=0
	if [ "$MODE" = "update" ]; then
		write_status running rollback
	fi
	cp "$OLDCFG" "$PODKOP_CFG" 2>/dev/null || :
	if [ -f "$OLDSB" ]; then
		cp "$OLDSB" "$SINGBOX_CFG" 2>/dev/null || :
	fi
	/etc/init.d/podkop reload >/dev/null 2>&1 || :
	if [ "$OLD_COUNT" -gt 0 ]; then
		wait_for_tag "main-${OLD_COUNT}-out" 20 || :
	fi
}

# --- 0. Проверка входных данных -------------------------------------------
[ "$MODE" = "update" ] || [ "$MODE" = "validate" ] || fail invalid_mode prepare
[ -s "$SUB_FILE" ] || fail subscription_not_set prepare
URL=$(cat "$SUB_FILE" 2>/dev/null)
case "$URL" in
	https://*) ;;
	*) fail subscription_not_https prepare ;;
esac
case "$URL" in
	*[[:space:]]*) fail subscription_invalid prepare ;;
esac
[ -x /usr/bin/sing-box ] || fail sing_box_missing validate

if [ "$MODE" = "update" ]; then
	write_status running download
fi

# --- 1. Скачать подписку ---------------------------------------------------
curl -fsS -m 20 -A 'v2rayN/6.0' --proto '=https' "$URL" -o "$WORK/sub.json" 2>/dev/null || \
	fail download_failed download

SIZE=$(wc -c < "$WORK/sub.json" 2>/dev/null | tr -d ' ')
[ "${SIZE:-0}" -gt 0 ] || fail empty_subscription download
[ "${SIZE:-0}" -le 524288 ] || fail subscription_too_large download

# --- 2. Сконвертировать ----------------------------------------------------
if [ "$MODE" = "update" ]; then
	write_status running convert
fi
jq -c -f "$JQ_FILE" "$WORK/sub.json" > "$CONV" 2>/dev/null || fail parse_failed convert

COUNT=$(jq -r '.links | length' "$CONV" 2>/dev/null)
[ "${COUNT:-0}" -gt 0 ] || fail no_compatible_nodes convert

# --- 3. Проверить кандидата до любых изменений ----------------------------
if [ "$MODE" = "update" ]; then
	write_status running validate
fi
jq '{outbounds: .singbox}' "$CONV" > "$SB_TEST" 2>/dev/null || fail validate_config_failed validate
/usr/bin/sing-box check -c "$SB_TEST" >/dev/null 2>&1 || fail candidate_invalid validate

SKIPPED=$(jq -r '.finalmask_skipped' "$CONV" 2>/dev/null || echo 0)
CANDIDATES=$(jq -r '.candidate_count' "$CONV" 2>/dev/null || echo 0)

if [ "$MODE" = "validate" ]; then
	printf '{"ok":true,"count":%s,"candidate_count":%s,"finalmask_skipped":%s,"valid":true}\n' \
		"$COUNT" "${CANDIDATES:-0}" "${SKIPPED:-0}"
	exit 0
fi

# --- 4. Применить ----------------------------------------------------------
OLD_COUNT=$(uci -q get podkop.main.urltest_proxy_links 2>/dev/null | wc -w | tr -d ' ')
[ "${OLD_COUNT:-0}" -gt 0 ] || OLD_COUNT=0

write_status running backup
cp "$PODKOP_CFG" "$OLDCFG" 2>/dev/null || fail backup_failed backup
cp "$SINGBOX_CFG" "$OLDSB" 2>/dev/null || :
ROLLBACK_NEEDED=1

write_status running apply
uci -q delete podkop.main.urltest_proxy_links >/dev/null 2>&1 || :
set -f
for link in $(jq -r '.links[]' "$CONV"); do
	[ -n "$link" ] || continue
	uci add_list "podkop.main.urltest_proxy_links=$link" >/dev/null 2>&1 || {
		set +f
		rollback
		fail uci_failed apply
	}
done
set +f
uci commit podkop >/dev/null 2>&1 || {
	rollback
	fail uci_commit_failed apply
}

write_status running reload
# Даём возможному procd config-trigger применить конфиг; если Clash API не
# показывает новый набор — перезагружаем Podkop сами.
sleep 3
if ! clash_has_tag "main-${COUNT}-out"; then
	/etc/init.d/podkop reload >/dev/null 2>&1 || :
fi

write_status running verify
if ! wait_for_tag "main-${COUNT}-out" 25; then
	rollback
	fail podkop_not_ready verify
fi

# --- 5. Успех: сохранить метаданные и снять флаг отката --------------------
NOW=$(date +%s 2>/dev/null || echo 0)
if jq -n --slurpfile conv "$CONV" --argjson ts "$NOW" \
	'{ok:true, updated_at:$ts, nodes:$conv[0].nodes, count:($conv[0].links|length), candidate_count:$conv[0].candidate_count, finalmask_skipped:$conv[0].finalmask_skipped}' \
	> "$STATE_FILE.new" 2>/dev/null; then
	chmod 600 "$STATE_FILE.new" 2>/dev/null || :
	mv -f "$STATE_FILE.new" "$STATE_FILE" 2>/dev/null || rm -f "$STATE_FILE.new"
fi

ROLLBACK_NEEDED=0
FINISHED=1
write_status ok done
printf '{"ok":true,"count":%s,"finalmask_skipped":%s,"candidate_count":%s}\n' \
	"$COUNT" "${SKIPPED:-0}" "${CANDIDATES:-0}"
exit 0
