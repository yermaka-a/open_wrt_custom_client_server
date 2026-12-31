{%
'use strict';

import * as fs from 'fs';
import * as ubus from 'ubus';
import * as uci from 'uci';

const API_VERSION = '0.3.0';
const TOKEN_FILE = '/etc/ucode-dashboard/token';
const WRITE_TOKEN_FILE = '/etc/ucode-dashboard/write_token';
const ACTION_STATE_DIR = '/tmp/ucode-dashboard';
const ACTION_PENDING_DIR = '/tmp/ucode-dashboard/pending';
const ACTION_OTP_TTL = 120;
const ACTION_OTP_MAX_ATTEMPTS = 5;
const ACTION_OTP_RATE_SECONDS = 10;
const PODKOP_STATE_FILE = '/etc/ucode-dashboard/podkop-state.json';
const PODKOP_SUB_FILE = '/etc/ucode-dashboard/podkop-subscription';
const PODKOP_SAFE_MARKER = '/etc/ucode-dashboard/podkop-update-safe';
const PODKOP_UPDATE_STATUS_FILE = '/tmp/ucode-dashboard/podkop-update.json';
const ZAPRET_SAFE_MARKER = '/etc/ucode-dashboard/zapret-apply-safe';
const ZAPRET_APPLY_STATUS_FILE = '/tmp/ucode-dashboard/zapret-apply.json';
const ZAPRET_BACKUP_DIR = '/etc/ucode-dashboard/zapret-backup';
const PODKOP_CLASH_PROXIES = '/usr/bin/curl -sS -m 3 http://192.168.1.1:9090/proxies';
const PODKOP_CLASH_GROUP_DELAY = '/usr/bin/curl -sS -m 8 -G http://192.168.1.1:9090/group/main-urltest-out/delay --data-urlencode url=https://www.gstatic.com/generate_204 --data-urlencode timeout=3000';
const ZAPRET_STRATEGIES = [
	{ id: 'empty', label: 'Без обхода', summary: 'Пустая стратегия: nfqws без desync-правил.' },
	{ id: 'v1_by_StressOzz', label: 'v1 · StressOzz', summary: 'fake + multidisorder для TCP/443, fake для UDP/443.' },
	{ id: 'v2_by_StressOzz', label: 'v2 · StressOzz', summary: 'fake + fakeddisorder для TCP/443, fake для UDP/443.' },
	{ id: 'v3_by_StressOzz', label: 'v3 · StressOzz', summary: 'fake + fakeddisorder с доп. параметрами, fake для UDP/443.' },
	{ id: 'v4_by_StressOzz', label: 'v4 · StressOzz', summary: 'fake + multisplit и multisplit для TCP/443, fake для UDP/443.' },
	{ id: 'v5_by_StressOzz', label: 'v5 · StressOzz', summary: 'multisplit для Google-хостов, fake + fakeddisorder для остальных.' },
	{ id: 'v6_by_StressOzz', label: 'v6 · StressOzz', summary: 'multisplit, hostfakesplit и fake для QUIC/Discord, доп. TCP-порты.' },
	{ id: 'v7_by_StressOzz', label: 'v7 · StressOzz', summary: 'fake + multisplit для TCP/443, fake для UDP, доп. TCP-порты.' },
	{ id: 'v9_by_StressOzz', label: 'v9 · StressOzz', summary: 'fake + multisplit для Google-хостов, hostfakesplit для остальных.' },
	{ id: 'ALT7_by_Flowseal', label: 'ALT7 · Flowseal', summary: 'multisplit для TCP/443 и 80, fake для QUIC, расширенные порты.' },
	{ id: 'TLS_AUTO_ALT3_by_Flowseal', label: 'TLS_AUTO_ALT3 · Flowseal', summary: 'fake + multisplit с авто-режимом TLS, fake для UDP/443.' }
];

function getv(obj, key) {
	return obj != null ? obj[key] : null;
}

function header(env, name) {
	const want = lc(name);

	if (type(env.headers) == 'object') {
		for (let k, v in env.headers) {
			if (lc(k) == want)
				return v;
		}
	}

	return null;
}

function read_token() {
	let token = fs.readfile(TOKEN_FILE);

	if (!token)
		return null;

	token = trim(token);
	return length(token) >= 16 ? token : null;
}

function authorized(env, token) {
	const auth = header(env, 'Authorization');

	if (auth) {
		const parts = split(trim(auth), /[ \t]+/);

		if (length(parts) >= 2 && lc(parts[0]) == 'bearer' && parts[1] == token)
			return true;
	}

	const key = header(env, 'X-API-Key');
	return key != null && trim(key) == token;
}

function read_number(path) {
	try {
		const data = fs.readfile(path);
		if (!data)
			return null;

		const value = trim(data);
		if (value == '' || !match(value, /^[0-9]+$/))
			return null;

		return +value;
	} catch (e) {
		return null;
	}
}

function read_first_line(path) {
	try {
		const data = fs.readfile(path);
		if (!data)
			return null;

		const lines = split(data, '\n');
		for (let i = 0; i < length(lines); i++) {
			const line = trim(lines[i]);
			if (line != '')
				return line;
		}
	} catch (e) {
	}

	return null;
}

function read_meminfo_detail() {
	const detail = {
		slab: null,
		sreclaimable: null,
		sunreclaim: null,
		kernel_stack: null,
		page_tables: null,
		committed_as: null,
		swap_total: null,
		swap_free: null
	};

	const data = fs.readfile('/proc/meminfo');
	if (!data)
		return detail;

	const lines = split(data, '\n');
	for (let i = 0; i < length(lines); i++) {
		const m = match(lines[i], /^([A-Za-z_()]+):[ \t]+([0-9]+)[ \t]+kB/);
		if (!m)
			continue;

		const key = m[1];
		const value = (+m[2]) * 1024;

		if (key == 'Slab')
			detail.slab = value;
		else if (key == 'SReclaimable')
			detail.sreclaimable = value;
		else if (key == 'SUnreclaim')
			detail.sunreclaim = value;
		else if (key == 'KernelStack')
			detail.kernel_stack = value;
		else if (key == 'PageTables')
			detail.page_tables = value;
		else if (key == 'Committed_AS')
			detail.committed_as = value;
		else if (key == 'SwapTotal')
			detail.swap_total = value;
		else if (key == 'SwapFree')
			detail.swap_free = value;
	}

	return detail;
}

function read_flash() {
	const base = '/sys/class/ubi/ubi0';
	const total = read_number(base + '/total_eraseblocks');
	if (total == null)
		return null;

	const flash = {
		device: 'ubi0',
		total_eraseblocks: total,
		bad_peb_count: read_number(base + '/bad_peb_count'),
		max_erase_count: read_number(base + '/max_ec'),
		eraseblock_size: read_number(base + '/eraseblock_size'),
		rootfs_data_bytes: null
	};

	let entries = [];
	try {
		entries = fs.lsdir('/sys/class/ubi');
	} catch (e) {
		entries = [];
	}

	for (let i = 0; i < length(entries); i++) {
		const entry = entries[i];
		if (!match(entry, /^ubi0_[0-9]+$/))
			continue;

		const name = read_first_line('/sys/class/ubi/' + entry + '/name');
		if (name == 'rootfs_data') {
			flash.rootfs_data_bytes = read_number('/sys/class/ubi/' + entry + '/data_bytes');
			break;
		}
	}

	return flash;
}

function top_processes(limit) {
	let list = [];
	let ids = [];

	try {
		ids = fs.lsdir('/proc');
	} catch (e) {
		return list;
	}

	for (let i = 0; i < length(ids); i++) {
		const id = ids[i];
		if (!match(id, /^[0-9]+$/))
			continue;

		let comm = null;
		let statm = null;
		try {
			comm = fs.readfile('/proc/' + id + '/comm');
			statm = fs.readfile('/proc/' + id + '/statm');
		} catch (e) {
			continue;
		}
		if (!comm || !statm)
			continue;

		// statm: size resident shared text lib data dt, в страницах по 4 КиБ.
		const name = trim(comm);
		const fields = split(trim(statm), /[ \t]+/);
		if (name == '' || length(fields) < 2)
			continue;

		const pages = +fields[1];
		if (!(pages > 0))
			continue;

		list[length(list)] = { pid: +id, name: name, rss_kb: pages * 4 };
	}

	sort(list, (a, b) => b.rss_kb - a.rss_kb);

	let top = [];
	for (let i = 0; i < length(list) && i < limit; i++)
		top[length(top)] = list[i];

	return top;
}

function respond(status, body) {
	uhttpd.send('Status: ' + status + '\r\n');
	uhttpd.send('Content-Type: application/json; charset=utf-8\r\n');
	uhttpd.send('Cache-Control: no-store\r\n');
	uhttpd.send('X-Content-Type-Options: nosniff\r\n');
	uhttpd.send('Connection: close\r\n\r\n');
	uhttpd.send(sprintf('%J\n', body));
	uhttpd.flush();
}

function error_body(code) {
	return { ok: false, error: code, api_version: API_VERSION };
}

function call(bus, object, method, args) {
	try {
		return bus.call(object, method, args);
	} catch (e) {
		return null;
	}
}

function read_leases() {
	let leases = {};
	let data = fs.readfile('/tmp/dhcp.leases');

	if (!data)
		return leases;

	const lines = split(data, '\n');

	for (let i = 0; i < length(lines); i++) {
		const line = trim(lines[i]);
		if (line == '')
			continue;

		const f = split(line, /[ \t]+/);
		if (length(f) < 4)
			continue;

		const hostname = f[3] == '*' ? null : f[3];
		leases[lc(f[1])] = {
			ip: f[2],
			hostname: hostname,
			lease_expires: +f[0]
		};
	}

	return leases;
}

function handshake_age(text) {
	if (match(text, /^now/))
		return 0;

	let total = 0;
	const parts = split(text, ', ');

	for (let i = 0; i < length(parts); i++) {
		const m = match(parts[i], /^([0-9]+)[ \t]+([a-z]+)/);
		if (!m)
			continue;

		const n = +m[1];
		const unit = m[2];

		if (match(unit, /^year/))
			total += n * 31536000;
		else if (match(unit, /^week/))
			total += n * 604800;
		else if (match(unit, /^day/))
			total += n * 86400;
		else if (match(unit, /^hour/))
			total += n * 3600;
		else if (match(unit, /^minute/))
			total += n * 60;
		else if (match(unit, /^second/))
			total += n;
	}

	return total;
}

function to_bytes(value, unit) {
	const u = lc(unit);
	let mult = 1.0;

	if (u == 'kib') mult = 1024.0;
	else if (u == 'mib') mult = 1048576.0;
	else if (u == 'gib') mult = 1073741824.0;
	else if (u == 'tib') mult = 1099511627776.0;
	else if (u == 'kb') mult = 1000.0;
	else if (u == 'mb') mult = 1000000.0;
	else if (u == 'gb') mult = 1000000000.0;

	return (+value) * mult;
}

function peer_names() {
	let names = {};

	try {
		const cursor = uci.cursor();

		cursor.foreach('network', 'amneziawg_awg0', function(section) {
			if (section.public_key && section.description)
				names[section.public_key] = section.description;
		});
	} catch (e) {
	}

	return names;
}

function collect_awg() {
	let peers = [];
	let listen_port = null;
	let names = peer_names();
	let p;
	let out = '';
	let chunk;

	try {
		// В этой сборке ucode fs.popen() принимает строку, а не argv-массив.
		// Команда фиксированная, без внешних данных.
		p = fs.popen('/usr/bin/awg show', 'r');
		if (!p)
			return { listen_port: null, peers: [] };

		while ((chunk = p.read(4096)) != null && chunk != '')
			out += chunk;

		p.close();
	} catch (e) {
		return { listen_port: null, peers: [] };
	}

	const lines = split(out, '\n');
	let current = null;

	for (let i = 0; i < length(lines); i++) {
		const line = lines[i];

		if (match(line, /^[ \t]*listening port:[ \t]+[0-9]+/)) {
			const m = match(line, /listening port:[ \t]+([0-9]+)/);
			if (m)
				listen_port = +m[1];
		}
		else if (match(line, /^peer:[ \t]+/)) {
			if (current)
				peers[length(peers)] = current;

			const key = trim(replace(line, /^peer:[ \t]+/, ''));
			current = {
				name: names[key] ? names[key] : null,
				allowed_ips: [],
				latest_handshake_s: null,
				rx_bytes: null,
				tx_bytes: null
			};
		}
		else if (current && match(line, /^[ \t]+allowed ips:[ \t]+/)) {
			const raw = trim(replace(line, /^[ \t]+allowed ips:[ \t]+/, ''));
			const items = split(raw, ', ');

			for (let j = 0; j < length(items); j++)
				current.allowed_ips[length(current.allowed_ips)] = trim(items[j]);
		}
		else if (current && match(line, /^[ \t]+latest handshake:[ \t]+/)) {
			const raw = trim(replace(line, /^[ \t]+latest handshake:[ \t]+/, ''));
			current.latest_handshake_s = handshake_age(raw);
		}
		else if (current && match(line, /^[ \t]+transfer:[ \t]+/)) {
			const raw = trim(replace(line, /^[ \t]+transfer:[ \t]+/, ''));
			const parts = split(raw, ', ');

			for (let j = 0; j < length(parts); j++) {
				const f = split(parts[j], /[ \t]+/);
				if (length(f) < 3)
					continue;

				if (f[2] == 'received')
					current.rx_bytes = to_bytes(f[0], f[1]);
				else if (f[2] == 'sent')
					current.tx_bytes = to_bytes(f[0], f[1]);
			}
		}
	}

	if (current)
		peers[length(peers)] = current;

	for (let i = 0; i < length(peers); i++) {
		if (!peers[i].name)
			peers[i].name = 'peer-' + (i + 1);
	}

	return { listen_port: listen_port, peers: peers };
}

function collect_network() {
	let result = {};
	let data = fs.readfile('/proc/net/dev');

	if (!data)
		return result;

	const lines = split(data, '\n');

	for (let i = 2; i < length(lines); i++) {
		const line = trim(lines[i]);
		if (line == '')
			continue;

		const colon = index(line, ':');
		if (colon < 0)
			continue;

		const name = trim(substr(line, 0, colon));
		if (name == 'lo')
			continue;

		const f = split(trim(substr(line, colon + 1)), /[ \t]+/);
		if (length(f) < 10)
			continue;

		result[name] = {
			rx_bytes: +f[0],
			rx_packets: +f[1],
			rx_errors: +f[2],
			rx_dropped: +f[3],
			tx_bytes: +f[8],
			tx_packets: +f[9],
			tx_errors: +f[10],
			tx_dropped: +f[11]
		};
	}

	return result;
}

function collect_wifi(bus) {
	let radios = [];
	let clients = [];
	const leases = read_leases();
	const devs = call(bus, 'iwinfo', 'devices', {});
	const names = devs && type(devs.devices) == 'array' ? devs.devices : [];

	for (let i = 0; i < length(names); i++) {
		const dev = names[i];
		const info = call(bus, 'iwinfo', 'info', { device: dev });
		if (!info)
			continue;

		const assoc = call(bus, 'iwinfo', 'assoclist', { device: dev });
		const results = assoc && type(assoc.results) == 'array' ? assoc.results : [];
		const survey = call(bus, 'iwinfo', 'survey', { device: dev });
		let channel_busy_pct = null;

		if (survey && type(survey.results) == 'array') {
			for (let j = 0; j < length(survey.results); j++) {
				const s = survey.results[j];
				if (s.mhz == info.frequency && s.active_time > 0) {
					let pct = (s.busy_time * 100.0) / s.active_time;
					if (pct < 0) pct = 0;
					if (pct > 100) pct = 100;
					channel_busy_pct = pct;
				}
			}
		}

		let band = null;
		if (info.frequency) {
			if (info.frequency < 3000)
				band = '2.4GHz';
			else if (info.frequency < 5925)
				band = '5GHz';
			else
				band = '6GHz';
		}

		radios[length(radios)] = {
			device: dev,
			phy: info.phy,
			ssid: info.ssid,
			bssid: info.bssid,
			mode: info.mode,
			channel: info.channel,
			frequency: info.frequency,
			band: band,
			htmode: info.htmode,
			hwmode: info.hwmode,
			txpower: info.txpower,
			country: info.country,
			quality: info.quality,
			quality_max: info.quality_max,
			signal: info.signal,
			noise: info.noise,
			// iwinfo отдаёт скорость в кбит/с; API по контракту — в бит/с.
			bitrate: info.bitrate != null ? info.bitrate * 1000 : null,
			encryption: info.encryption,
			clients: length(results),
			channel_busy_pct: channel_busy_pct
		};

		for (let j = 0; j < length(results); j++) {
			const r = results[j];
			const mac = lc(r.mac);
			const lease = leases[mac] ? leases[mac] : null;
			const rx = r.rx ? r.rx : {};
			const tx = r.tx ? r.tx : {};

			clients[length(clients)] = {
				mac: r.mac,
				iface: dev,
				band: band,
				ip: lease ? lease.ip : null,
				hostname: lease ? lease.hostname : null,
				lease_expires: lease ? lease.lease_expires : null,
				signal: r.signal,
				signal_avg: r.signal_avg,
				noise: r.noise,
				connected_time: r.connected_time,
				inactive: r.inactive,
				rx_rate: rx.rate != null ? rx.rate * 1000 : null,
				tx_rate: tx.rate != null ? tx.rate * 1000 : null,
				rx_bytes: rx.bytes,
				tx_bytes: tx.bytes,
				rx_packets: rx.packets,
				tx_packets: tx.packets,
				tx_failed: tx.failed,
				tx_retries: tx.retries
			};
		}
	}

	return { radios: radios, clients: clients };
}

function collect_health(bus) {
	const sysinfo = call(bus, 'system', 'info', {});
	const wan = call(bus, 'network.interface.wan', 'status', {});

	return {
		ok: true,
		api_version: API_VERSION,
		ts: time(),
		uptime: sysinfo ? sysinfo.uptime : null,
		wan_up: wan ? wan.up : null
	};
}

function collect_overview(bus) {
	const board = call(bus, 'system', 'board', {});
	const sysinfo = call(bus, 'system', 'info', {});
	const wan = call(bus, 'network.interface.wan', 'status', {});
	const awg_status = call(bus, 'network.interface.awg0', 'status', {});
	const wifi = collect_wifi(bus);
	const awg = collect_awg();

	const system = {};
	if (board) {
		system.model = board.model;
		system.board = board.board_name;
		system.hostname = board.hostname;
		system.kernel = board.kernel;

		if (board.release) {
			system.release = board.release.version;
			system.revision = board.release.revision;
		}
	}

	if (sysinfo)
		system.uptime = sysinfo.uptime;

	system.load = [null, null, null];
	const loadavg = fs.readfile('/proc/loadavg');
	if (loadavg) {
		const f = split(trim(loadavg), /[ \t]+/);
		if (length(f) >= 3)
			system.load = [+f[0], +f[1], +f[2]];
	}

	const resources = { memory: null, storage: null, temp_c: null, flash: null };
	if (sysinfo) {
		resources.memory = sysinfo.memory;

		if (resources.memory) {
			const detail = read_meminfo_detail();
			resources.memory.slab = detail.slab;
			resources.memory.sreclaimable = detail.sreclaimable;
			resources.memory.sunreclaim = detail.sunreclaim;
			resources.memory.kernel_stack = detail.kernel_stack;
			resources.memory.page_tables = detail.page_tables;
			resources.memory.committed_as = detail.committed_as;
			resources.memory.swap_total = detail.swap_total;
			resources.memory.swap_free = detail.swap_free;
		}

		const root = sysinfo.root ? sysinfo.root : {};
		const tmp = sysinfo.tmp ? sysinfo.tmp : {};
		resources.storage = {
			root_total: root.total,
			root_used: root.used,
			root_free: root.free,
			tmp_total: tmp.total,
			tmp_used: tmp.used,
			tmp_free: tmp.free
		};
	}

	const traw = fs.readfile('/sys/class/thermal/thermal_zone0/temp');
	if (traw)
		resources.temp_c = (+trim(traw)) / 1000.0;

	resources.flash = read_flash();

	const wan_info = { up: false };
	if (wan) {
		wan_info.up = wan.up ? true : false;
		wan_info.proto = wan.proto;
		wan_info.uptime = wan.uptime;
		wan_info.device = wan.l3_device ? wan.l3_device : wan.device;

		if (type(wan['ipv4-address']) == 'array' && length(wan['ipv4-address']) > 0) {
			wan_info.ipv4 = wan['ipv4-address'][0].address;
			wan_info.prefix = wan['ipv4-address'][0].mask;
		}
		else {
			wan_info.ipv4 = null;
			wan_info.prefix = null;
		}

		wan_info.gateway = null;
		if (type(wan.route) == 'array') {
			for (let i = 0; i < length(wan.route); i++) {
				if (wan.route[i].target == '0.0.0.0' && wan.route[i].mask == 0)
					wan_info.gateway = wan.route[i].nexthop;
			}
		}

		wan_info.dns = type(wan['dns-server']) == 'array' ? wan['dns-server'] : [];
	}

	return {
		ts: time(),
		api_version: API_VERSION,
		system: system,
		resources: resources,
		wan: wan_info,
		wifi: wifi.radios,
		clients: wifi.clients,
		processes: top_processes(12),
		awg: {
			iface: 'awg0',
			up: awg_status ? awg_status.up : null,
			listen_port: awg.listen_port,
			peers: awg.peers
		},
		network: collect_network()
	};
}

function read_write_token() {
	let token = fs.readfile(WRITE_TOKEN_FILE);

	if (!token)
		return null;

	token = trim(token);
	return length(token) >= 16 ? token : null;
}

function authorized_write(env, token) {
	const key = header(env, 'X-Write-Key');
	return key != null && trim(key) == token;
}

function state_dirs_ready() {
	try {
		fs.mkdir(ACTION_STATE_DIR, 448);
	} catch (e) {
	}
	try {
		fs.mkdir(ACTION_PENDING_DIR, 448);
	} catch (e) {
	}
}

function random_uuid() {
	try {
		const data = fs.readfile('/proc/sys/kernel/random/uuid');
		if (data)
			return trim(data);
	} catch (e) {
	}
	return null;
}

function make_otp(seed) {
	const hex = replace(seed, /-/g, '');
	const value = int(substr(hex, 0, 8), 16) % 1000000;
	return sprintf('%06d', value);
}

function action_validate(action, target, arg) {
	if (action == 'client_kick') {
		if (!match(target, /^[A-Za-z0-9_.-]{1,32}$/))
			return 'invalid_target';
		if (!match(arg, /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/))
			return 'invalid_arg';
		return null;
	}

	if (action == 'service_restart') {
		if (target != 'dnsmasq' && target != 'firewall' && target != 'odhcpd')
			return 'invalid_target';
		return null;
	}

	if (action == 'wifi_radio_restart') {
		if (!match(target, /^radio[0-9]{1,2}$/))
			return 'invalid_target';
		return null;
	}

	if (action == 'podkop_update') {
		// file_nonempty объявлена ниже по файлу; в ucode функции не поднимаются,
		// поэтому проверяем маркер напрямую через fs.
		let safe = false;
		try {
			const st = fs.stat(PODKOP_SAFE_MARKER);
			safe = st != null && st.size > 0;
		} catch (e) {
		}
		if (!safe)
			return 'action_disabled';
		if (target != '') {
			if (length(target) > 2048 || !match(target, /^https:\/\/[!-~]+$/))
				return 'invalid_target';
		}
		return null;
	}

	if (action == 'podkop_select') {
		if (target == 'auto' || match(target, /^main-[0-9]{1,3}-out$/))
			return null;
		return 'invalid_target';
	}

	if (action == 'zapret_apply') {
		let safe = false;
		try {
			const st = fs.stat(ZAPRET_SAFE_MARKER);
			safe = st != null && st.size > 0;
		} catch (e) {
		}
		if (!safe)
			return 'action_disabled';
		let found = false;
		for (let i = 0; i < length(ZAPRET_STRATEGIES); i++) {
			if (ZAPRET_STRATEGIES[i].id == target) {
				found = true;
				break;
			}
		}
		if (!found)
			return 'invalid_target';
		return null;
	}

	if (action == 'zapret_restore') {
		let safe = false;
		try {
			const st = fs.stat(ZAPRET_SAFE_MARKER);
			safe = st != null && st.size > 0;
		} catch (e) {
		}
		if (!safe)
			return 'action_disabled';
		if (target != '')
			return 'invalid_target';
		return null;
	}

	if (action == 'wan_reconnect' || action == 'reboot')
		return null;

	return 'unknown_action';
}

function action_is_heavy(action) {
	return action != 'client_kick' && action != 'podkop_select';
}

function action_label(action, target, arg) {
	if (action == 'reboot')
		return 'перезагрузка роутера';
	if (action == 'wan_reconnect')
		return 'переподключение WAN';
	if (action == 'service_restart')
		return 'перезапуск сервиса ' + target;
	if (action == 'wifi_radio_restart')
		return 'перезапуск Wi-Fi радио ' + target;
	if (action == 'client_kick')
		return 'отключение Wi-Fi клиента ' + arg;
	if (action == 'podkop_update')
		return 'обновление подписки Podkop';
	if (action == 'podkop_select')
		return 'переключение сервера Podkop ' + (target == 'auto' ? 'на автовыбор' : target);
	if (action == 'zapret_apply')
		return 'применение стратегии Zapret ' + target;
	if (action == 'zapret_restore')
		return 'возврат исходной стратегии Zapret';
	return action;
}

function short_sleep() {
	try {
		const p = fs.popen('/bin/sleep 1', 'r');
		if (p) {
			p.read(16);
			p.close();
		}
	} catch (e) {
	}
}

function file_nonempty(path) {
	try {
		const st = fs.stat(path);
		return st != null && st.size > 0;
	} catch (e) {
		return false;
	}
}

function read_file_json(path) {
	try {
		const data = fs.readfile(path);
		if (!data)
			return null;
		return json(data);
	} catch (e) {
		return null;
	}
}

function run_command(cmd) {
	try {
		const p = fs.popen(cmd, 'r');
		if (!p)
			return null;

		let out = '';
		let chunk;
		while ((chunk = p.read(4096)) != null && chunk != '')
			out += chunk;

		const rc = p.close();
		return rc == 0 ? out : null;
	} catch (e) {
		return null;
	}
}

function command_json(cmd) {
	const out = run_command(cmd);
	if (out == null)
		return null;
	try {
		return json(out);
	} catch (e) {
		return null;
	}
}

function hex_nibble(c) {
	const o = ord(lc(c));
	if (o >= 48 && o <= 57)
		return o - 48;
	if (o >= 97 && o <= 102)
		return o - 87;
	return -1;
}

function uri_decode_utf8(s) {
	let out = '';
	let i = 0;
	const n = length(s);
	while (i < n) {
		const c = substr(s, i, 1);
		if (c == '+') {
			out += ' ';
			i++;
		} else if (c == '%' && i + 2 < n) {
			const hi = hex_nibble(substr(s, i + 1, 1));
			const lo = hex_nibble(substr(s, i + 2, 1));
			if (hi >= 0 && lo >= 0) {
				out += chr(hi * 16 + lo);
				i += 3;
			} else {
				out += c;
				i++;
			}
		} else {
			out += c;
			i++;
		}
	}
	return out;
}

function link_label(link) {
	const m = match(link, /#(.*)$/);
	if (m == null || m[1] == null)
		return '';
	return trim(uri_decode_utf8(m[1]));
}

function collect_podkop(delays, tested) {
	const state = read_file_json(PODKOP_STATE_FILE);
	const clash = command_json(PODKOP_CLASH_PROXIES);
	const proxies = clash && type(clash.proxies) == 'object' ? clash.proxies : {};
	const group = getv(proxies, 'main-urltest-out');
	const selector = getv(proxies, 'main-out');
	const selectorNow = selector ? getv(selector, 'now') : null;
	const groupNow = group ? getv(group, 'now') : null;
	const manual = selectorNow != null && selectorNow != 'main-urltest-out';
	const selected = manual ? selectorNow : groupNow;

	const stateNodes = state && type(state.nodes) == 'array' ? state.nodes : [];
	const rawLinks = run_command('/sbin/uci -q get podkop.main.urltest_proxy_links');
	const uciOk = rawLinks != null;
	let links = [];
	if (uciOk) {
		const parts = split(trim(rawLinks), /[ \t\r\n]+/);
		for (let i = 0; i < length(parts); i++) {
			if (match(parts[i], /^[a-z0-9+.-]+:\/\//))
				links[length(links)] = parts[i];
		}
	}

	// state хранит метки последнего обновления подписки. Используем их, только
	// если состав ссылок совпадает; иначе список и метки берём из текущих ссылок.
	let stateMatches = false;
	if (length(links) > 0 && length(stateNodes) == length(links)) {
		stateMatches = true;
		for (let i = 0; i < length(links); i++) {
			const frag = link_label(links[i]);
			const sl = stateNodes[i] && stateNodes[i].label ? stateNodes[i].label : '';
			if (frag != '' && frag != sl) {
				stateMatches = false;
				break;
			}
		}
	}

	let nodes = [];
	let count = 0;

	if (length(links) > 0) {
		for (let i = 0; i < length(links); i++) {
			const tag = 'main-' + (i + 1) + '-out';
			let delay = null;

			if (delays != null) {
				const rawDelay = getv(delays, tag);
				if (rawDelay != null && +rawDelay > 0)
					delay = +rawDelay;
			} else {
				const proxy = getv(proxies, tag);
				if (proxy && type(proxy.history) == 'array' && length(proxy.history) > 0) {
					const last = proxy.history[length(proxy.history) - 1];
					if (last && last.delay != null && +last.delay > 0)
						delay = +last.delay;
				}
			}

			let label = '';
			let profile = null;
			let component = null;
			if (stateMatches && i < length(stateNodes) && stateNodes[i]) {
				const sn = stateNodes[i];
				label = sn.label ? sn.label : '';
				profile = sn.profile ? sn.profile : null;
				component = sn.tag ? sn.tag : null;
			}
			if (label == '') {
				label = link_label(links[i]);
				const sep = index(label, ' · ');
				if (sep >= 0) {
					profile = substr(label, 0, sep);
					component = substr(label, sep + 3);
				}
			}
			if (label == '')
				label = 'Узел ' + (i + 1);

			nodes[length(nodes)] = {
				tag: tag,
				label: label,
				profile: profile,
				component: component,
				delay_ms: delay,
				selected: selected == tag
			};
		}
		count = length(links);
	} else if (!uciOk && length(stateNodes) > 0) {
		// UCI недоступен — используем сохранённые метки как запасной вариант.
		stateMatches = true;
		for (let i = 0; i < length(stateNodes); i++) {
			const info = stateNodes[i];
			const tag = 'main-' + (i + 1) + '-out';
			let delay = null;

			if (delays != null) {
				const rawDelay = getv(delays, tag);
				if (rawDelay != null && +rawDelay > 0)
					delay = +rawDelay;
			} else {
				const proxy = getv(proxies, tag);
				if (proxy && type(proxy.history) == 'array' && length(proxy.history) > 0) {
					const last = proxy.history[length(proxy.history) - 1];
					if (last && last.delay != null && +last.delay > 0)
						delay = +last.delay;
				}
			}

			nodes[length(nodes)] = {
				tag: tag,
				label: info.label ? info.label : ('Узел ' + (i + 1)),
				profile: info.profile ? info.profile : null,
				component: info.tag ? info.tag : null,
				delay_ms: delay,
				selected: selected == tag
			};
		}
		count = length(stateNodes);
	}

	const upd = read_file_json(PODKOP_UPDATE_STATUS_FILE);
	let updating = false;
	let updatePhase = null;
	let updateError = null;
	if (upd != null) {
		const started = upd.started_at != null ? +upd.started_at : 0;
		if (upd.state == 'running' && time() - started <= 180) {
			updating = true;
			updatePhase = upd.phase != null ? upd.phase : null;
		} else if (upd.state == 'running') {
			updateError = 'timeout';
		} else if (upd.state == 'error') {
			updateError = upd.error != null ? upd.error : 'unknown';
		}
	}

	return {
		ok: true,
		api_version: API_VERSION,
		subscription: {
			configured: file_nonempty(PODKOP_SUB_FILE),
			update_supported: file_nonempty(PODKOP_SAFE_MARKER),
			updating: updating,
			update_phase: updatePhase,
			update_error: updateError,
			updated_at: state && state.updated_at != null ? +state.updated_at : null,
			count: count,
			candidate_count: stateMatches && state && state.candidate_count != null ? +state.candidate_count : null,
			finalmask_skipped: stateMatches && state && state.finalmask_skipped != null ? +state.finalmask_skipped : null,
			state_matches: stateMatches
		},
		selected: selected,
		mode: manual ? 'manual' : 'auto',
		auto_selected: groupNow,
		node_count: count,
		nodes: nodes,
		tested: tested ? true : false,
		clash_api: clash != null
	};
}

function collect_podkop_ping() {
	const out = run_command(PODKOP_CLASH_GROUP_DELAY);
	let delays = null;
	if (out != null) {
		try {
			delays = json(out);
		} catch (e) {
			delays = null;
		}
	}
	return collect_podkop(delays, true);
}

function zapret_strategy_id(comment) {
	if (!comment)
		return null;

	let c = comment;
	if (match(c, /^Strategy__/))
		c = substr(c, 10);

	for (let i = 0; i < length(ZAPRET_STRATEGIES); i++) {
		if (ZAPRET_STRATEGIES[i].id == c)
			return c;
	}
	return null;
}

function collect_zapret() {
	let mode = null;
	let nfqwsEnable = null;
	let portsTcp = null;
	let portsUdp = null;
	let fwtype = null;
	let flowoffload = null;
	let opt = null;

	try {
		const cursor = uci.cursor();
		mode = cursor.get('zapret', 'config', 'MODE_FILTER');
		nfqwsEnable = cursor.get('zapret', 'config', 'NFQWS_ENABLE');
		portsTcp = cursor.get('zapret', 'config', 'NFQWS_PORTS_TCP');
		portsUdp = cursor.get('zapret', 'config', 'NFQWS_PORTS_UDP');
		fwtype = cursor.get('zapret', 'config', 'FWTYPE');
		flowoffload = cursor.get('zapret', 'config', 'FLOWOFFLOAD');
		opt = cursor.get('zapret', 'config', 'NFQWS_OPT');
	} catch (e) {
	}

	let comment = null;
	if (opt != null) {
		const m = match(opt, /--comment=([^ \t\r\n]+)/);
		if (m != null)
			comment = m[1];
	}

	const status = run_command('/etc/init.d/zapret status 2>/dev/null');
	const psOut = run_command('/bin/ps w 2>/dev/null');
	const nfqwsRunning = psOut != null && match(psOut, /\/nfq\/nfqws/) != null;
	const enabled = run_command('/etc/init.d/zapret enabled 2>/dev/null') != null;

	let activeStrategy = zapret_strategy_id(comment);
	if (activeStrategy == null && (opt == null || trim(opt) == ''))
		activeStrategy = 'empty';

	const applyStatus = read_file_json(ZAPRET_APPLY_STATUS_FILE);
	let applying = false;
	let applyPhase = null;
	let applyError = null;
	if (applyStatus != null) {
		const started = applyStatus.started_at != null ? +applyStatus.started_at : 0;
		if (applyStatus.state == 'running' && time() - started <= 180) {
			applying = true;
			applyPhase = applyStatus.phase != null ? applyStatus.phase : null;
		} else if (applyStatus.state == 'running') {
			applyError = 'timeout';
		} else if (applyStatus.state == 'error') {
			applyError = applyStatus.error != null ? applyStatus.error : 'unknown';
		}
	}

	let backupComment = null;
	if (file_nonempty(ZAPRET_BACKUP_DIR + '/original.comment')) {
		try {
			const c = trim(fs.readfile(ZAPRET_BACKUP_DIR + '/original.comment'));
			if (c != '')
				backupComment = c;
		} catch (e) {
		}
	}

	return {
		ok: true,
		api_version: API_VERSION,
		service: {
			running: status != null,
			nfqws_running: nfqwsRunning,
			enabled: enabled
		},
		active: {
			comment: comment,
			strategy: activeStrategy,
			mode_filter: mode,
			nfqws_enable: nfqwsEnable == '1',
			ports_tcp: portsTcp,
			ports_udp: portsUdp,
			fwtype: fwtype,
			flowoffload: flowoffload
		},
		presets: ZAPRET_STRATEGIES,
		applying: applying,
		apply_phase: applyPhase,
		apply_error: applyError,
		backup: {
			available: file_nonempty(ZAPRET_BACKUP_DIR + '/original.conf'),
			comment: backupComment
		},
		apply_supported: file_nonempty(ZAPRET_SAFE_MARKER)
	};
}

function update_podkop(target) {
	let old = null;
	try {
		old = fs.readfile(PODKOP_SUB_FILE);
	} catch (e) {
		old = null;
	}

	if (target != '') {
		try {
			fs.writefile(PODKOP_SUB_FILE, target + '\n');
			fs.chmod(PODKOP_SUB_FILE, 384);
		} catch (e) {
			return false;
		}
	} else if (!file_nonempty(PODKOP_SUB_FILE)) {
		return false;
	}

	state_dirs_ready();
	try {
		fs.writefile(PODKOP_UPDATE_STATUS_FILE, sprintf(
			'{"state":"running","phase":"starting","error":null,"started_at":%d,"finished_at":null}\n',
			time()));
		fs.chmod(PODKOP_UPDATE_STATUS_FILE, 384);
	} catch (e) {
	}

	// Запускаем helper отдельной сессией: таймаут uhttpd не должен прервать
	// применение на середине. Прогресс helper пишет в PODKOP_UPDATE_STATUS_FILE.
	const out = run_command('/usr/bin/setsid /usr/bin/dashboard-podkop.sh update >/dev/null 2>&1 </dev/null &');
	if (out == null) {
		try {
			fs.unlink(PODKOP_UPDATE_STATUS_FILE);
		} catch (e) {
		}
		if (target != '') {
			try {
				if (old != null)
					fs.writefile(PODKOP_SUB_FILE, old);
				else
					fs.unlink(PODKOP_SUB_FILE);
				fs.chmod(PODKOP_SUB_FILE, 384);
			} catch (e) {
			}
		}
		return false;
	}

	return true;
}

function podkop_select(target) {
	const dest = target == 'auto' ? 'main-urltest-out' : target;
	if (dest != 'main-urltest-out') {
		const clash = command_json(PODKOP_CLASH_PROXIES);
		const proxies = clash && type(clash.proxies) == 'object' ? clash.proxies : {};
		if (getv(proxies, dest) == null)
			return false;
	}
	const cmd = "/usr/bin/curl -sS -m 5 -o /dev/null -w '%{http_code}' -X PUT -H 'Content-Type: application/json' -d '{\"name\":\"" + dest + "\"}' http://192.168.1.1:9090/proxies/main-out";
	const out = run_command(cmd);
	return out != null && trim(out) == '204';
}

function action_call(bus, object, method, args) {
	try {
		bus.call(object, method, args);
		return true;
	} catch (e) {
		return false;
	}
}

function execute_action(bus, action, target, arg) {
	if (action == 'client_kick') {
		return action_call(bus, 'hostapd.' + target, 'del_client', {
			addr: arg,
			deauth: true,
			ban_time: 0
		});
	}

	if (action == 'service_restart') {
		return action_call(bus, 'rc', 'init', { name: target, action: 'restart' });
	}

	if (action == 'wan_reconnect') {
		const down = action_call(bus, 'network.interface.wan', 'down', {});
		short_sleep();
		const up = action_call(bus, 'network.interface.wan', 'up', {});
		return down && up;
	}

	if (action == 'wifi_radio_restart') {
		const down = action_call(bus, 'network.wireless', 'down', { device: target });
		short_sleep();
		const up = action_call(bus, 'network.wireless', 'up', { device: target });
		return down && up;
	}

	if (action == 'reboot') {
		return action_call(bus, 'system', 'reboot', {});
	}

	if (action == 'podkop_update') {
		return update_podkop(target);
	}

	if (action == 'podkop_select') {
		return podkop_select(target);
	}

	if (action == 'zapret_apply' || action == 'zapret_restore') {
		state_dirs_ready();
		try {
			fs.writefile(ZAPRET_APPLY_STATUS_FILE, sprintf(
				'{"state":"running","phase":"starting","error":null,"started_at":%d,"finished_at":null}\n',
				time()));
			fs.chmod(ZAPRET_APPLY_STATUS_FILE, 384);
		} catch (e) {
		}
		let cmd;
		if (action == 'zapret_apply')
			cmd = '/usr/bin/setsid /usr/bin/dashboard-zapret.sh apply ' + target + ' >/dev/null 2>&1 </dev/null &';
		else
			cmd = '/usr/bin/setsid /usr/bin/dashboard-zapret.sh restore >/dev/null 2>&1 </dev/null &';
		return run_command(cmd) != null;
	}

	return false;
}

function audit_action(action, target, arg, result, source) {
	try {
		if (action == 'podkop_update') {
			// URL подписки — секрет; не пишем его в аудит.
			target = '';
			arg = '';
		}
		state_dirs_ready();
		const path = ACTION_STATE_DIR + '/audit.log';
		let old = fs.readfile(path);
		if (!old)
			old = '';
		if (length(old) > 16384)
			old = substr(old, length(old) - 8192);

		const t = target ? target : '-';
		const a = arg ? arg : '-';
		const s = source ? source : '-';
		const line = sprintf('%d %s %s %s %s %s\n', time(), action, t, a, result, s);
		fs.writefile(path, old + line);
		fs.chmod(path, 384);
	} catch (e) {
	}
}

function pending_path(id) {
	return ACTION_PENDING_DIR + '/' + id;
}

function pending_id_valid(id) {
	return match(id, /^[0-9a-fA-F-]{36}$/) != null;
}

function pending_load(id) {
	if (!pending_id_valid(id))
		return null;

	let data = null;
	try {
		data = fs.readfile(pending_path(id));
	} catch (e) {
		return null;
	}
	if (!data)
		return null;

	try {
		return json(data);
	} catch (e) {
		return null;
	}
}

function pending_save(id, obj) {
	try {
		fs.writefile(pending_path(id), sprintf('%J', obj));
		fs.chmod(pending_path(id), 384);
		return true;
	} catch (e) {
		return false;
	}
}

function pending_cleanup() {
	let ids = [];
	try {
		ids = fs.lsdir(ACTION_PENDING_DIR);
	} catch (e) {
		return;
	}

	const now = time();
	for (let i = 0; i < length(ids); i++) {
		const obj = pending_load(ids[i]);
		if (obj == null || obj.expires == null || +obj.expires < now) {
			try {
				fs.unlink(pending_path(ids[i]));
			} catch (e) {
			}
		}
	}
}

function pending_store(id, action, target, arg, code, source) {
	state_dirs_ready();
	const obj = {
		action: action,
		target: target,
		arg: arg,
		code: code,
		expires: time() + ACTION_OTP_TTL,
		attempts: 0,
		source: source
	};
	return pending_save(id, obj);
}

function send_telegram_text(message) {
	state_dirs_ready();
	const file = ACTION_STATE_DIR + '/otp-message.txt';

	try {
		fs.writefile(file, message);
		fs.chmod(file, 384);
	} catch (e) {
		return false;
	}

	let rc = -1;
	try {
		const p = fs.popen('/usr/bin/dashboard-telegram.sh < ' + file, 'r');
		if (p) {
			let chunk;
			while ((chunk = p.read(256)) != null && chunk != '')
				;
			rc = p.close();
		}
	} catch (e) {
		rc = -1;
	}

	try {
		fs.unlink(file);
	} catch (e) {
	}

	return rc === 0;
}

function otp_rate_ok() {
	const last = read_number(ACTION_STATE_DIR + '/last-otp');
	if (last != null && time() - last < ACTION_OTP_RATE_SECONDS)
		return false;
	return true;
}

function otp_mark_sent() {
	state_dirs_ready();
	try {
		fs.writefile(ACTION_STATE_DIR + '/last-otp', sprintf('%d', time()));
		fs.chmod(ACTION_STATE_DIR + '/last-otp', 384);
	} catch (e) {
	}
}

function handle_action_confirm(bus, env, sourceText) {
	const idHeader = header(env, 'X-Request-Id');
	const codeHeader = header(env, 'X-Confirm-Code');
	const requestId = idHeader != null ? trim(idHeader) : '';
	const confirmCode = codeHeader != null ? trim(codeHeader) : '';

	if (!pending_id_valid(requestId) || !match(confirmCode, /^[0-9]{6}$/)) {
		respond('400 Bad Request', error_body('invalid_request'));
		return;
	}

	const pending = pending_load(requestId);
	if (pending == null || pending.expires == null || +pending.expires < time()) {
		try {
			fs.unlink(pending_path(requestId));
		} catch (e) {
		}
		respond('410 Gone', error_body('expired_or_missing'));
		return;
	}

	if (pending.code != confirmCode) {
		pending.attempts = (pending.attempts ? +pending.attempts : 0) + 1;
		audit_action(pending.action, pending.target, pending.arg, 'invalid_code', sourceText);
		if (+pending.attempts >= ACTION_OTP_MAX_ATTEMPTS) {
			try {
				fs.unlink(pending_path(requestId));
			} catch (e) {
			}
			respond('429 Too Many Requests', error_body('too_many_attempts'));
		} else {
			pending_save(requestId, pending);
			respond('422 Unprocessable Entity', error_body('invalid_code'));
		}
		return;
	}

	try {
		fs.unlink(pending_path(requestId));
	} catch (e) {
	}

	const action = pending.action;
	const target = pending.target ? pending.target : '';
	const arg = pending.arg ? pending.arg : '';
	const validationError = action_validate(action, target, arg);

	if (validationError != null) {
		respond('400 Bad Request', error_body(validationError));
		return;
	}

	if (action == 'reboot' || action == 'wifi_radio_restart') {
		respond('200 OK', {
			ok: true,
			action: action,
			target: target,
			arg: arg,
			accepted: true,
			executed: true
		});
		audit_action(action, target, arg, 'confirmed', sourceText);
		execute_action(bus, action, target, arg);
		return;
	}

	const ok = execute_action(bus, action, target, arg);
	audit_action(action, target, arg, ok ? 'confirmed' : 'failed', sourceText);
	if (ok) {
		respond('200 OK', {
			ok: true,
			action: action,
			target: target,
			arg: arg,
			accepted: false,
			executed: true
		});
	} else {
		respond('502 Bad Gateway', error_body('action_failed'));
	}
}

function handle_action_request(env, path) {
	if (getv(env, 'REQUEST_METHOD') != 'POST') {
		respond('405 Method Not Allowed', error_body('method_not_allowed'));
		return;
	}

	const wtoken = read_write_token();
	if (!wtoken) {
		respond('503 Service Unavailable', error_body('write_not_configured'));
		return;
	}
	if (!authorized_write(env, wtoken)) {
		respond('401 Unauthorized', error_body('unauthorized'));
		return;
	}

	const bus = ubus.connect();
	if (!bus) {
		respond('503 Service Unavailable', error_body('ubus_unavailable'));
		return;
	}

	const addr = getv(env, 'REMOTE_ADDR');
	const sourceText = addr ? addr : '-';

	if (path == '/actions/confirm') {
		handle_action_confirm(bus, env, sourceText);
		bus.disconnect();
		return;
	}

	const actionHeader = header(env, 'X-Action');
	const targetHeader = header(env, 'X-Action-Target');
	const argHeader = header(env, 'X-Action-Arg');
	const action = actionHeader != null ? trim(actionHeader) : '';
	const target = targetHeader != null ? trim(targetHeader) : '';
	const arg = argHeader != null ? trim(argHeader) : '';

	const validationError = action_validate(action, target, arg);
	if (validationError != null) {
		respond('400 Bad Request', error_body(validationError));
		bus.disconnect();
		return;
	}

	if (!action_is_heavy(action)) {
		const ok = execute_action(bus, action, target, arg);
		audit_action(action, target, arg, ok ? 'executed' : 'failed', sourceText);
		if (ok) {
			respond('200 OK', {
				ok: true,
				action: action,
				target: target,
				arg: arg,
				requires_code: false,
				executed: true
			});
		} else {
			respond('502 Bad Gateway', error_body('action_failed'));
		}
		bus.disconnect();
		return;
	}

	state_dirs_ready();
	pending_cleanup();

	if (!otp_rate_ok()) {
		respond('429 Too Many Requests', error_body('rate_limited'));
		bus.disconnect();
		return;
	}

	const requestId = random_uuid();
	const seed = random_uuid();
	if (requestId == null || seed == null) {
		respond('500 Internal Server Error', error_body('random_failed'));
		bus.disconnect();
		return;
	}

	const code = make_otp(seed);
	const label = action_label(action, target, arg);
	const message = 'OpenWrt Dashboard: подтверждение действия\n' +
		'Действие: ' + label + '\n' +
		'Код: ' + code + '\n' +
		'Код действует ' + sprintf('%d', ACTION_OTP_TTL) + ' с. Если вы не запрашивали действие, ничего не делайте.\n' +
		'Запрос с адреса: ' + sourceText;

	if (!send_telegram_text(message)) {
		audit_action(action, target, arg, 'telegram_failed', sourceText);
		respond('502 Bad Gateway', error_body('telegram_failed'));
		bus.disconnect();
		return;
	}

	if (!pending_store(requestId, action, target, arg, code, sourceText)) {
		respond('500 Internal Server Error', error_body('pending_failed'));
		bus.disconnect();
		return;
	}

	otp_mark_sent();
	audit_action(action, target, arg, 'otp_requested', sourceText);
	respond('200 OK', {
		ok: true,
		action: action,
		target: target,
		arg: arg,
		requires_code: true,
		request_id: requestId,
		expires_in: ACTION_OTP_TTL,
		attempts: ACTION_OTP_MAX_ATTEMPTS
	});
	bus.disconnect();
}

global.handle_request = function(env) {
	const requestPath = getv(env, 'PATH_INFO');
	if (requestPath == '/actions/request' || requestPath == '/actions/confirm') {
		handle_action_request(env, requestPath);
		return;
	}

	const token = read_token();
	if (!token) {
		respond('503 Service Unavailable', error_body('token_not_configured'));
		return;
	}

	if (!authorized(env, token)) {
		respond('401 Unauthorized', error_body('unauthorized'));
		return;
	}

	if (getv(env, 'REQUEST_METHOD') != 'GET') {
		respond('405 Method Not Allowed', error_body('method_not_allowed'));
		return;
	}

	const path = getv(env, 'PATH_INFO');

	if (path == '/podkop') {
		respond('200 OK', collect_podkop(null, false));
		return;
	}

	if (path == '/podkop/ping') {
		respond('200 OK', collect_podkop_ping());
		return;
	}

	if (path == '/zapret') {
		respond('200 OK', collect_zapret());
		return;
	}

	if (path != '/health' && path != '/overview') {
		respond('404 Not Found', error_body('not_found'));
		return;
	}

	const bus = ubus.connect();
	if (!bus) {
		respond('503 Service Unavailable', error_body('ubus_unavailable'));
		return;
	}

	try {
		if (path == '/health')
			respond('200 OK', collect_health(bus));
		else
			respond('200 OK', collect_overview(bus));
	} catch (e) {
		warn('dashboard-api: ' + e + '\n');
		respond('500 Internal Server Error', error_body('internal_error'));
	}

	bus.disconnect();
};
%}
