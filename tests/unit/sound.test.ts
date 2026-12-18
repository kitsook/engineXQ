import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundManager } from '@/core/audio/soundEffects';

interface MockOscillator {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

class FakeAudioContext {
  state: AudioContextState = 'suspended';
  currentTime = 0;
  sampleRate = 44100;
  destination = {};
  oscillators: MockOscillator[] = [];
  bufferSourcesStarted: number[] = [];
  filtersCreated = 0;
  resumeCalls = 0;
  private resumeResolver: (() => void) | null = null;
  autoResolveResume = true;

  createOscillator = vi.fn(() => {
    const osc: MockOscillator = {
      type: 'sine',
      frequency: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    this.oscillators.push(osc);
    return osc;
  });

  createGain = vi.fn(() => ({
    gain: {
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));

  createBuffer = vi.fn((_channels: number, length: number) => ({
    getChannelData: () => new Float32Array(length),
  }));

  createBiquadFilter = vi.fn(() => {
    this.filtersCreated += 1;
    return {
      type: 'lowpass' as BiquadFilterType,
      frequency: { setValueAtTime: vi.fn() },
      Q: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
    };
  });

  createBufferSource = vi.fn(() => ({
    buffer: null as unknown,
    connect: vi.fn(),
    start: vi.fn((when = 0) => {
      this.bufferSourcesStarted.push(when);
    }),
    stop: vi.fn(),
  }));

  resume = vi.fn(() => {
    this.resumeCalls += 1;
    if (this.autoResolveResume) {
      this.state = 'running';
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.resumeResolver = () => {
        this.state = 'running';
        resolve();
      };
    });
  });

  resolvePendingResume(): void {
    this.resumeResolver?.();
    this.resumeResolver = null;
  }
}

describe('SoundManager', () => {
  let fakeCtx: FakeAudioContext | null = null;
  let listeners = new Map<string, Set<EventListener>>();

  beforeEach(() => {
    fakeCtx = null;
    listeners = new Map();

    const mockWindow = {
      AudioContext: class {
        constructor() {
          fakeCtx = new FakeAudioContext();
          return fakeCtx;
        }
      },
      addEventListener: vi.fn((type: string, cb: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: EventListener) => {
        listeners.get(type)?.delete(cb);
      }),
    };

    vi.stubGlobal('window', mockWindow);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('unlocks AudioContext on first user gesture so later async AI moves play immediately', async () => {
    const sm = new SoundManager();
    expect(listeners.get('click')?.size).toBe(1);

    // Simulate user clicking "Play" in AI vs AI
    for (const cb of listeners.get('click') ?? []) {
      cb(new Event('click'));
    }
    await Promise.resolve();

    expect(fakeCtx).not.toBeNull();
    expect(fakeCtx!.state).toBe('running');
    expect(fakeCtx!.bufferSourcesStarted).toEqual([0]);
    expect(listeners.get('click')?.size).toBe(0);
    // Keepalive oscillator started once context is running
    expect(fakeCtx!.oscillators).toHaveLength(1);
    const keepaliveOsc = fakeCtx!.oscillators[0]!;
    expect(keepaliveOsc.type).toBe('sine');

    // Later async AI move plays immediately with impact + settle wood taps and filtered click transients
    fakeCtx!.currentTime = 1.25;
    sm.play('move', true);
    expect(fakeCtx!.oscillators).toHaveLength(3);
    expect(fakeCtx!.oscillators[1]!.start).toHaveBeenCalledWith(1.255);
    expect(fakeCtx!.oscillators[2]!.start).toHaveBeenCalledWith(1.255 + 0.018);
    expect(fakeCtx!.filtersCreated).toBe(2);
    expect(fakeCtx!.bufferSourcesStarted).toEqual([0, 1.255, 1.255 + 0.018]);

    // Muting stops and disconnects the keepalive oscillator
    sm.setMuted(true);
    expect(keepaliveOsc.stop).toHaveBeenCalledTimes(1);
    expect(keepaliveOsc.disconnect).toHaveBeenCalledTimes(1);
  });

  it('waits for AudioContext.resume() before scheduling instead of clipping at time 0', async () => {
    const sm = new SoundManager();
    sm.unlock();
    expect(fakeCtx).not.toBeNull();

    // Simulate a browser that left AudioContext suspended until resume completes
    fakeCtx!.state = 'suspended';
    fakeCtx!.autoResolveResume = false;
    fakeCtx!.currentTime = 0;
    const oscBefore = fakeCtx!.oscillators.length;

    sm.play('capture', true);
    // Must not schedule oscillators while still suspended
    expect(fakeCtx!.oscillators).toHaveLength(oscBefore);

    // Once resumed shortly after, keepalive starts and capture schedules at the active currentTime
    fakeCtx!.currentTime = 0.5;
    fakeCtx!.resolvePendingResume();
    await Promise.resolve();

    const tapOscs = fakeCtx!.oscillators.slice(oscBefore).filter((o) => o.type === 'triangle');
    expect(tapOscs).toHaveLength(2);
    expect(tapOscs[0]!.start).toHaveBeenCalledWith(0.505);
  });

  it('drops stale sounds if AudioContext only resumes long after the move', async () => {
    vi.useFakeTimers();
    const sm = new SoundManager();
    sm.unlock();
    fakeCtx!.state = 'suspended';
    fakeCtx!.autoResolveResume = false;
    const oscBefore = fakeCtx!.oscillators.length;

    sm.play('move', true);
    expect(fakeCtx!.oscillators).toHaveLength(oscBefore);

    // Simulate audio remaining blocked for 1 second before another gesture unlocks it
    vi.advanceTimersByTime(1000);
    fakeCtx!.resolvePendingResume();
    await Promise.resolve();

    // Keepalive may start once resumed, but the stale wood-tap move sound must be dropped
    const tapOscs = fakeCtx!.oscillators.slice(oscBefore).filter((o) => o.type === 'triangle');
    expect(tapOscs).toHaveLength(0);
  });

  it('does not create an AudioContext or play sound when muted', () => {
    const sm = new SoundManager();
    sm.play('move', false);
    expect(fakeCtx).toBeNull();
  });
});
