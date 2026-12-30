#!/bin/sh
# Безопасное применение встроенных стратегий Zapret.
#
# Режимы:
#   apply <preset>  — сохранить текущую конфигурацию, применить пресет через
#                     restore-def-cfg.sh sync <preset>, перезапустить zapret и
#                     проверить результат; при ошибке откатиться;
#   restore         — вернуть исходную (пользовательскую) конфигурацию,
#                     сохранённую перед первым применением пресета.
#
# Пресет — только id из белого списка (см. ниже); никакого пользовательского
# текста в shell не подставляется. Прогресс пишется в
# /tmp/ucode-dashboard/zapret-apply.json (600), его читает API.
#
# Бэкапы (600, каталог 700):
#   /etc/ucode-dashboard/zapret-backup/original.{conf,opt,comment} — первая
#       сохранённая пользовательская конфигурация (не перезаписывается);
#   /etc/ucode-dashboard/zapret-backup/previous.{conf,opt} — конфигурация
#       непосредственно перед последним применением (для отката).

set -u

PATH="/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
STATUS_FILE="/tmp/ucode-dashboard/zapret-apply.json"
BACKUP_DIR="/etc/ucode-dashboard/zapret-backup"
CFG="/etc/config/zapret"
OPT="/opt/zapret/config"
RESTORE_DEF="/opt/zapret/restore-def-cfg.sh"
INIT="/etc/init.d/zapret"
PRESETS="empty v1_by_StressOzz v2_by_StressOzz v3_by_StressOzz v4_by_StressOzz v5_by_StressOzz v6_by_StressOzz v7_by_StressOzz v9_by_StressOzz ALT7_by_Flowseal TLS_AUTO_ALT3_by_Flowseal"

MODE="${1:-}"
PRESET="${2:-}"

umask 077
mkdir -p /tmp/ucode-dashboard 2>/dev/null || :

STARTED=$(date +%s 2>/dev/null || echo 0)
ROLLBACK_NEEDED=0
ROLLED_BACK=0
FINISHED=0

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
	write_status error "$2" "$1"
	echo "{\"ok\":false,\"error\":\"$1\"}"
	exit 1
}

is_running() {
	"$INIT" status >/dev/null 2>&1
}

process_running() {
	/bin/ps w 2>/dev/null | grep -F '/nfq/nfqws' >/dev/null 2>&1
}

wait_running() {
	limit="${1:-15}"
	i=0
	while [ "$i" -lt "$limit" ]; do
		if is_running; then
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
	write_status running rollback
	if [ -f "$BACKUP_DIR/previous.conf" ] && [ -f "$BACKUP_DIR/previous.opt" ]; then
		cp "$BACKUP_DIR/previous.conf" "$CFG" 2>/dev/null || :
		cp "$BACKUP_DIR/previous.opt" "$OPT" 2>/dev/null || :
		"$INIT" restart >/dev/null 2>&1 || :
		wait_running 15 || :
	fi
}

cleanup() {
	if [ "$ROLLBACK_NEEDED" = "1" ]; then
		rollback
	fi
	if [ "$FINISHED" = "0" ]; then
		FINISHED=1
		write_status error aborted unknown
	fi
}
trap cleanup EXIT

preset_allowed() {
	[ -n "$1" ] || return 1
	for p in $PRESETS; do
		if [ "$p" = "$1" ]; then
			return 0
		fi
	done
	return 1
}

[ -x "$INIT" ] || fail zapret_missing prepare
[ -x "$RESTORE_DEF" ] || fail zapret_missing prepare
[ -f "$CFG" ] || fail zapret_config_missing prepare
[ -f "$OPT" ] || fail zapret_config_missing prepare

case "$MODE" in
apply)
	preset_allowed "$PRESET" || fail invalid_preset validate
	write_status running backup

	mkdir -p "$BACKUP_DIR" 2>/dev/null || fail backup_failed backup
	chmod 700 "$BACKUP_DIR" 2>/dev/null || :
	cp "$CFG" "$BACKUP_DIR/previous.conf" 2>/dev/null || fail backup_failed backup
	cp "$OPT" "$BACKUP_DIR/previous.opt" 2>/dev/null || fail backup_failed backup
	chmod 600 "$BACKUP_DIR/previous.conf" "$BACKUP_DIR/previous.opt" 2>/dev/null || :

	if [ ! -f "$BACKUP_DIR/original.conf" ]; then
		cp "$CFG" "$BACKUP_DIR/original.conf" 2>/dev/null || fail backup_failed backup
		cp "$OPT" "$BACKUP_DIR/original.opt" 2>/dev/null || fail backup_failed backup
		cur_comment=$(uci -q get zapret.config.NFQWS_OPT 2>/dev/null | grep -o -- '--comment=[^[:space:]]*' | head -n 1 | cut -d= -f2-)
		printf '%s\n' "${cur_comment:-}" > "$BACKUP_DIR/original.comment" 2>/dev/null || :
		chmod 600 "$BACKUP_DIR/original.conf" "$BACKUP_DIR/original.opt" "$BACKUP_DIR/original.comment" 2>/dev/null || :
	fi

	ROLLBACK_NEEDED=1

	write_status running reset
	"$RESTORE_DEF" sync "$PRESET" >/dev/null 2>&1 || {
		rollback
		fail preset_apply_failed reset
	}

	write_status running restart
	"$INIT" restart >/dev/null 2>&1 || :
	if ! wait_running 15; then
		rollback
		fail not_running verify
	fi
	i=0
	while [ "$i" -lt 5 ] && ! process_running; do
		sleep 1
		i=$((i + 1))
	done
	if ! process_running; then
		rollback
		fail nfqws_not_running verify
	fi

	if [ "$PRESET" != "empty" ]; then
		if ! grep -q -- "comment=Strategy__${PRESET}" "$OPT" 2>/dev/null; then
			rollback
			fail config_mismatch verify
		fi
	fi

	ROLLBACK_NEEDED=0
	FINISHED=1
	write_status ok done
	printf '{"ok":true,"preset":"%s"}\n' "$PRESET"
	exit 0
	;;
restore)
	[ -f "$BACKUP_DIR/original.conf" ] && [ -f "$BACKUP_DIR/original.opt" ] || fail restore_missing restore
	write_status running restore
	cp "$BACKUP_DIR/original.conf" "$CFG" 2>/dev/null || fail restore_failed restore
	cp "$BACKUP_DIR/original.opt" "$OPT" 2>/dev/null || fail restore_failed restore
	chmod 644 "$CFG" "$OPT" 2>/dev/null || :
	"$INIT" restart >/dev/null 2>&1 || :
	if ! wait_running 15; then
		fail restore_failed restore
	fi
	i=0
	while [ "$i" -lt 5 ] && ! process_running; do
		sleep 1
		i=$((i + 1))
	done
	if ! process_running; then
		fail nfqws_not_running restore
	fi
	FINISHED=1
	write_status ok done
	echo '{"ok":true,"restored":true}'
	exit 0
	;;
*)
	fail invalid_mode prepare
	;;
esac
