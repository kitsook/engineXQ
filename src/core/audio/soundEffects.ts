export type SoundKind = 'move' | 'capture' | 'check' | 'gameOver';

class SoundManager {
  private ctx: AudioContext | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  play(kind: SoundKind, enabled: boolean): void {
    if (!enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    switch (kind) {
      case 'move':
        this.playWoodTap(ctx, now, 220, 0.18, 0.07);
        break;
      case 'capture':
        this.playWoodTap(ctx, now, 175, 0.28, 0.09);
        this.playWoodTap(ctx, now + 0.045, 310, 0.16, 0.06);
        break;
      case 'check':
        this.playWoodTap(ctx, now, 240, 0.22, 0.07);
        this.playTone(ctx, now + 0.04, 660, 0.14, 0.18, 'triangle');
        this.playTone(ctx, now + 0.12, 880, 0.12, 0.22, 'triangle');
        break;
      case 'gameOver':
        this.playTone(ctx, now, 392, 0.16, 0.28, 'sine');
        this.playTone(ctx, now + 0.14, 523.25, 0.16, 0.42, 'sine');
        break;
    }
  }

  private playWoodTap(
    ctx: AudioContext,
    startTime: number,
    baseFreq: number,
    volume: number,
    duration: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq * 1.4, startTime);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, startTime + duration);

    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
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
