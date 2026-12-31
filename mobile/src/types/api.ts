export type Source = 'lan' | 'vpn';

export interface HealthResponse {
  ok: boolean;
  api_version?: string;
  ts: number;
  uptime: number | null;
  wan_up: boolean | null;
}

export interface MemoryInfo {
  total: number;
  free: number;
  shared?: number;
  buffered?: number;
  available: number;
  cached?: number;
  slab?: number | null;
  sreclaimable?: number | null;
  sunreclaim?: number | null;
  kernel_stack?: number | null;
  page_tables?: number | null;
  committed_as?: number | null;
  swap_total?: number | null;
  swap_free?: number | null;
}

export interface FlashInfo {
  device: string;
  total_eraseblocks: number;
  bad_peb_count: number | null;
  max_erase_count: number | null;
  eraseblock_size: number | null;
  rootfs_data_bytes: number | null;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  rss_kb: number;
}

export interface StorageInfo {
  root_total: number | null;
  root_used: number | null;
  root_free: number | null;
  tmp_total: number | null;
  tmp_used: number | null;
  tmp_free: number | null;
}

export interface EncryptionInfo {
  enabled?: boolean;
  wpa?: number[];
  authentication?: string[];
  ciphers?: string[];
}

export interface WifiRadio {
  device: string;
  phy: string;
  ssid: string;
  bssid: string;
  mode: string;
  channel: number;
  frequency: number;
  band: string | null;
  htmode: string;
  hwmode: string;
  txpower: number | null;
  country: string | null;
  quality: number | null;
  quality_max: number | null;
  signal: number | null;
  noise: number | null;
  bitrate: number | null;
  encryption: EncryptionInfo | null;
  clients: number;
  channel_busy_pct: number | null;
}

export interface WifiClient {
  mac: string;
  iface: string;
  band: string | null;
  ip: string | null;
  hostname: string | null;
  lease_expires: number | null;
  signal: number | null;
  signal_avg: number | null;
  noise: number | null;
  connected_time: number | null;
  inactive: number | null;
  rx_rate: number | null;
  tx_rate: number | null;
  rx_bytes: number | null;
  tx_bytes: number | null;
  rx_packets: number | null;
  tx_packets: number | null;
  tx_failed: number | null;
  tx_retries: number | null;
}

export interface AwgPeer {
  name: string;
  allowed_ips: string[];
  latest_handshake_s: number | null;
  rx_bytes: number | null;
  tx_bytes: number | null;
}

export interface NetworkInterfaceStats {
  rx_bytes: number;
  rx_packets: number;
  rx_errors: number;
  rx_dropped: number;
  tx_bytes: number;
  tx_packets: number;
  tx_errors: number;
  tx_dropped: number;
}

export interface OverviewResponse {
  ts: number;
  api_version: string;
  system: {
    model?: string;
    board?: string;
    hostname?: string;
    kernel?: string;
    release?: string;
    revision?: string;
    uptime?: number;
    load?: (number | null)[];
  };
  resources: {
    memory: MemoryInfo | null;
    storage: StorageInfo | null;
    temp_c: number | null;
    flash?: FlashInfo | null;
  };
  wan: {
    up: boolean;
    proto?: string;
    uptime?: number;
    device?: string;
    ipv4?: string | null;
    prefix?: number | null;
    gateway?: string | null;
    dns?: string[];
  };
  wifi: WifiRadio[];
  clients: WifiClient[];
  processes?: ProcessInfo[];
  awg: {
    iface: string;
    up: boolean | null;
    listen_port: number | null;
    peers: AwgPeer[];
  };
  network: Record<string, NetworkInterfaceStats>;
}

export interface PodkopNode {
  tag: string;
  label: string;
  profile: string | null;
  component: string | null;
  delay_ms: number | null;
  selected: boolean;
}

export interface PodkopSubscription {
  configured: boolean;
  updated_at: number | null;
  count: number;
  candidate_count: number | null;
  finalmask_skipped: number | null;
  /** true только если на роутере установлен проверенный helper обновления подписки */
  update_supported?: boolean;
  updating?: boolean;
  update_phase?: string | null;
  update_error?: string | null;
  /** true, если метки из state совпадают с текущими ссылками Podkop */
  state_matches?: boolean;
}

export interface PodkopResponse {
  ok: boolean;
  api_version?: string;
  subscription: PodkopSubscription;
  selected: string | null;
  mode?: 'auto' | 'manual';
  auto_selected?: string | null;
  node_count: number;
  nodes: PodkopNode[];
  tested: boolean;
  clash_api: boolean;
}

export interface ZapretPreset {
  id: string;
  label: string;
  summary: string;
}

export interface ZapretResponse {
  ok: boolean;
  api_version?: string;
  service: {
    running: boolean;
    nfqws_running: boolean;
    enabled: boolean;
  };
  active: {
    comment: string | null;
    strategy: string | null;
    mode_filter: string | null;
    nfqws_enable: boolean;
    ports_tcp: string | null;
    ports_udp: string | null;
    fwtype: string | null;
    flowoffload: string | null;
  };
  presets: ZapretPreset[];
  apply_supported: boolean;
  applying?: boolean;
  apply_phase?: string | null;
  apply_error?: string | null;
  backup?: {
    available: boolean;
    comment: string | null;
  };
}
