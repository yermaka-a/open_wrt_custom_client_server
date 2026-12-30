# Преобразует массив Xray-конфигов из подписки в стандартные VLESS-ссылки.
# finalmask не выражается в vless:// и для sing-box/Podkop не используется:
# такие outbound'ы пропускаются и считаются в finalmask_skipped.
#
# Xray-отпечатки uTLS (например, hellofirefox_120) sing-box не поддерживает:
# проверка конфигурации падает с "unknown uTLS fingerprint". Поэтому отпечаток
# нормализуется к одному из поддерживаемых значений sing-box 1.13.x.

def supported_fp:
  . == "chrome" or . == "firefox" or . == "edge" or . == "safari" or
  . == "360" or . == "qq" or . == "ios" or . == "android" or
  . == "random" or . == "randomized";

def norm_fp:
  if . == null or . == "" then "firefox"
  elif supported_fp then .
  elif contains("firefox") then "firefox"
  elif contains("chrome") then "chrome"
  elif contains("safari") then "safari"
  elif contains("ios") then "ios"
  elif contains("android") then "android"
  elif contains("edge") then "edge"
  elif contains("qq") then "qq"
  elif contains("360") then "360"
  elif contains("random") then "randomized"
  else "firefox"
  end;

[ .[] as $cfg |
  ($cfg.remarks // "profile") as $profile |
  ($cfg.outbounds // [])[] |
  select(.protocol == "vless") |
  select((.streamSettings.finalmask // null) == null) |
  . as $o |
  ($o.settings.vnext[0] // {}) as $v |
  ($v.users[0] // {}) as $u |
  ($o.streamSettings // {}) as $ss |
  ($ss.realitySettings // {}) as $rs |
  ($rs.fingerprint // "" | norm_fp) as $fp |
  select(($v.address // "") != "" and ($v.port // null) != null and ($u.id // "") != "") |
  {
    profile: $profile,
    tag: ($o.tag // "node"),
    label: ($profile + " · " + ($o.tag // "node")),
    key: ([
      $v.address, ($v.port | tostring), $u.id, ($u.flow // ""),
      ($ss.network // ""), ($ss.security // ""),
      ($rs.publicKey // ""), ($rs.serverName // ""), ($rs.shortId // "")
    ] | join("|")),
    fingerprint: $fp,
    link: (
      "vless://" + ($u.id | tostring) + "@" + ($v.address | tostring) + ":" + ($v.port | tostring) +
      "?type=" + (($ss.network // "tcp") | tostring) +
      "&security=" + (($ss.security // "none") | tostring) +
      (if (($rs.publicKey // "") != "") then "&pbk=" + ($rs.publicKey | @uri) else "" end) +
      "&fp=" + ($fp | @uri) +
      (if (($rs.serverName // "") != "") then "&sni=" + ($rs.serverName | @uri) else "" end) +
      (if (($rs.shortId // "") != "") then "&sid=" + ($rs.shortId | @uri) else "" end) +
      (if (($rs.spiderX // "") != "") then "&spx=" + ($rs.spiderX | @uri) else "" end) +
      (if (($u.flow // "") != "") then "&flow=" + ($u.flow | @uri) else "" end) +
      "&encryption=" + (($u.encryption // "none") | tostring | @uri) +
      "#" + (($profile + " · " + ($o.tag // "node")) | @uri)
    ),
    # Минимальный outbound в том виде, в каком его строит Podkop. Используется
    # helper'ом только для dry-run проверки `sing-box check` до применения.
    singbox: (
      {
        type: "vless",
        tag: "check",
        server: ($v.address | tostring),
        server_port: ($v.port | tonumber),
        uuid: ($u.id | tostring)
      }
      + (if (($u.flow // "") != "") then { flow: $u.flow } else {} end)
      + {
        tls: (
          { enabled: true }
          + (if (($rs.serverName // "") != "") then { server_name: $rs.serverName } else {} end)
          + { utls: { enabled: true, fingerprint: $fp } }
          + (if (($rs.publicKey // "") != "") then {
            reality: {
              enabled: true,
              public_key: $rs.publicKey,
              short_id: ($rs.shortId // "")
            }
          } else {} end)
        )
      }
    )
  }
] as $items |
($items | group_by(.key) | map(
  (map(select((.profile | contains("Автовыбор")) | not)) | .[0]) // .[0]
)) as $uniq |
{
  nodes: ($uniq | map({ profile, tag, label })),
  links: ($uniq | map(.link)),
  singbox: ($uniq | to_entries | map(.value.singbox + { tag: ("check-" + ((.key + 1) | tostring)) })),
  candidate_count: ($items | length),
  finalmask_skipped: ([.[] | .outbounds[] | select(.protocol == "vless" and (.streamSettings.finalmask != null))] | length)
}
