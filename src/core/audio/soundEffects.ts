export type SoundKind = 'move' | 'capture' | 'check' | 'gameOver';

const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'click', 'touchend', 'keydown'] as const;
const RESUME_STALE_MS = 400;

export class SoundManager {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private noiseBufferCtx: AudioContext | null = null;
  private keepaliveOsc: OscillatorNode | null = null;
  private keepaliveGain: GainNode | null = null;
  private keepaliveCtx: AudioContext | null = null;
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
    } else if (!this.muted && this.ctx && this.ctx.state === 'running') {
      this.ensureKeepalive(this.ctx);
    }
  };

  private attachVisibilityListener(): void {
    if (this.visibilityListenerAttached || typeof document === 'undefined') return;
    if (typeof document.addEventListener !== 'function') return;
    this.visibilityListenerAttached = true;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  /**
   * Keeps the OS/Bluetooth/HDMI audio output stream continuously warm with a
   * sub-audible (-60 dBFS, 20 Hz) signal while the tab is visible and sound is
   * active, preventing hardware wake-up gates from swallowing short wood taps.
   */
  private ensureKeepalive(ctx: AudioContext): void {
    if (this.muted) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (ctx.state !== 'running') return;
    if (this.keepaliveOsc && this.keepaliveCtx === ctx) return;

    this.teardownKeepalive();
    if (typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') return;

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(20, ctx.currentTime);
      // ~ -60 dBFS: inaudible and below browser tab-speaker threshold, yet non-zero in 16-bit PCM
      gain.gain.setValueAtTime(0.0015, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      this.keepaliveOsc = osc;
      this.keepaliveGain = gain;
      this.keepaliveCtx = ctx;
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
  }

  stopKeepalive(): void {
    this.muted = true;
    this.teardownKeepalive();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.teardownKeepalive();
    } else if (this.ctx && this.ctx.state === 'running') {
      this.ensureKeepalive(this.ctx);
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
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  /**
   * Synchronously creates and resumes the Web Audio context during a user gesture
   * so subsequent asynchronous engine moves (HvM / MvM) play reliably.
   */
  unlock(): void {
    const ctx = this.getOrCreateContext();
    if (!ctx) return;

    if (ctx.state === 'running') {
      this.detachUnlockListeners();
      this.ensureKeepalive(ctx);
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
            if (this.ctx === ctx && ctx.state === 'running') {
              this.detachUnlockListeners();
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
      this.stopKeepalive();
      return;
    }
    this.muted = false;
    const ctx = this.getOrCreateContext();
    if (!ctx) return;

    if (ctx.state === 'running') {
      this.ensureKeepalive(ctx);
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
            this.detachUnlockListeners();
            this.ensureKeepalive(ctx);
            // Do not burst queued sounds if resume only resolved much later on another click.
            if (Date.now() - requestedAt > RESUME_STALE_MS) return;
            this.schedule(ctx, kind);
          })
          .catch(() => undefined);
      }
    } catch {
      // Ignore autoplay rejections
    }
  }

  private schedule(ctx: AudioContext, kind: SoundKind): void {
    const now = ctx.currentTime + 0.005;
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
