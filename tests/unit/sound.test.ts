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
  sampleRate = 44100;
  destination = {};
  oscillators: MockOscillator[] = [];
  bufferSourcesStarted: number[] = [];
  filtersCreated = 0;
  resumeCalls = 0;
  suspendCalls = 0;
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

  beforeEach(() => {
    fakeCtx = null;
    listeners = new Map();
    docListeners = new Map();
    visibilityState = 'visible';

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
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('unlocks AudioContext on first user gesture without continuous idle audio, then auto-suspends', async () => {
    vi.useFakeTimers();
    const sm = new SoundManager();
    expect(listeners.get('click')?.size).toBe(1);

    // Simulate user clicking anywhere in the UI
    for (const cb of listeners.get('click') ?? []) {
      cb(new Event('click'));
    }
    await Promise.resolve();

    expect(fakeCtx).not.toBeNull();
    expect(fakeCtx!.state).toBe('running');
    expect(fakeCtx!.bufferSourcesStarted).toEqual([0]);
    expect(listeners.get('click')?.size).toBe(0);
    // No keepalive oscillator started for an unrelated UI tap
    expect(fakeCtx!.oscillators).toHaveLength(0);

    // Auto-suspends cleanly if no sound is played shortly after unlock
    vi.advanceTimersByTime(1600);
    expect(fakeCtx!.state).toBe('suspended');
    expect(fakeCtx!.suspendCalls).toBe(1);

    // Later async AI move resumes context, plays wood tap, warms briefly, then suspends after cooldown
    fakeCtx!.currentTime = 1.25;
    sm.play('move', true);
    await Promise.resolve();

    const sineOscs = fakeCtx!.oscillators.filter((o) => o.type === 'sine');
    const tapOscs = fakeCtx!.oscillators.filter((o) => o.type === 'triangle');
    expect(sineOscs).toHaveLength(1);
    expect(tapOscs).toHaveLength(2);
    expect(tapOscs[0]!.start).toHaveBeenCalledWith(1.255);
    expect(tapOscs[1]!.start).toHaveBeenCalledWith(1.255 + 0.018);
    expect(fakeCtx!.filtersCreated).toBe(2);
    expect(fakeCtx!.bufferSourcesStarted).toEqual([0, 1.255, 1.255 + 0.018]);

    // Still warm during short cooldown (e.g. waiting for AI reply)
    vi.advanceTimersByTime(3000);
    expect(fakeCtx!.state).toBe('running');
    expect(sineOscs[0]!.stop).not.toHaveBeenCalled();

    // After 6s idle cooldown expires, keepalive stops and AudioContext suspends
    vi.advanceTimersByTime(3500);
    expect(sineOscs[0]!.stop).toHaveBeenCalledTimes(1);
    expect(sineOscs[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(fakeCtx!.state).toBe('suspended');
    expect(fakeCtx!.suspendCalls).toBe(2);
  });

  it('warms the audio stream on piece selection before the move lands, then cools down', async () => {
    vi.useFakeTimers();
    const sm = new SoundManager();
    sm.unlock();
    await Promise.resolve();
    vi.advanceTimersByTime(2000);
    expect(fakeCtx!.state).toBe('suspended');

    // User picks up a piece -> stream warms before drop
    sm.warmUp(true);
    await Promise.resolve();
    expect(fakeCtx!.state).toBe('running');
    expect(fakeCtx!.oscillators.filter((o) => o.type === 'sine')).toHaveLength(1);

    // 400ms later user drops the piece -> schedules synchronously with no extra resume call
    const resumeBeforeDrop = fakeCtx!.resumeCalls;
    vi.advanceTimersByTime(400);
    fakeCtx!.currentTime = 2.0;
    sm.play('move', true);
    expect(fakeCtx!.resumeCalls).toBe(resumeBeforeDrop);
    const tapOscs = fakeCtx!.oscillators.filter((o) => o.type === 'triangle');
    expect(tapOscs).toHaveLength(2);
    expect(tapOscs[0]!.start).toHaveBeenCalledWith(2.005);

    // Muting immediately tears down keepalive and suspends context
    sm.setMuted(true);
    expect(fakeCtx!.state).toBe('suspended');
    expect(fakeCtx!.oscillators[0]!.stop).toHaveBeenCalledTimes(1);
  });

  it('keeps audio warm only while setKeepWarm(true) is active (e.g. MvM playback) and suspends on visibility hide', async () => {
    vi.useFakeTimers();
    const sm = new SoundManager();
    sm.unlock();
    await Promise.resolve();

    sm.setKeepWarm(true);
    await Promise.resolve();
    expect(fakeCtx!.state).toBe('running');
    const keepaliveOsc = fakeCtx!.oscillators[0]!;
    expect(keepaliveOsc.type).toBe('sine');

    // Remains warm past normal 6s cooldown while MvM playback is active
    vi.advanceTimersByTime(15000);
    expect(fakeCtx!.state).toBe('running');
    expect(keepaliveOsc.stop).not.toHaveBeenCalled();

    // Hiding the tab tears down keepalive and suspends AudioContext immediately
    visibilityState = 'hidden';
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'));
    }
    expect(keepaliveOsc.stop).toHaveBeenCalledTimes(1);
    expect(fakeCtx!.state).toBe('suspended');

    // Returning while keepWarm is still active resumes keepalive
    visibilityState = 'visible';
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'));
    }
    await Promise.resolve();
    expect(fakeCtx!.state).toBe('running');
    expect(fakeCtx!.oscillators.filter((o) => o.type === 'sine')).toHaveLength(2);

    // Pausing MvM releases keepWarm -> cools down and auto-suspends after 6s
    sm.setKeepWarm(false);
    vi.advanceTimersByTime(6100);
    expect(fakeCtx!.state).toBe('suspended');

    // Hiding and returning while idle keeps AudioContext suspended (no restart)
    visibilityState = 'hidden';
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'));
    }
    visibilityState = 'visible';
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'));
    }
    await Promise.resolve();
    expect(fakeCtx!.state).toBe('suspended');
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

    // Neither stale wood-tap move sound nor a fresh keepalive should start
    expect(fakeCtx!.oscillators.slice(oscBefore)).toHaveLength(0);
    // And the context auto-suspends cleanly if still idle
    vi.advanceTimersByTime(1600);
    expect(fakeCtx!.state).toBe('suspended');
  });

  it('does not create an AudioContext or play sound when muted', () => {
    const sm = new SoundManager();
    sm.setMuted(true);
    sm.unlock();
    sm.play('move', false);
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

  it('warms up audio when selecting a movable piece, but not on empty squares', () => {
    const warmUpSpy = vi.spyOn(soundManager, 'warmUp').mockImplementation(() => undefined);

    // Empty square e4 -> no warmUp
    useGameStore.getState().selectSquare(fromIccsSquare('e4')!);
    expect(warmUpSpy).not.toHaveBeenCalled();

    // Movable Red cannon h2 -> calls warmUp(true)
    useGameStore.getState().selectSquare(fromIccsSquare('h2')!);
    expect(warmUpSpy).toHaveBeenCalledTimes(1);
    expect(warmUpSpy).toHaveBeenCalledWith(true);

    // Respects muted soundEnabled state
    useUiStore.getState().toggleSound();
    warmUpSpy.mockClear();
    useGameStore.getState().selectSquare(fromIccsSquare('b2')!);
    expect(warmUpSpy).toHaveBeenCalledWith(false);
  });
});
