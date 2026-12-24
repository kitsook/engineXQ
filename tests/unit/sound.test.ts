import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundManager, soundManager } from '@/core/audio/soundEffects';
import { fromIccsSquare } from '@/core/xiangqi';
import { useGameStore } from '@/store/gameStore';
import { useUiStore } from '@/store/uiStore';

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
  baseLatency = 0;
  sampleRate = 44100;
  destination = {};
  options: AudioContextOptions | undefined;
  oscillators: MockOscillator[] = [];
  bufferSourcesStarted: number[] = [];
  filtersCreated = 0;
  resumeCalls = 0;
  suspendCalls = 0;
  private resumeResolver: (() => void) | null = null;
  autoResolveResume = true;

  constructor(options?: AudioContextOptions) {
    this.options = options;
  }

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

  suspend = vi.fn(() => {
    this.suspendCalls += 1;
    this.state = 'suspended';
    return Promise.resolve();
  });

  resolvePendingResume(): void {
    this.resumeResolver?.();
    this.resumeResolver = null;
  }
}

describe('SoundManager', () => {
  let fakeCtx: FakeAudioContext | null = null;
  let listeners = new Map<string, Set<EventListener>>();
  let docListeners = new Map<string, Set<EventListener>>();
  let visibilityState: DocumentVisibilityState = 'visible';
  let audioSession: { type: string };

  beforeEach(() => {
    fakeCtx = null;
    listeners = new Map();
    docListeners = new Map();
    visibilityState = 'visible';
    audioSession = { type: 'auto' };

    const mockWindow = {
      AudioContext: class {
        constructor(options?: AudioContextOptions) {
          fakeCtx = new FakeAudioContext(options);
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

    const mockDocument = {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener: vi.fn((type: string, cb: EventListener) => {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type)!.add(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: EventListener) => {
        docListeners.get(type)?.delete(cb);
      }),
    };

    vi.stubGlobal('window', mockWindow);
    vi.stubGlobal('document', mockDocument);
    vi.stubGlobal('navigator', { audioSession });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('unlocks with playback latencyHint and ambient audioSession without keepalive or idle suspend cycling', async () => {
    vi.useFakeTimers();
    const sm = new SoundManager();
    expect(listeners.get('click')?.size).toBe(1);

    // Simulate user clicking anywhere in the UI
    for (const cb of listeners.get('click') ?? []) {
      cb(new Event('click'));
    }
    await Promise.resolve();

    expect(fakeCtx).not.toBeNull();
    expect(fakeCtx!.options).toEqual({ latencyHint: 'playback' });
    expect(audioSession.type).toBe('ambient');
    expect(fakeCtx!.state).toBe('running');
    expect(fakeCtx!.bufferSourcesStarted).toEqual([0]);
    expect(listeners.get('click')?.size).toBe(0);
    // No keepalive oscillator started
    expect(fakeCtx!.oscillators).toHaveLength(0);

    // Stays silently open in the foreground (no periodic suspend/resume cycling over music)
    vi.advanceTimersByTime(30_000);
    expect(fakeCtx!.state).toBe('running');
    expect(fakeCtx!.suspendCalls).toBe(0);

    // First (cold-start) move prepends a brief 90ms sub-audible wake primer,
    // then plays the move tap without extra resume calls
    const resumeBeforeMove = fakeCtx!.resumeCalls;
    fakeCtx!.currentTime = 1.25;
    sm.play('move', true);

    expect(fakeCtx!.resumeCalls).toBe(resumeBeforeMove);
    const primerOscs = fakeCtx!.oscillators.filter((o) => o.type === 'sine');
    const tapOscs = fakeCtx!.oscillators.filter((o) => o.type === 'triangle');
    expect(primerOscs).toHaveLength(1);
    expect(primerOscs[0]!.start.mock.calls[0]?.[0]).toBeCloseTo(1.27, 6);
    expect(primerOscs[0]!.stop.mock.calls[0]?.[0]).toBeCloseTo(1.27 + 0.09 + 0.015 + 0.005, 6);
    expect(tapOscs).toHaveLength(2);
    expect(tapOscs[0]!.start.mock.calls[0]?.[0]).toBeCloseTo(1.27 + 0.09, 6);
    expect(tapOscs[1]!.start.mock.calls[0]?.[0]).toBeCloseTo(1.27 + 0.09 + 0.018, 6);
    expect(fakeCtx!.filtersCreated).toBe(2);
    expect(fakeCtx!.bufferSourcesStarted[0]).toBe(0);
    expect(fakeCtx!.bufferSourcesStarted[1]).toBeCloseTo(1.27 + 0.09, 6);
    expect(fakeCtx!.bufferSourcesStarted[2]).toBeCloseTo(1.27 + 0.09 + 0.018, 6);

    // Rapid follow-up move (within 800ms) skips the wake primer for zero extra delay
    vi.advanceTimersByTime(300);
    fakeCtx!.currentTime = 1.55;
    sm.play('move', true);
    expect(fakeCtx!.oscillators.filter((o) => o.type === 'sine')).toHaveLength(1);
    const allTapOscs = fakeCtx!.oscillators.filter((o) => o.type === 'triangle');
    expect(allTapOscs).toHaveLength(4);
    expect(allTapOscs[2]!.start.mock.calls[0]?.[0]).toBeCloseTo(1.57, 6);

    // After a pause (>800ms), next slow move prepends a fresh cold-start primer
    // while keeping the AudioContext open (no suspend cycling)
    vi.advanceTimersByTime(1000);
    expect(fakeCtx!.state).toBe('running');
    expect(fakeCtx!.suspendCalls).toBe(0);
    fakeCtx!.currentTime = 2.55;
    sm.play('move', true);
    expect(fakeCtx!.oscillators.filter((o) => o.type === 'sine')).toHaveLength(2);
    const latestTapOscs = fakeCtx!.oscillators.filter((o) => o.type === 'triangle');
    expect(latestTapOscs).toHaveLength(6);
    expect(latestTapOscs[4]!.start.mock.calls[0]?.[0]).toBeCloseTo(2.55 + 0.02 + 0.09, 6);
  });

  it('scales scheduling lookahead with AudioContext.baseLatency (capped at 60ms)', async () => {
    vi.useFakeTimers();
    const sm = new SoundManager();
    sm.unlock();
    await Promise.resolve();

    // Prime lastSoundAt so the next move is a rapid follow-up without cold-start primer
    fakeCtx!.baseLatency = 0.04;
    fakeCtx!.currentTime = 1.0;
    sm.play('move', true);

    vi.advanceTimersByTime(200);
    fakeCtx!.currentTime = 1.2;
    sm.play('move', true);
    // baseLatency 0.04 + margin 0.01 = 0.05s lookahead
    const tapOscs = fakeCtx!.oscillators.filter((o) => o.type === 'triangle');
    expect(tapOscs[2]!.start.mock.calls[0]?.[0]).toBeCloseTo(1.25, 6);

    // Very large baseLatency is capped at 0.06s so clicks remain responsive
    vi.advanceTimersByTime(200);
    fakeCtx!.baseLatency = 0.12;
    fakeCtx!.currentTime = 1.4;
    sm.play('move', true);
    const allTapOscs = fakeCtx!.oscillators.filter((o) => o.type === 'triangle');
    expect(allTapOscs[4]!.start.mock.calls[0]?.[0]).toBeCloseTo(1.46, 6);
  });

  it('keeps desktop stream warm during active MvM without suspending on pause', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { audioSession, userAgentData: { mobile: false } });
    const sm = new SoundManager();
    sm.unlock();
    await Promise.resolve();

    // Activate desktop MvM keep-warm
    fakeCtx!.currentTime = 1.0;
    sm.setKeepWarm(true);
    const keepaliveOscs = fakeCtx!.oscillators.filter((o) => o.type === 'sine');
    expect(keepaliveOscs).toHaveLength(1);
    expect(keepaliveOscs[0]!.frequency.setValueAtTime).toHaveBeenCalledWith(20, 1.0);
    expect(keepaliveOscs[0]!.start).toHaveBeenCalledWith(1.0);

    // Once keepalive has warmed the stream (>=150ms), even slow MvM moves (>800ms)
    // skip the cold-start primer and play cleanly at baseTime
    vi.advanceTimersByTime(1500);
    fakeCtx!.currentTime = 2.5;
    sm.play('move', true);
    expect(fakeCtx!.oscillators.filter((o) => o.type === 'sine')).toHaveLength(1);
    const tapOscs = fakeCtx!.oscillators.filter((o) => o.type === 'triangle');
    expect(tapOscs).toHaveLength(2);
    expect(tapOscs[0]!.start.mock.calls[0]?.[0]).toBeCloseTo(2.52, 6);

    // Hiding the tab tears down keepalive and suspends; returning visible resumes & re-warms
    visibilityState = 'hidden';
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'));
    }
    expect(keepaliveOscs[0]!.stop).toHaveBeenCalledTimes(1);
    expect(fakeCtx!.state).toBe('suspended');

    visibilityState = 'visible';
    fakeCtx!.currentTime = 5.0;
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'));
    }
    await Promise.resolve();
    expect(fakeCtx!.state).toBe('running');
    expect(fakeCtx!.oscillators.filter((o) => o.type === 'sine')).toHaveLength(2);

    // Pausing MvM tears down keepalive WITHOUT calling AudioContext.suspend()
    const suspendCountBeforePause = fakeCtx!.suspendCalls;
    sm.setKeepWarm(false);
    const secondKeepalive = fakeCtx!.oscillators.filter((o) => o.type === 'sine')[1]!;
    expect(secondKeepalive.stop).toHaveBeenCalledTimes(1);
    expect(fakeCtx!.state).toBe('running');
    expect(fakeCtx!.suspendCalls).toBe(suspendCountBeforePause);
  });

  it('skips keep-warm oscillator on mobile platforms to protect background music', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', {
      audioSession,
      userAgentData: { mobile: true },
      userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile',
    });
    const sm = new SoundManager();
    sm.unlock();
    await Promise.resolve();

    sm.setKeepWarm(true);
    expect(fakeCtx!.oscillators).toHaveLength(0);

    // Returning visible on mobile does NOT auto-resume AudioContext even while keepWarm is flagged
    visibilityState = 'hidden';
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'));
    }
    expect(fakeCtx!.state).toBe('suspended');

    visibilityState = 'visible';
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'));
    }
    await Promise.resolve();
    expect(fakeCtx!.state).toBe('suspended');
    expect(fakeCtx!.oscillators).toHaveLength(0);
  });

  it('suspends on mute and visibility hide, and waits for a gesture or sound after returning visible', async () => {
    const sm = new SoundManager();
    sm.unlock();
    await Promise.resolve();
    expect(fakeCtx!.state).toBe('running');

    // Hiding the tab suspends AudioContext immediately
    visibilityState = 'hidden';
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'));
    }
    expect(fakeCtx!.state).toBe('suspended');
    expect(fakeCtx!.suspendCalls).toBe(1);

    // Returning visible re-attaches unlock listeners without unsolicited auto-resume
    visibilityState = 'visible';
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'));
    }
    await Promise.resolve();
    expect(fakeCtx!.state).toBe('suspended');
    expect(listeners.get('click')?.size).toBe(1);

    // Next sound resumes cleanly and plays (with cold-start wake primer + 2 tap oscillators)
    fakeCtx!.currentTime = 2.0;
    sm.play('move', true);
    await Promise.resolve();
    expect(fakeCtx!.state).toBe('running');
    expect(fakeCtx!.oscillators.filter((o) => o.type === 'sine')).toHaveLength(1);
    expect(fakeCtx!.oscillators.filter((o) => o.type === 'triangle')).toHaveLength(2);

    // Muting suspends immediately
    sm.setMuted(true);
    expect(fakeCtx!.state).toBe('suspended');
    expect(fakeCtx!.suspendCalls).toBe(2);
  });

  it('aligns same-tick back-to-back sounds behind a single cold-start wake primer', async () => {
    const sm = new SoundManager();
    sm.unlock();
    await Promise.resolve();

    fakeCtx!.currentTime = 4.0;
    sm.play('move', true);
    sm.play('gameOver', true);

    // 1 primer sine (32 Hz) + 2 gameOver sines (392 Hz, 523.25 Hz)
    const sineOscs = fakeCtx!.oscillators.filter((o) => o.type === 'sine');
    expect(sineOscs).toHaveLength(3);
    expect(sineOscs[0]!.start.mock.calls[0]?.[0]).toBeCloseTo(4.02, 6);
    expect(sineOscs[1]!.start.mock.calls[0]?.[0]).toBeCloseTo(4.02 + 0.09, 6);
    expect(sineOscs[2]!.start.mock.calls[0]?.[0]).toBeCloseTo(4.02 + 0.09 + 0.14, 6);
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

    // Once resumed shortly after, capture schedules at the active currentTime
    fakeCtx!.currentTime = 0.5;
    fakeCtx!.resolvePendingResume();
    await Promise.resolve();

    const tapOscs = fakeCtx!.oscillators.slice(oscBefore).filter((o) => o.type === 'triangle');
    expect(tapOscs).toHaveLength(2);
    expect(tapOscs[0]!.start.mock.calls[0]?.[0]).toBeCloseTo(0.52 + 0.09, 6);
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

    // Stale move sound must not burst late
    expect(fakeCtx!.oscillators.slice(oscBefore)).toHaveLength(0);
  });

  it('does not create an AudioContext or play sound when muted or hidden', () => {
    const sm = new SoundManager();
    sm.setMuted(true);
    sm.unlock();
    sm.play('move', false);
    expect(fakeCtx).toBeNull();

    sm.setMuted(false);
    visibilityState = 'hidden';
    sm.unlock();
    sm.play('move', true);
    expect(fakeCtx).toBeNull();
  });
});

describe('Move log & history navigation sounds', () => {
  beforeEach(() => {
    useGameStore.getState().newGame();
    useGameStore.getState().setVariationMode('branch');
    if (!useUiStore.getState().soundEnabled) {
      useUiStore.getState().toggleSound();
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (!useUiStore.getState().soundEnabled) {
      useUiStore.getState().toggleSound();
    }
  });

  it('plays appropriate sounds when stepping forward, backward, and jumping across the move log', () => {
    const playSpy = vi.spyOn(soundManager, 'play').mockImplementation(() => undefined);

    // 1. Red cannon h2->e2 (move), Black cannon h7->e7 (move, acts as screen on e-file)
    expect(useGameStore.getState().makeMove(fromIccsSquare('h2')!, fromIccsSquare('e2')!)).toBe(true);
    expect(useGameStore.getState().makeMove(fromIccsSquare('h7')!, fromIccsSquare('e7')!)).toBe(true);
    // 2. Red cannon b2->b9 captures Black horse at b9 (non-check capture)
    expect(useGameStore.getState().makeMove(fromIccsSquare('b2')!, fromIccsSquare('b9')!)).toBe(true);
    // 3. Black chariot a9->b9 recaptures Red cannon (capture)
    expect(useGameStore.getState().makeMove(fromIccsSquare('a9')!, fromIccsSquare('b9')!)).toBe(true);
    // 4. Red cannon e2->e6 captures pawn and gives check over Black's cannon at e7
    expect(useGameStore.getState().makeMove(fromIccsSquare('e2')!, fromIccsSquare('e6')!)).toBe(true);

    const mainLine = useGameStore.getState().getMainLine();
    const [root, n1, n2, n3, n4, n5] = mainLine;
    expect(mainLine).toHaveLength(6);

    playSpy.mockClear();

    // Step backward through the move log -> plays 'move' each time
    useGameStore.getState().goBack(); // n5 -> n4
    useGameStore.getState().goBack(); // n4 -> n3
    expect(playSpy.mock.calls).toEqual([
      ['move', true],
      ['move', true],
    ]);

    playSpy.mockClear();

    // goToStart jumps back to root -> plays 'move'; calling again at root is silent
    useGameStore.getState().goToStart();
    useGameStore.getState().goToStart();
    useGameStore.getState().goBack();
    expect(playSpy.mock.calls).toEqual([['move', true]]);

    playSpy.mockClear();

    // Step forward through quiet move, quiet move, capture, capture, check
    useGameStore.getState().goForward(0); // n1: quiet move
    useGameStore.getState().redo(); // n2: quiet move
    useGameStore.getState().goForward(0); // n3: capture
    useGameStore.getState().goForward(0); // n4: capture
    useGameStore.getState().goForward(0); // n5: check
    // Stepping past the end is silent
    useGameStore.getState().goForward(0);
    useGameStore.getState().goToEnd();
    expect(playSpy.mock.calls).toEqual([
      ['move', true],
      ['move', true],
      ['capture', true],
      ['capture', true],
      ['check', true],
    ]);

    playSpy.mockClear();

    // Clicking the already-active node is silent
    useGameStore.getState().goToNode(n5!.id);
    expect(playSpy).not.toHaveBeenCalled();

    // Clicking backward in the move log (n5 -> n3, n3 -> root) plays 'move'
    useGameStore.getState().goToNode(n3!.id);
    useGameStore.getState().goToNode(root!.id);
    expect(playSpy.mock.calls).toEqual([
      ['move', true],
      ['move', true],
    ]);

    playSpy.mockClear();

    // Jumping forward via goToNode / goToEnd plays the destination move's sound
    useGameStore.getState().goToNode(n3!.id); // capture
    useGameStore.getState().goToEnd(); // n5: check
    expect(playSpy.mock.calls).toEqual([
      ['capture', true],
      ['check', true],
    ]);

    // Multi-ply undo(2) plays a single 'move' sound
    playSpy.mockClear();
    expect(useGameStore.getState().undo(2)).toBe(true);
    expect(useGameStore.getState().currentNodeId).toBe(n3!.id);
    expect(playSpy.mock.calls).toEqual([['move', true]]);

    // Respects muted setting
    useUiStore.getState().toggleSound();
    playSpy.mockClear();
    useGameStore.getState().goForward(0);
    expect(playSpy.mock.calls).toEqual([['capture', false]]);

    // Ensure variables referenced for clarity
    expect(n1 && n2 && n4).toBeTruthy();
  });

  it('plays gameOver sound when stepping forward onto a checkmate move', () => {
    const playSpy = vi.spyOn(soundManager, 'play').mockImplementation(() => undefined);

    // Simple back-rank checkmate position: Red rook delivers checkmate a8->a9
    useGameStore.getState().newGame('4k4/9/4R4/9/9/9/9/9/9/R3K4 w - - 0 1');
    expect(useGameStore.getState().makeMove(fromIccsSquare('a0')!, fromIccsSquare('a9')!)).toBe(true);
    expect(useGameStore.getState().status.state).toBe('checkmate');

    playSpy.mockClear();
    useGameStore.getState().goBack();
    useGameStore.getState().goForward(0);
    expect(playSpy.mock.calls).toEqual([
      ['move', true],
      ['gameOver', true],
    ]);
  });
});
