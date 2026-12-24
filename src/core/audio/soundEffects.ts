export type SoundKind = 'move' | 'capture' | 'check' | 'gameOver';

interface NavigatorWithAudioHints extends Navigator {
  audioSession?: { type: string };
  userAgentData?: { mobile?: boolean };
}

const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'click', 'touchend', 'keydown'] as const;
const RESUME_STALE_MS = 400;
const MIN_SCHEDULE_LEAD_S = 0.02;
const MAX_SCHEDULE_LEAD_S = 0.06;
const SCHEDULE_LEAD_MARGIN_S = 0.01;
const COLD_START_GAP_MS = 800;
const PRIMER_LEAD_S = 0.09;
const PRIMER_FADE_IN_S = 0.01;
const PRIMER_FADE_OUT_S = 0.015;
const PRIMER_GAIN = 0.003;
const PRIMER_FREQ_HZ = 32;
const KEEPALIVE_FREQ_HZ = 20;
const KEEPALIVE_GAIN = 0.0015;
const KEEPALIVE_FADE_S = 0.015;
const KEEP_WARM_READY_MS = 150;

function isMobilePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as NavigatorWithAudioHints;
  if (typeof nav.userAgentData?.mobile === 'boolean') {
    return nav.userAgentData.mobile;
  }
  const ua = navigator.userAgent ?? '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) {
    return true;
  }
  // iPadOS Safari reports a Macintosh UA with multi-touch support.
  if (
    /Macintosh/i.test(ua) &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1
  ) {
    return true;
  }
  return false;
}

export class SoundManager {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private noiseBufferCtx: AudioContext | null = null;
  private keepaliveOsc: OscillatorNode | null = null;
  private keepaliveGain: GainNode | null = null;
  private keepaliveCtx: AudioContext | null = null;
  private keepaliveStartedAt = 0;
  private keepWarm = false;
  private lastSoundAt = 0;
  private primerLeadUntilCtxTime = 0;
  private muted = false;
  private unlockListenersAttached = false;
  private visibilityListenerAttached = false;

  constructor() {
    this.attachUnlockListeners();
    this.attachVisibilityListener();
  }

  private readonly handleUserGesture = (): void => {
    this.unlock();
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      this.teardownKeepalive();
      this.resetColdStartTracking();
      this.suspendContext(this.ctx);
    } else {
      if (this.ctx && this.ctx.state !== 'running') {
        this.attachUnlockListeners();
      }
      if (
        this.keepWarm &&
        !this.muted &&
        !isMobilePlatform() &&
        this.ctx &&
        this.ctx.state !== 'closed'
      ) {
        this.setKeepWarm(true);
      }
    }
  };

  private resetColdStartTracking(): void {
    this.lastSoundAt = 0;
    this.primerLeadUntilCtxTime = 0;
  }

  private attachVisibilityListener(): void {
    if (this.visibilityListenerAttached || typeof document === 'undefined') return;
    if (typeof document.addEventListener !== 'function') return;
    this.visibilityListenerAttached = true;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private suspendContext(ctx: AudioContext | null): void {
    if (!ctx || ctx.state !== 'running' || typeof ctx.suspend !== 'function') return;
    try {
      const suspendPromise = ctx.suspend();
      if (suspendPromise && typeof suspendPromise.catch === 'function') {
        void suspendPromise.catch(() => undefined);
      }
    } catch {
      // Ignore suspend errors
    }
  }

  /**
   * Hint iOS Safari (17+) to mix Web Audio politely with background music
   * instead of interrupting, ducking, or reconfiguring the OS audio session.
   */
  private configureAudioSession(): void {
    if (typeof navigator === 'undefined') return;
    const audioSession = (navigator as NavigatorWithAudioHints).audioSession;
    if (!audioSession || audioSession.type === 'ambient') return;
    try {
      audioSession.type = 'ambient';
    } catch {
      // Ignore browsers with read-only or unsupported audioSession
    }
  }

  /**
   * Keeps desktop OS/DAC/HDMI audio pipelines from entering silence-gate sleep
   * between automatic MvM moves using a sub-audible (-56.5 dBFS, 20 Hz) signal.
   * Intentionally skipped on mobile platforms so background music playback and
   * battery usage remain completely untouched.
   */
  private ensureKeepalive(ctx: AudioContext): void {
    if (this.muted || isMobilePlatform()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (ctx.state !== 'running') return;
    if (this.keepaliveOsc && this.keepaliveCtx === ctx) return;

    this.teardownKeepalive();
    if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') return;

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const startTime = ctx.currentTime;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(KEEPALIVE_FREQ_HZ, startTime);
      gain.gain.setValueAtTime(0.0001, startTime);
      if (typeof gain.gain.linearRampToValueAtTime === 'function') {
        gain.gain.linearRampToValueAtTime(KEEPALIVE_GAIN, startTime + KEEPALIVE_FADE_S);
      } else {
        gain.gain.setValueAtTime(KEEPALIVE_GAIN, startTime);
      }
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startTime);
      this.keepaliveOsc = osc;
      this.keepaliveGain = gain;
      this.keepaliveCtx = ctx;
      this.keepaliveStartedAt = Date.now();
    } catch {
      this.teardownKeepalive();
    }
  }

  private teardownKeepalive(): void {
    if (this.keepaliveOsc) {
      try {
        this.keepaliveOsc.stop();
        this.keepaliveOsc.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
      this.keepaliveOsc = null;
    }
    if (this.keepaliveGain) {
      try {
        this.keepaliveGain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.keepaliveGain = null;
    }
    this.keepaliveCtx = null;
    this.keepaliveStartedAt = 0;
  }

  /**
   * Keeps the desktop audio stream continuously warm strictly during active
   * auto-play (such as MvM) without cycling AudioContext.suspend() when paused.
   * No-op on mobile platforms so background music mixing stays undisturbed.
   */
  setKeepWarm(active: boolean): void {
    this.keepWarm = active;
    if (!active) {
      this.teardownKeepalive();
      return;
    }
    if (this.muted || isMobilePlatform()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    if (ctx.state === 'running') {
      this.ensureKeepalive(ctx);
      return;
    }
    try {
      const resumePromise = ctx.resume();
      if (resumePromise && typeof resumePromise.then === 'function') {
        void resumePromise
          .then(() => {
            if (this.ctx !== ctx || ctx.state !== 'running') return;
            if (
              !this.keepWarm ||
              this.muted ||
              isMobilePlatform() ||
              (typeof document !== 'undefined' && document.visibilityState === 'hidden')
            ) {
              return;
            }
            this.detachUnlockListeners();
            this.ensureKeepalive(ctx);
          })
          .catch(() => undefined);
      }
    } catch {
      // Ignore autoplay errors until a valid gesture unlocks audio
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.teardownKeepalive();
      this.resetColdStartTracking();
      this.suspendContext(this.ctx);
    } else if (this.keepWarm && !isMobilePlatform() && this.ctx && this.ctx.state !== 'closed') {
      this.setKeepWarm(true);
    }
  }

  private attachUnlockListeners(): void {
    if (this.unlockListenersAttached || typeof window === 'undefined') return;
    if (typeof window.addEventListener !== 'function') return;
    this.unlockListenersAttached = true;
    for (const evt of UNLOCK_EVENTS) {
      window.addEventListener(evt, this.handleUserGesture, { capture: true, passive: true });
    }
  }

  private detachUnlockListeners(): void {
    if (!this.unlockListenersAttached || typeof window === 'undefined') return;
    if (typeof window.removeEventListener !== 'function') return;
    this.unlockListenersAttached = false;
    for (const evt of UNLOCK_EVENTS) {
      window.removeEventListener(evt, this.handleUserGesture, { capture: true });
    }
  }

  private getOrCreateContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    this.configureAudioSession();
    if (!this.ctx || this.ctx.state === 'closed') {
      this.teardownKeepalive();
      this.resetColdStartTracking();
      try {
        // Use 'playback' latency so mobile OSes stay on the standard media-playback
        // mixer path with larger buffers (preventing crackles over background music
        // and buffer underruns during WASM engine CPU spikes).
        this.ctx = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        this.ctx = new AudioCtx();
      }
    }
    return this.ctx;
  }

  /**
   * Synchronously creates and resumes the Web Audio context during a user gesture
   * so subsequent asynchronous engine moves (HvM / MvM) play reliably.
   * Keeps the context open silently while foregrounded (zero active nodes) and
   * only suspends when muted or when the page becomes hidden, avoiding repeated
   * OS audio-route renegotiation glitches over mobile background music.
   */
  unlock(): void {
    if (this.muted) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const ctx = this.getOrCreateContext();
    if (!ctx) return;

    if (ctx.state === 'running') {
      this.detachUnlockListeners();
      if (this.keepWarm) {
        this.ensureKeepalive(ctx);
      }
      return;
    }

    // Play a 1-sample silent buffer to satisfy WebKit/iOS Safari unlock requirements.
    if (
      typeof ctx.createBuffer === 'function' &&
      typeof ctx.createBufferSource === 'function'
    ) {
      try {
        const buffer = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        // Ignore if the browser disallows playback prior to resume
      }
    }

    try {
      const resumePromise = ctx.resume();
      if (resumePromise && typeof resumePromise.then === 'function') {
        void resumePromise
          .then(() => {
            if (this.ctx !== ctx || ctx.state !== 'running') return;
            if (
              this.muted ||
              (typeof document !== 'undefined' && document.visibilityState === 'hidden')
            ) {
              this.suspendContext(ctx);
              return;
            }
            this.detachUnlockListeners();
            if (this.keepWarm) {
              this.ensureKeepalive(ctx);
            }
          })
          .catch(() => undefined);
      }
    } catch {
      // Ignore autoplay errors until a valid gesture unlocks audio
    }
  }

  play(kind: SoundKind, enabled: boolean): void {
    if (!enabled) {
      this.setMuted(true);
      return;
    }
    this.muted = false;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const ctx = this.getOrCreateContext();
    if (!ctx) return;

    if (ctx.state === 'running') {
      this.detachUnlockListeners();
      if (this.keepWarm) {
        this.ensureKeepalive(ctx);
      }
      this.schedule(ctx, kind);
      return;
    }

    // Ensure gesture listeners are active if the browser suspended or interrupted audio.
    this.attachUnlockListeners();

    const requestedAt = Date.now();
    try {
      const resumePromise = ctx.resume();
      if (resumePromise && typeof resumePromise.then === 'function') {
        void resumePromise
          .then(() => {
            if (this.ctx !== ctx || ctx.state !== 'running') return;
            if (
              this.muted ||
              (typeof document !== 'undefined' && document.visibilityState === 'hidden')
            ) {
              this.suspendContext(ctx);
              return;
            }
            this.detachUnlockListeners();
            if (this.keepWarm) {
              this.ensureKeepalive(ctx);
            }
            // Do not burst queued sounds if resume only resolved much later on another click.
            if (Date.now() - requestedAt > RESUME_STALE_MS) {
              return;
            }
            this.schedule(ctx, kind);
          })
          .catch(() => undefined);
      }
    } catch {
      // Ignore autoplay rejections
    }
  }

  /**
   * Computes a safe scheduling lookahead ahead of `ctx.currentTime` that accounts
   * for larger render buffers under `latencyHint: 'playback'` (commonly 20-50 ms),
   * preventing attacks, noise transients, and wake primers from landing in the past.
   */
  private getScheduleLeadS(ctx: AudioContext): number {
    const baseLatency =
      typeof ctx.baseLatency === 'number' && Number.isFinite(ctx.baseLatency) && ctx.baseLatency > 0
        ? ctx.baseLatency
        : 0;
    return Math.min(
      MAX_SCHEDULE_LEAD_S,
      Math.max(MIN_SCHEDULE_LEAD_S, baseLatency + SCHEDULE_LEAD_MARGIN_S),
    );
  }

  private schedule(ctx: AudioContext, kind: SoundKind): void {
    const nowMs = Date.now();
    const isStreamWarm =
      this.keepaliveOsc !== null &&
      this.keepaliveCtx === ctx &&
      nowMs - this.keepaliveStartedAt >= KEEP_WARM_READY_MS;
    const isColdStart =
      !isStreamWarm && (this.lastSoundAt === 0 || nowMs - this.lastSoundAt > COLD_START_GAP_MS);
    this.lastSoundAt = nowMs;

    const baseTime = ctx.currentTime + this.getScheduleLeadS(ctx);
    let now = baseTime;
    if (isColdStart) {
      this.playWakePrimer(ctx, baseTime);
      now = baseTime + PRIMER_LEAD_S;
      this.primerLeadUntilCtxTime = now;
    } else if (this.primerLeadUntilCtxTime > baseTime) {
      now = this.primerLeadUntilCtxTime;
    }

    switch (kind) {
      case 'move':
        // Thick, low hardwood knock + warm hollow-board settle resonance
        this.playWoodTap(ctx, now, 210, 740, 0.58, 0.14);
        this.playWoodTap(ctx, now + 0.018, 150, 500, 0.36, 0.13);
        break;
      case 'capture':
        // Piece-on-piece hardwood clack + heavy landing thud
        this.playWoodTap(ctx, now, 310, 1250, 0.6, 0.1);
        this.playWoodTap(ctx, now + 0.052, 185, 620, 0.68, 0.145);
        break;
      case 'check':
        this.playWoodTap(ctx, now, 230, 820, 0.54, 0.12);
        this.playTone(ctx, now + 0.045, 660, 0.26, 0.18, 'triangle');
        this.playTone(ctx, now + 0.125, 880, 0.24, 0.22, 'triangle');
        break;
      case 'gameOver':
        this.playTone(ctx, now, 392, 0.28, 0.28, 'sine');
        this.playTone(ctx, now + 0.14, 523.25, 0.28, 0.42, 'sine');
        break;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer && this.noiseBufferCtx === ctx) {
      return this.noiseBuffer;
    }
    if (typeof ctx.createBuffer !== 'function') return null;

    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.max(1, Math.floor(sampleRate * 0.04));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    if (typeof buffer.getChannelData === 'function') {
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        // Fast exponentially decaying noise burst for natural wood-on-wood impact
        const env = Math.exp((-i / length) * 6);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }

    this.noiseBuffer = buffer;
    this.noiseBufferCtx = ctx;
    return buffer;
  }

  /**
   * Plays a brief sub-audible (~-50 dBFS, 32 Hz) smoothly faded pulse right
   * before a cold-start sound to wake desktop DAC/HDMI/Bluetooth silence gates
   * when no continuous desktop MvM keep-warm stream is active.
   */
  private playWakePrimer(ctx: AudioContext, startTime: number): void {
    if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const fadeOutStart = startTime + PRIMER_LEAD_S;
    const endTime = fadeOutStart + PRIMER_FADE_OUT_S;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(PRIMER_FREQ_HZ, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    if (typeof gain.gain.linearRampToValueAtTime === 'function') {
      gain.gain.linearRampToValueAtTime(PRIMER_GAIN, startTime + PRIMER_FADE_IN_S);
      gain.gain.setValueAtTime(PRIMER_GAIN, fadeOutStart);
      gain.gain.linearRampToValueAtTime(0.0001, endTime);
    } else {
      gain.gain.setValueAtTime(PRIMER_GAIN, startTime);
    }

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(endTime + 0.005);
  }

  private playWoodTap(
    ctx: AudioContext,
    startTime: number,
    bodyFreq: number,
    clickFreq: number,
    volume: number,
    duration: number,
  ): void {
    // 1. Thick hardwood body resonance
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(bodyFreq * 1.28, startTime);
    osc.frequency.exponentialRampToValueAtTime(bodyFreq * 0.52, startTime + duration);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume * 0.85, startTime + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);

    // 2. Warm low-mid hardwood impact transient
    const noiseBuffer = this.getNoiseBuffer(ctx);
    if (
      noiseBuffer &&
      typeof ctx.createBufferSource === 'function' &&
      typeof ctx.createBiquadFilter === 'function'
    ) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(clickFreq, startTime);
      filter.Q.setValueAtTime(1.4, startTime);

      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(volume * 0.72, startTime);
      clickGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.036);

      src.connect(filter);
      filter.connect(clickGain);
      clickGain.connect(ctx.destination);
      src.start(startTime);
      src.stop(startTime + 0.04);
    }
  }

  private playTone(
    ctx: AudioContext,
    startTime: number,
    freq: number,
    volume: number,
    duration: number,
    type: OscillatorType,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}

export const soundManager = new SoundManager();
