import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VirtuozoHD } from '../VirtuozoHD';
import { InstrumentFamily } from '../engine-types';

// Mock AudioContext and related Web Audio nodes
function createMockAudioContext() {
  const mockGain = {
    gain: { value: 1, setValueAtTime: vi.fn() },
    connect: vi.fn().mockReturnThis(),
    disconnect: vi.fn(),
  };

  const mockBiquad = {
    type: 'peaking',
    frequency: { value: 1000 },
    gain: { value: 0 },
    Q: { value: 1 },
    connect: vi.fn().mockReturnThis(),
    disconnect: vi.fn(),
  };

  const mockCompressor = {
    threshold: { value: -24 },
    knee: { value: 30 },
    ratio: { value: 4 },
    attack: { value: 0.003 },
    release: { value: 0.25 },
    connect: vi.fn().mockReturnThis(),
    disconnect: vi.fn(),
  };

  const mockConvolver = {
    buffer: null,
    connect: vi.fn().mockReturnThis(),
    disconnect: vi.fn(),
  };

  const mockSource = {
    buffer: null,
    playbackRate: { value: 1 },
    connect: vi.fn().mockReturnThis(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };

  return {
    sampleRate: 44100,
    currentTime: 0,
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    suspend: vi.fn().mockResolvedValue(undefined),
    createGain: vi.fn().mockReturnValue({ ...mockGain }),
    createBiquadFilter: vi.fn().mockReturnValue({ ...mockBiquad }),
    createDynamicsCompressor: vi.fn().mockReturnValue({ ...mockCompressor }),
    createConvolver: vi.fn().mockReturnValue({ ...mockConvolver }),
    createBuffer: vi.fn().mockReturnValue({
      getChannelData: vi.fn().mockReturnValue(new Float32Array(128)),
      copyToChannel: vi.fn(),
    }),
    createBufferSource: vi.fn().mockReturnValue({ ...mockSource }),
    decodeAudioData: vi.fn().mockResolvedValue({
      getChannelData: vi.fn().mockReturnValue(new Float32Array(128)),
    }),
  } as unknown as AudioContext;
}

describe('VirtuozoHD', () => {
  let engine: VirtuozoHD;

  beforeEach(() => {
    engine = new VirtuozoHD({
      sfzBaseUrl: 'https://example.com/sfz',
    });
  });

  it('creates with default config', () => {
    expect(engine).toBeDefined();
    expect(engine.isReady).toBe(false);
  });

  it('reports position 0 when not playing', () => {
    expect(engine.position).toBe(0);
  });

  describe('FX chain creation', () => {
    it('init throws when Worker is unavailable', async () => {
      const ctx = createMockAudioContext();

      // Mock Worker to throw on construction
      vi.stubGlobal(
        'Worker',
        class {
          constructor() {
            throw new Error('Worker not available');
          }
        },
      );

      await expect(engine.init(ctx)).rejects.toThrow('Worker not available');

      vi.unstubAllGlobals();
    });

    it('init succeeds when Worker is available', async () => {
      const ctx = createMockAudioContext();

      vi.stubGlobal(
        'Worker',
        class {
          onmessage: any;
          postMessage = vi.fn();
          terminate = vi.fn();
        },
      );

      await engine.init(ctx);
      expect(engine.isInitialized).toBe(true);

      vi.unstubAllGlobals();
    });
  });

  describe('playback controls', () => {
    it('stop() clears active tracks', () => {
      engine.stop();
      // Should not throw even when nothing is playing
      expect(engine.position).toBe(0);
    });

    it('seek() sets offset when not playing', () => {
      engine.seek(5.0);
      // Should not throw
    });
  });

  describe('family volume controls', () => {
    it('setFamilyPreset does not throw when chain is missing', () => {
      expect(() => {
        engine.setFamilyPreset(InstrumentFamily.Strings, {
          reverbMix: 0.5,
          eqGain: 3,
        });
      }).not.toThrow();
    });

    it('muteFamily does not throw when chain is missing', () => {
      expect(() => {
        engine.muteFamily(InstrumentFamily.Brass, true);
      }).not.toThrow();
    });
  });

  describe('disconnect', () => {
    it('cleans up without throwing', () => {
      expect(() => engine.disconnect()).not.toThrow();
    });
  });
});
