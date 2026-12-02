/**
 * Public-domain Radio Browser API client + curated Karachi FM preset dial.
 * Pure, browser- and Node-safe module (no mandatory DOM or window globals).
 */

export type RadioStationId = 'cityfm89' | 'fm100' | 'radiopak' | 'fm91' | 'off';

export const DEFAULT_RADIO_STATION: RadioStationId = 'cityfm89';

export const RADIO_STATION_ORDER: readonly RadioStationId[] = [
  'cityfm89',
  'fm100',
  'radiopak',
  'fm91',
  'off',
] as const;

export type RadioApiStatus = 'idle' | 'loading' | 'ready' | 'fallback';
export type RadioStreamStatus = 'off' | 'tuning' | 'playing' | 'error';

export interface RadioStreamCandidate {
  readonly url: string;
  readonly cors?: boolean;
  readonly bitrate?: number;
  readonly codec?: string;
}

export interface RadioStationMeta {
  readonly id: RadioStationId;
  readonly label: string;
  readonly hudLabel: string;
  readonly toastLabel: string;
  readonly homepage: string;
  readonly stationUuid: string;
  readonly altUuids: readonly string[];
  readonly matchPatterns: readonly RegExp[];
  readonly defaultStreams: readonly RadioStreamCandidate[];
}

export interface ResolvedRadioStation extends RadioStationMeta {
  readonly streams: readonly RadioStreamCandidate[];
  readonly liveName?: string;
  readonly bitrate?: number;
  readonly codec?: string;
  readonly resolvedUuid?: string;
  readonly source: 'radio-browser' | 'preset';
}

export interface RadioBrowserStationRecord {
  stationuuid: string;
  name: string;
  url: string;
  url_resolved?: string;
  homepage?: string;
  codec?: string;
  bitrate?: number;
  hls?: number;
  lastcheckok?: number;
  clickcount?: number;
  tags?: string;
}

export const RADIO_BROWSER_MIRRORS: readonly string[] = [
  'https://de1.api.radio-browser.info',
  'https://de2.api.radio-browser.info',
  'https://all.api.radio-browser.info',
] as const;

const SESSION_CACHE_KEY = 'kt3d.radioBrowser.pk.v1';
const SESSION_CACHE_TTL_MS = 15 * 60 * 1000;
const PLAYABLE_CODECS = new Set(['', 'MP3', 'AAC', 'AAC+', 'OGG', 'OPUS', 'MP3/AAC']);
const PLAYLIST_EXT_RE = /\.(m3u8|m3u|pls)(?:[?#]|$)/i;

type PriorityRequestInit = RequestInit & { priority?: 'low' | 'high' | 'auto' };

export const RADIO_STATIONS: Readonly<Record<RadioStationId, RadioStationMeta>> = {
  cityfm89: {
    id: 'cityfm89',
    label: 'City FM 89',
    hudLabel: 'CITY FM 89',
    toastLabel: 'FM 89 · CITY FM 89',
    homepage: 'https://cityfm89.com/',
    stationUuid: 'daed4a04-0bca-4296-a5b4-cb19a0887812',
    altUuids: [],
    matchPatterns: [/city\s*fm\s*89/i, /cityfm89/i],
    defaultStreams: [
      { url: 'https://radio.cityfm89.com/stream', cors: true, bitrate: 96, codec: 'AAC' },
    ],
  },
  fm100: {
    id: 'fm100',
    label: 'FM 100 Pakistan',
    hudLabel: 'FM 100 PAK',
    toastLabel: 'FM 100 · FM 100 PAKISTAN',
    homepage: 'https://fm100pakistan.com/',
    stationUuid: '6f46ab47-2919-4ed5-a70a-9ea0cd739cc2',
    altUuids: ['4413f4de-4a87-4835-8525-a80a23b3d39f'],
    matchPatterns: [/fm\s*100\b.*karachi/i, /fm\s*100\s*pakistan/i, /pakistan\s*fm\s*100/i],
    defaultStreams: [
      { url: 'http://162.244.80.118:3024/stream.mp3', cors: true, bitrate: 32, codec: 'MP3' },
      // Official HTTPS stream emits duplicate Access-Control-Allow-Origin headers; route directly on HTTPS.
      { url: 'https://cast4.servcast.net/proxy/karachi/stream', cors: false, bitrate: 64, codec: 'MP3' },
      { url: 'http://162.244.80.118:4900/;stream.mp3', cors: true, bitrate: 32, codec: 'MP3' },
    ],
  },
  radiopak: {
    id: 'radiopak',
    label: 'Radio Pakistan',
    hudLabel: 'RADIO PAK',
    toastLabel: 'FM 101 · RADIO PAKISTAN',
    homepage: 'https://www.radio.gov.pk/live-streaming',
    stationUuid: '828fb723-869a-45bb-80b1-e295d2c7dd15',
    altUuids: [
      '35e8c983-748e-4e46-b079-493083b2309d',
      '755d2c71-1bdd-45b0-a526-02f0e4754af5',
    ],
    matchPatterns: [/fm\s*101\s*karachi/i, /fm\s*93\s*karachi/i, /radio\s*pakistan/i],
    defaultStreams: [
      { url: 'https://whmsonic.radio.gov.pk:8048/stream', cors: true, bitrate: 128, codec: 'MP3' },
      { url: 'https://whmsonic.radio.gov.pk:7022/stream', cors: true, bitrate: 128, codec: 'MP3' },
      { url: 'https://whmsonic.radio.gov.pk:7003/stream', cors: true, bitrate: 128, codec: 'MP3' },
    ],
  },
  fm91: {
    id: 'fm91',
    label: 'Radio One FM 91',
    hudLabel: 'FM 91 KHI',
    toastLabel: 'FM 91 · RADIO ONE KARACHI',
    homepage: 'https://fm91.com.pk/',
    stationUuid: '47efdce4-809f-4cd3-8e3c-85a2eabce1ef',
    altUuids: [],
    matchPatterns: [/radio\s*one\s*fm\s*91/i, /fm\s*91\b/i],
    defaultStreams: [
      { url: 'https://cc.vmakerhost.com/proxy/karachi?mp=/stream', cors: true, bitrate: 128, codec: 'MP3' },
    ],
  },
  off: {
    id: 'off',
    label: 'Radio Off',
    hudLabel: 'OFF',
    toastLabel: 'RADIO OFF',
    homepage: '',
    stationUuid: '',
    altUuids: [],
    matchPatterns: [],
    defaultStreams: [],
  },
};

function currentPageProtocol(): string {
  try {
    if (typeof globalThis !== 'undefined' && 'location' in globalThis && globalThis.location?.protocol) {
      return globalThis.location.protocol;
    }
  } catch {
    /* ignore */
  }
  return 'http:';
}

/** Validate and normalize a stream URL, rejecting malformed markdown or playlist wrappers. */
export function sanitizeStreamUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\s[\]]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (PLAYLIST_EXT_RE.test(parsed.pathname)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/** Keep only online, non-HLS Radio Browser records with browser-playable codecs and valid stream URLs. */
export function filterPlayableRadioBrowserStations(
  records: readonly RadioBrowserStationRecord[],
): RadioBrowserStationRecord[] {
  const out: RadioBrowserStationRecord[] = [];
  for (const r of records) {
    if (!r || typeof r !== 'object') continue;
    if (r.lastcheckok !== 1 || r.hls === 1) continue;
    const codec = (r.codec ?? '').trim().toUpperCase();
    if (!PLAYABLE_CODECS.has(codec)) continue;
    const cleanUrl = sanitizeStreamUrl(r.url_resolved || r.url);
    if (!cleanUrl) continue;
    out.push({
      ...r,
      url: cleanUrl,
      url_resolved: cleanUrl,
      codec,
    });
  }
  return out;
}

/**
 * Deduplicate and order stream candidates for the current page origin protocol.
 * On HTTPS pages, filter out insecure HTTP streams when HTTPS candidates exist to prevent mixed-content errors.
 */
export function orderStreamsForPage(
  streams: readonly RadioStreamCandidate[],
  pageProtocol: string = currentPageProtocol(),
): RadioStreamCandidate[] {
  const deduped = new Map<string, RadioStreamCandidate>();
  for (const cand of streams) {
    const clean = sanitizeStreamUrl(cand.url);
    if (!clean) continue;
    const existing = deduped.get(clean);
    if (!existing) {
      deduped.set(clean, { ...cand, url: clean });
    } else if (cand.cors === false && existing.cors !== false) {
      deduped.set(clean, { ...existing, ...cand, url: clean, cors: false });
    }
  }

  const unique = Array.from(deduped.values());
  const isHttpsPage = pageProtocol === 'https:';
  const protocolFiltered = isHttpsPage
    ? unique.filter((c) => c.url.startsWith('https://'))
    : unique;
  const pool = protocolFiltered.length > 0 ? protocolFiltered : unique;

  return pool.sort((a, b) => {
    const aCors = a.cors === false ? 1 : 0;
    const bCors = b.cors === false ? 1 : 0;
    if (aCors !== bCors) return aCors - bCors;
    const aHttps = a.url.startsWith('https://') ? 0 : 1;
    const bHttps = b.url.startsWith('https://') ? 0 : 1;
    return aHttps - bHttps;
  });
}

export function createPresetStationMap(
  pageProtocol: string = currentPageProtocol(),
): Record<RadioStationId, ResolvedRadioStation> {
  const map = {} as Record<RadioStationId, ResolvedRadioStation>;
  for (const id of RADIO_STATION_ORDER) {
    const meta = RADIO_STATIONS[id];
    map[id] = {
      ...meta,
      streams: orderStreamsForPage(meta.defaultStreams, pageProtocol),
      source: 'preset',
    };
  }
  return map;
}

/** Merge live Radio Browser records onto the curated preset dial in priority order. */
export function mergeRadioBrowserResults(
  records: readonly RadioBrowserStationRecord[],
  pageProtocol: string = currentPageProtocol(),
): Record<RadioStationId, ResolvedRadioStation> {
  const playable = filterPlayableRadioBrowserStations(records).sort(
    (a, b) => (b.clickcount ?? 0) - (a.clickcount ?? 0),
  );
  const byUuid = new Map<string, RadioBrowserStationRecord>();
  for (const rec of playable) {
    if (rec.stationuuid && !byUuid.has(rec.stationuuid)) {
      byUuid.set(rec.stationuuid, rec);
    }
  }

  const out = {} as Record<RadioStationId, ResolvedRadioStation>;
  for (const id of RADIO_STATION_ORDER) {
    const meta = RADIO_STATIONS[id];
    if (id === 'off') {
      out[id] = { ...meta, streams: [], source: 'preset' };
      continue;
    }

    const matched: RadioBrowserStationRecord[] = [];
    const seenMatched = new Set<string>();
    const addMatch = (rec: RadioBrowserStationRecord | undefined) => {
      if (!rec || seenMatched.has(rec.stationuuid)) return;
      seenMatched.add(rec.stationuuid);
      matched.push(rec);
    };

    if (meta.stationUuid) addMatch(byUuid.get(meta.stationUuid));
    for (const alt of meta.altUuids) addMatch(byUuid.get(alt));
    for (const rec of playable) {
      const hay = `${rec.name ?? ''} ${rec.homepage ?? ''}`;
      if (meta.matchPatterns.some((re) => re.test(hay))) {
        addMatch(rec);
      }
    }

    const liveCandidates: RadioStreamCandidate[] = matched.map((rec) => {
      const url = rec.url_resolved || rec.url;
      const defaultKnown = meta.defaultStreams.find((d) => d.url === url);
      return {
        url,
        cors: defaultKnown?.cors ?? true,
        bitrate: rec.bitrate,
        codec: rec.codec,
      };
    });

    const streams = orderStreamsForPage([...liveCandidates, ...meta.defaultStreams], pageProtocol);
    const primary = matched[0];
    out[id] = {
      ...meta,
      streams,
      liveName: primary?.name,
      bitrate: primary?.bitrate ?? streams[0]?.bitrate,
      codec: primary?.codec ?? streams[0]?.codec,
      resolvedUuid: primary?.stationuuid ?? (meta.stationUuid || undefined),
      source: primary ? 'radio-browser' : 'preset',
    };
  }

  return out;
}

function readSessionCache(): { mirror: string; records: RadioBrowserStationRecord[] } | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; mirror?: string; records?: RadioBrowserStationRecord[] };
    if (
      typeof parsed.ts !== 'number' ||
      Date.now() - parsed.ts > SESSION_CACHE_TTL_MS ||
      !Array.isArray(parsed.records) ||
      typeof parsed.mirror !== 'string'
    ) {
      return null;
    }
    return { mirror: parsed.mirror, records: parsed.records };
  } catch {
    return null;
  }
}

function writeSessionCache(mirror: string, records: readonly RadioBrowserStationRecord[]): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(
      SESSION_CACHE_KEY,
      JSON.stringify({ ts: Date.now(), mirror, records }),
    );
  } catch {
    /* ignore quota / privacy mode */
  }
}

export async function fetchRadioBrowserStations(opts: {
  signal?: AbortSignal;
  timeoutMs?: number;
  pageProtocol?: string;
  mirrors?: readonly string[];
} = {}): Promise<{
  stations: Record<RadioStationId, ResolvedRadioStation>;
  mirror: string | null;
  liveCount: number;
}> {
  const pageProtocol = opts.pageProtocol ?? currentPageProtocol();
  const cached = readSessionCache();
  if (cached) {
    const playable = filterPlayableRadioBrowserStations(cached.records);
    if (playable.length > 0) {
      return {
        stations: mergeRadioBrowserResults(playable, pageProtocol),
        mirror: cached.mirror,
        liveCount: playable.length,
      };
    }
  }

  if (typeof fetch !== 'function') {
    return {
      stations: createPresetStationMap(pageProtocol),
      mirror: null,
      liveCount: 0,
    };
  }

  const timeoutMs = opts.timeoutMs ?? 5000;
  const mirrors = opts.mirrors ?? RADIO_BROWSER_MIRRORS;
  const query = new URLSearchParams({
    countrycode: 'PK',
    hidebroken: 'true',
    order: 'clickcount',
    reverse: 'true',
    limit: '50',
  });

  for (const mirror of mirrors) {
    if (opts.signal?.aborted) break;
    const signal = opts.signal
      ? AbortSignal.any([opts.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);
    try {
      const init: PriorityRequestInit = {
        method: 'GET',
        credentials: 'omit',
        priority: 'low',
        signal,
      };
      const res = await fetch(`${mirror}/json/stations/search?${query.toString()}`, init);
      if (!res.ok) continue;
      const json = (await res.json()) as unknown;
      if (!Array.isArray(json) || json.length === 0) continue;
      const playable = filterPlayableRadioBrowserStations(json as RadioBrowserStationRecord[]);
      if (playable.length === 0) continue;
      writeSessionCache(mirror, playable);
      return {
        stations: mergeRadioBrowserResults(playable, pageProtocol),
        mirror,
        liveCount: playable.length,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && opts.signal?.aborted) {
        break;
      }
      // Try next mirror on TimeoutError or network failure.
    }
  }

  return {
    stations: createPresetStationMap(pageProtocol),
    mirror: null,
    liveCount: 0,
  };
}

/** Report a station play event to Radio Browser without blocking or throwing on network failures. */
export function reportRadioBrowserClick(mirror: string, stationUuid: string): void {
  if (!mirror || !stationUuid || typeof fetch !== 'function') return;
  try {
    const init: PriorityRequestInit = {
      method: 'GET',
      credentials: 'omit',
      priority: 'low',
      signal: AbortSignal.timeout(3000),
    };
    void fetch(`${mirror}/json/url/${encodeURIComponent(stationUuid)}`, init).catch(() => {});
  } catch {
    /* ignore */
  }
}
