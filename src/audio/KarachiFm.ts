import {
  createPresetStationMap,
  DEFAULT_RADIO_STATION,
  RADIO_STATION_ORDER,
  reportRadioBrowserClick,
} from './radioBrowserApi';
import type {
  RadioApiStatus,
  RadioStationId,
  RadioStreamStatus,
  ResolvedRadioStation,
} from './radioBrowserApi';

interface StreamAttempt {
  readonly url: string;
  readonly mode: 'cors' | 'direct';
}

export interface KarachiFmOptions {
  readonly onStateChange?: () => void;
  readonly initialResolved?: Record<RadioStationId, ResolvedRadioStation>;
  readonly initialApiStatus?: RadioApiStatus;
  readonly initialMirror?: string | null;
  readonly initialLiveCount?: number;
  readonly initialMuted?: boolean;
}

const TUNE_TIMEOUT_MS = 7000;
const BUS_GAIN_NORMAL = 0.18;
const BUS_GAIN_DUCKED = 0.06;
const DIRECT_VOL_NORMAL = 0.13;
const DIRECT_VOL_DUCKED = 0.045;

/**
 * Live Pakistani FM radio tuner backed by Radio Browser API streams and curated presets.
 * Routes CORS-enabled streams through Web Audio (for horn ducking, lowpass tone shaping,
 * and RMS metering) and automatically falls back to a direct HTMLAudioElement when needed.
 */
export class KarachiFm {
  private station: RadioStationId;
  private resolved: Record<RadioStationId, ResolvedRadioStation>;
  private apiStatus: RadioApiStatus;
  private mirror: string | null;
  private liveCount: number;
  private streamStatus: RadioStreamStatus = 'off';
  private activeStreamUrl = '';
  private activeMode: 'cors' | 'direct' | null = null;
  private tunedStation: RadioStationId | null = null;
  private running = false;
  private paused = false;
  private muted = false;
  private lastDucked = false;
  private lastActive = false;
  private disposed = false;

  private tuneToken = 0;
  private tuneTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly reportedUuids = new Set<string>();
  private readonly onStateChange?: () => void;

  private readonly bus: GainNode;
  private readonly fmFilter: BiquadFilterNode;
  private readonly corsAudio: HTMLAudioElement | null = null;
  private readonly corsSource: MediaElementAudioSourceNode | null = null;
  private directAudio: HTMLAudioElement | null = null;

  constructor(
    private readonly ctx: AudioContext,
    dest: AudioNode,
    private readonly sharedNoise: AudioBuffer,
    initialStation: RadioStationId = DEFAULT_RADIO_STATION,
    opts: KarachiFmOptions = {},
  ) {
    this.station = initialStation;
    this.onStateChange = opts.onStateChange;
    this.resolved = opts.initialResolved ?? createPresetStationMap();
    this.apiStatus = opts.initialApiStatus ?? 'idle';
    this.mirror = opts.initialMirror ?? null;
    this.liveCount = opts.initialLiveCount ?? 0;
    this.muted = Boolean(opts.initialMuted);

    this.bus = ctx.createGain();
    this.bus.gain.value = 0;

    this.fmFilter = ctx.createBiquadFilter();
    this.fmFilter.type = 'lowpass';
    this.fmFilter.frequency.value = 9500;
    this.fmFilter.Q.value = 0.5;

    this.bus.connect(this.fmFilter).connect(dest);

    if (typeof Audio !== 'undefined' && typeof ctx.createMediaElementSource === 'function') {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'none';
      this.corsAudio = el;
      this.corsSource = ctx.createMediaElementSource(el);
      this.corsSource.connect(this.bus);
    }
  }

  getStation(): RadioStationId {
    return this.station;
  }

  getStationMeta(id: RadioStationId = this.station): ResolvedRadioStation {
    return this.resolved[id] ?? this.resolved[DEFAULT_RADIO_STATION];
  }

  getStreamStatus(): RadioStreamStatus {
    return this.station === 'off' ? 'off' : this.streamStatus;
  }

  getApiStatus(): RadioApiStatus {
    return this.apiStatus;
  }

  getActiveStreamUrl(): string {
    return this.station === 'off' ? '' : this.activeStreamUrl;
  }

  getLiveStationCount(): number {
    return this.liveCount;
  }

  isOn(): boolean {
    return this.station !== 'off';
  }

  updateResolvedStations(
    stations: Record<RadioStationId, ResolvedRadioStation>,
    apiStatus: RadioApiStatus,
    mirror: string | null,
    liveCount: number,
  ): void {
    if (this.disposed) return;
    this.resolved = stations;
    this.apiStatus = apiStatus;
    this.mirror = mirror;
    this.liveCount = liveCount;

    if (this.station !== 'off' && this.streamStatus === 'error' && this.running && !this.paused) {
      this.tunedStation = null;
      this.tuneCurrentStation();
    } else {
      this.notifyStateChange();
    }
  }

  setStation(id: RadioStationId, playStatic = false): void {
    if (this.disposed) return;
    const changed = this.station !== id;
    this.station = id;

    if (changed && playStatic && this.ctx.state === 'running') {
      this.staticBurst();
    }

    if (id === 'off') {
      this.stopPlayback('off');
      this.syncGains(false, false);
      this.notifyStateChange();
      return;
    }

    if (changed || this.tunedStation !== id || this.streamStatus === 'error') {
      this.tunedStation = null;
      if (this.running && !this.paused) {
        this.tuneCurrentStation();
      } else {
        this.streamStatus = 'tuning';
        this.notifyStateChange();
      }
    }
  }

  cycleStation(): RadioStationId {
    const idx = RADIO_STATION_ORDER.indexOf(this.station);
    const next = RADIO_STATION_ORDER[(idx + 1) % RADIO_STATION_ORDER.length];
    this.setStation(next, true);
    return next;
  }

  setPaused(paused: boolean): void {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.pauseActiveStreams();
      this.syncGains(false, this.lastDucked);
    } else if (this.running && this.station !== 'off') {
      this.resumeOrTune();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.directAudio) {
      this.directAudio.muted = muted;
    }
  }

  update(_dt: number, running: boolean, hornActive: boolean, _fever = 0): void {
    if (this.disposed) return;
    const wasRunning = this.running;
    this.running = running;

    const active = this.station !== 'off' && running && !this.paused;
    this.syncGains(active, hornActive);

    if (!active) {
      if (wasRunning && !running) {
        this.pauseActiveStreams();
      }
      return;
    }

    if (this.tunedStation !== this.station) {
      this.tuneCurrentStation();
    } else if (!wasRunning && running) {
      this.resumeOrTune();
    }
  }

  private notifyStateChange(): void {
    this.onStateChange?.();
  }

  private syncGains(active: boolean, hornActive: boolean): void {
    const now = this.ctx.currentTime;
    if (hornActive !== this.lastDucked || active !== this.lastActive) {
      this.lastDucked = hornActive;
      this.lastActive = active;
      const targetGain = active ? (hornActive ? BUS_GAIN_DUCKED : BUS_GAIN_NORMAL) : 0;
      this.bus.gain.cancelScheduledValues(now);
      this.bus.gain.setTargetAtTime(targetGain, now, active ? 0.06 : 0.01);
    }
    if (this.directAudio) {
      this.directAudio.muted = this.muted;
      this.directAudio.volume = active && this.activeMode === 'direct'
        ? (hornActive ? DIRECT_VOL_DUCKED : DIRECT_VOL_NORMAL)
        : 0;
    }
  }

  private clearTuneTimer(): void {
    if (this.tuneTimer !== null) {
      clearTimeout(this.tuneTimer);
      this.tuneTimer = null;
    }
  }

  private stopElement(el: HTMLAudioElement | null): void {
    if (!el) return;
    el.onplaying = null;
    el.onerror = null;
    el.pause();
    el.removeAttribute('src');
    el.load();
  }

  private stopPlayback(nextStatus: RadioStreamStatus): void {
    this.tuneToken++;
    this.clearTuneTimer();
    this.stopElement(this.corsAudio);
    this.stopElement(this.directAudio);
    this.activeMode = null;
    this.activeStreamUrl = '';
    this.tunedStation = null;
    this.streamStatus = nextStatus;
  }

  private pauseActiveStreams(): void {
    this.clearTuneTimer();
    if (this.streamStatus === 'tuning') {
      // Cancel in-flight tuning attempt so resume re-tunes cleanly.
      this.tuneToken++;
      this.stopElement(this.corsAudio);
      this.stopElement(this.directAudio);
      this.activeMode = null;
      this.tunedStation = null;
      return;
    }
    this.corsAudio?.pause();
    this.directAudio?.pause();
  }

  private resumeOrTune(): void {
    if (this.station === 'off' || this.paused || !this.running) return;
    if (this.tunedStation !== this.station || this.streamStatus !== 'playing') {
      this.tuneCurrentStation();
      return;
    }
    const el = this.activeMode === 'direct' ? this.directAudio : this.corsAudio;
    if (!el || !el.getAttribute('src')) {
      this.tuneCurrentStation();
      return;
    }
    if (el.paused) {
      void el.play().catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        this.tunedStation = null;
        this.tuneCurrentStation();
      });
    }
  }

  private ensureDirectAudio(): HTMLAudioElement | null {
    if (this.directAudio) return this.directAudio;
    if (typeof Audio === 'undefined') return null;
    const el = new Audio();
    el.preload = 'none';
    el.muted = this.muted;
    el.volume = 0;
    this.directAudio = el;
    return el;
  }

  private buildAttemptPlan(stationId: RadioStationId): StreamAttempt[] {
    const meta = this.resolved[stationId];
    if (!meta || meta.streams.length === 0) return [];
    const plan: StreamAttempt[] = [];
    let firstCorsUrl: string | null = null;
    for (const cand of meta.streams) {
      const mode = cand.cors === false ? 'direct' : 'cors';
      if (mode === 'cors' && firstCorsUrl === null) {
        firstCorsUrl = cand.url;
      }
      plan.push({ url: cand.url, mode });
    }
    if (firstCorsUrl !== null) {
      plan.push({ url: firstCorsUrl, mode: 'direct' });
    }
    return plan;
  }

  private tuneCurrentStation(): void {
    const stationId = this.station;
    if (stationId === 'off' || this.disposed) return;

    const plan = this.buildAttemptPlan(stationId);
    if (plan.length === 0) {
      this.stopPlayback('error');
      this.notifyStateChange();
      return;
    }

    const token = ++this.tuneToken;
    this.clearTuneTimer();
    this.stopElement(this.corsAudio);
    this.stopElement(this.directAudio);
    this.tunedStation = stationId;
    this.activeMode = null;
    this.activeStreamUrl = '';
    this.streamStatus = 'tuning';
    this.notifyStateChange();

    const tryAttempt = (index: number): void => {
      if (this.disposed || token !== this.tuneToken || this.station !== stationId) return;
      if (index >= plan.length) {
        this.clearTuneTimer();
        this.stopElement(this.corsAudio);
        this.stopElement(this.directAudio);
        this.activeMode = null;
        this.activeStreamUrl = '';
        this.streamStatus = 'error';
        this.notifyStateChange();
        return;
      }

      const attempt = plan[index];
      const useDirect = attempt.mode === 'direct' || !this.corsAudio;
      const target = useDirect ? this.ensureDirectAudio() : this.corsAudio;
      const other = useDirect ? this.corsAudio : this.directAudio;
      if (!target) {
        tryAttempt(index + 1);
        return;
      }

      this.stopElement(other);
      this.clearTuneTimer();
      this.activeMode = useDirect ? 'direct' : 'cors';
      this.activeStreamUrl = attempt.url;

      if (useDirect) {
        target.muted = this.muted;
        target.volume = this.running && !this.paused ? (this.lastDucked ? DIRECT_VOL_DUCKED : DIRECT_VOL_NORMAL) : 0;
      }

      const advance = () => {
        if (this.disposed || token !== this.tuneToken) return;
        this.clearTuneTimer();
        tryAttempt(index + 1);
      };

      target.onplaying = () => {
        if (this.disposed || token !== this.tuneToken) return;
        this.clearTuneTimer();
        this.streamStatus = 'playing';
        const meta = this.resolved[stationId];
        const uuid = meta?.resolvedUuid ?? meta?.stationUuid;
        if (this.mirror && uuid && !this.reportedUuids.has(uuid)) {
          this.reportedUuids.add(uuid);
          reportRadioBrowserClick(this.mirror, uuid);
        }
        this.notifyStateChange();
      };

      target.onerror = () => {
        advance();
      };

      this.tuneTimer = setTimeout(() => {
        advance();
      }, TUNE_TIMEOUT_MS);

      target.src = attempt.url;
      target.load();
      void target.play().catch((err: unknown) => {
        if (this.disposed || token !== this.tuneToken) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof DOMException && err.name === 'NotAllowedError') {
          // Autoplay blocked before gesture; clear tunedStation so next update retries.
          this.clearTuneTimer();
          this.tunedStation = null;
          return;
        }
        advance();
      });
    };

    tryAttempt(0);
  }

  private staticBurst(): void {
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.sharedNoise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1900, t);
    bp.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.10, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.095);
    src.connect(bp).connect(g).connect(this.fmFilter);
    src.start(t, Math.random() * 1.4);
    src.stop(t + 0.11);
  }

  dispose(): void {
    this.disposed = true;
    this.stopPlayback('off');
    try {
      this.corsSource?.disconnect();
      this.bus.disconnect();
      this.fmFilter.disconnect();
    } catch {
      /* ignore */
    }
  }
}
