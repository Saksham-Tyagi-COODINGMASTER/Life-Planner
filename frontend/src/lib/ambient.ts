/**
 * Ambient audio engine for Focus Studio.
 *
 * Every sound is synthesised locally with the Web Audio API (filtered noise,
 * slow LFOs and scheduled soft events). No audio files or network requests are
 * needed, so the sounds work offline and inside backups without extra assets.
 * Sounds play independently of the timer and keep playing while you move around
 * the planner, because the engine lives in a React context above the routes.
 */

export type AmbientSoundId = "rain" | "thunder" | "fireplace" | "forest" | "ocean" | "cafe" | "white" | "brown";

type NoiseColour = "white" | "brown";

interface Layer {
  out: GainNode;
  stop: () => void;
}

interface BuildContext {
  ctx: AudioContext;
  out: GainNode;
  white: AudioBuffer;
  brown: AudioBuffer;
  timers: number[];
}

function createNoiseBuffer(ctx: AudioContext, colour: NoiseColour): AudioBuffer {
  const seconds = 4;
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  if (colour === "white") {
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  } else {
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = Math.max(-1, Math.min(1, last * 3.5));
    }
  }
  return buffer;
}

function startNoise(ctx: AudioContext, buffer: AudioBuffer, destination: AudioNode, offset = 0): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(destination);
  source.start(ctx.currentTime, offset);
  return source;
}

function filter(ctx: AudioContext, type: BiquadFilterType, frequency: number, q = 0.7): BiquadFilterNode {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = q;
  return node;
}

function gainNode(ctx: AudioContext, value: number): GainNode {
  const node = ctx.createGain();
  node.gain.value = value;
  return node;
}

/** Slow sinusoidal modulation of an AudioParam (for waves, wind, flicker). */
function modulate(ctx: AudioContext, target: AudioParam, frequency: number, depth: number): OscillatorNode {
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.value = frequency;
  const depthGain = gainNode(ctx, depth);
  osc.connect(depthGain).connect(target);
  osc.start();
  return osc;
}

type Builder = (b: BuildContext) => () => void;

const BUILDERS: Record<AmbientSoundId, Builder> = {
  rain: ({ ctx, out, white }) => {
    const hp = filter(ctx, "highpass", 850, 0.5);
    const lp = filter(ctx, "lowpass", 5200, 0.5);
    const body = gainNode(ctx, 0.5);
    const src = startNoise(ctx, white, hp, Math.random() * 2);
    hp.connect(lp).connect(body).connect(out);
    const lfo = modulate(ctx, body.gain, 0.11, 0.08);
    return () => {
      lfo.stop();
      src.stop();
    };
  },

  thunder: ({ ctx, out, white, brown, timers }) => {
    const lp = filter(ctx, "lowpass", 150, 0.7);
    const rumble = gainNode(ctx, 0.0001);
    const src = startNoise(ctx, brown, lp);
    lp.connect(rumble).connect(out);

    const strike = () => {
      const now = ctx.currentTime;
      const length = 3.5 + Math.random() * 3.5;
      rumble.gain.cancelScheduledValues(now);
      rumble.gain.setValueAtTime(Math.max(0.0001, rumble.gain.value), now);
      rumble.gain.linearRampToValueAtTime(0.85 + Math.random() * 0.35, now + 0.35);
      rumble.gain.exponentialRampToValueAtTime(0.0008, now + length);

      const crack = ctx.createBufferSource();
      crack.buffer = white;
      const bp = filter(ctx, "bandpass", 800 + Math.random() * 600, 0.6);
      const cg = gainNode(ctx, 0.0001);
      cg.gain.setValueAtTime(0.22 + Math.random() * 0.16, now);
      cg.gain.exponentialRampToValueAtTime(0.0008, now + 0.55);
      crack.connect(bp).connect(cg).connect(out);
      crack.start(now, Math.random() * 1.5, 0.7);
      timers.push(window.setTimeout(strike, 9000 + Math.random() * 15000));
    };
    timers.push(window.setTimeout(strike, 2800 + Math.random() * 4200));
    return () => src.stop();
  },

  fireplace: ({ ctx, out, white, brown, timers }) => {
    const lp = filter(ctx, "lowpass", 420, 0.7);
    const body = gainNode(ctx, 0.45);
    const src = startNoise(ctx, brown, lp);
    lp.connect(body).connect(out);
    const flicker = modulate(ctx, body.gain, 0.35, 0.05);

    const crackle = () => {
      const now = ctx.currentTime;
      const crack = ctx.createBufferSource();
      crack.buffer = white;
      const bp = filter(ctx, "bandpass", 1300 + Math.random() * 2400, 1.4);
      const g = gainNode(ctx, 0.0001);
      g.gain.setValueAtTime(0.06 + Math.random() * 0.2, now);
      g.gain.exponentialRampToValueAtTime(0.0006, now + 0.03 + Math.random() * 0.09);
      crack.connect(bp).connect(g).connect(out);
      crack.start(now, Math.random() * 2, 0.3);
      crack.stop(now + 0.25);
      timers.push(window.setTimeout(crackle, 90 + Math.random() * 300));
    };
    timers.push(window.setTimeout(crackle, 200));
    return () => {
      flicker.stop();
      src.stop();
    };
  },

  forest: ({ ctx, out, white, timers }) => {
    const lp = filter(ctx, "lowpass", 1700, 0.5);
    const breeze = gainNode(ctx, 0.1);
    const src = startNoise(ctx, white, lp);
    lp.connect(breeze).connect(out);
    const wind = modulate(ctx, breeze.gain, 0.06, 0.045);

    const chirp = () => {
      const now = ctx.currentTime;
      const notes = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < notes; i += 1) {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        const base = 1900 + Math.random() * 1500;
        const when = now + i * 0.15;
        osc.frequency.setValueAtTime(base, when);
        osc.frequency.exponentialRampToValueAtTime(base * (1.08 + Math.random() * 0.22), when + 0.08);
        const g = gainNode(ctx, 0.0001);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.035 + Math.random() * 0.03, when + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.13);
        osc.connect(g).connect(out);
        osc.start(when);
        osc.stop(when + 0.16);
      }
      timers.push(window.setTimeout(chirp, 3600 + Math.random() * 7000));
    };
    timers.push(window.setTimeout(chirp, 1400 + Math.random() * 2500));
    return () => {
      wind.stop();
      src.stop();
    };
  },

  ocean: ({ ctx, out, white }) => {
    const lp = filter(ctx, "lowpass", 700, 0.6);
    const swell = gainNode(ctx, 0.26);
    const src = startNoise(ctx, white, lp);
    lp.connect(swell).connect(out);
    const waves = modulate(ctx, swell.gain, 0.085, 0.22);
    const hissLp = filter(ctx, "bandpass", 2400, 0.4);
    const hiss = gainNode(ctx, 0.05);
    const src2 = startNoise(ctx, white, hissLp, 1.3);
    hissLp.connect(hiss).connect(out);
    const hissMod = modulate(ctx, hiss.gain, 0.085, 0.045);
    return () => {
      waves.stop();
      hissMod.stop();
      src.stop();
      src2.stop();
    };
  },

  cafe: ({ ctx, out, brown, timers }) => {
    const bp = filter(ctx, "bandpass", 480, 0.55);
    const murmur = gainNode(ctx, 0.5);
    const src = startNoise(ctx, brown, bp);
    bp.connect(murmur).connect(out);
    const chatter = modulate(ctx, murmur.gain, 0.42, 0.07);

    const clink = () => {
      const now = ctx.currentTime;
      const base = 1400 + Math.random() * 1500;
      [1, 2.01].forEach((mult, index) => {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = base * mult;
        const g = gainNode(ctx, 0.0001);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(index === 0 ? 0.045 : 0.022, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        osc.connect(g).connect(out);
        osc.start(now);
        osc.stop(now + 0.32);
      });
      timers.push(window.setTimeout(clink, 4200 + Math.random() * 9000));
    };
    timers.push(window.setTimeout(clink, 2500 + Math.random() * 4000));
    return () => {
      chatter.stop();
      src.stop();
    };
  },

  white: ({ ctx, out, white }) => {
    const lp = filter(ctx, "lowpass", 9500, 0.5);
    const g = gainNode(ctx, 0.3);
    const src = startNoise(ctx, white, lp);
    lp.connect(g).connect(out);
    return () => src.stop();
  },

  brown: ({ ctx, out, brown }) => {
    const lp = filter(ctx, "lowpass", 1600, 0.5);
    const g = gainNode(ctx, 0.62);
    const src = startNoise(ctx, brown, lp);
    lp.connect(g).connect(out);
    return () => src.stop();
  },
};

class AmbientEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers: { white: AudioBuffer; brown: AudioBuffer } | null = null;
  private layers = new Map<AmbientSoundId, Layer>();
  private masterVolume = 0.7;
  private muted = false;

  private ensure(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.masterGain(this.masterVolume);
        this.master.connect(this.ctx.destination);
        this.buffers = {
          white: createNoiseBuffer(this.ctx, "white"),
          brown: createNoiseBuffer(this.ctx, "brown"),
        };
      } catch {
        this.ctx = null;
        this.master = null;
        return null;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }

  private masterGain(value01: number): number {
    return Math.pow(Math.max(0, Math.min(1, value01)), 1.4) * 0.95;
  }

  isPlaying(id: string): boolean {
    return this.layers.has(id as AmbientSoundId);
  }

  start(id: string, volume01: number): boolean {
    const ctx = this.ensure();
    if (!ctx || !this.master || !this.buffers) return false;
    const soundId = id as AmbientSoundId;
    const builder = BUILDERS[soundId];
    if (!builder) return false;
    if (this.layers.has(soundId)) {
      this.setVolume(id, volume01);
      return true;
    }
    try {
      const out = ctx.createGain();
      out.gain.value = Math.max(0, Math.min(1, volume01));
      out.connect(this.master);
      const timers: number[] = [];
      const stopGraph = builder({ ctx, out, white: this.buffers.white, brown: this.buffers.brown, timers });
      this.layers.set(soundId, {
        out,
        stop: () => {
          timers.forEach((timer) => window.clearTimeout(timer));
          try {
            stopGraph();
          } catch {
            /* node already stopped */
          }
          try {
            out.disconnect();
          } catch {
            /* already disconnected */
          }
        },
      });
      return true;
    } catch {
      return false;
    }
  }

  stop(id: string): void {
    const soundId = id as AmbientSoundId;
    const layer = this.layers.get(soundId);
    if (!layer) return;
    this.layers.delete(soundId);
    layer.stop();
  }

  stopAll(): void {
    for (const id of [...this.layers.keys()]) this.stop(id);
  }

  setVolume(id: string, volume01: number): void {
    const layer = this.layers.get(id as AmbientSoundId);
    if (!layer || !this.ctx) return;
    layer.out.gain.setTargetAtTime(Math.max(0, Math.min(1, volume01)), this.ctx.currentTime, 0.06);
  }

  setMaster(volume01: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume01));
    this.applyMaster();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMaster();
  }

  private applyMaster(): void {
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterGain(this.masterVolume), this.ctx.currentTime, 0.05);
  }
}

export const ambientEngine = new AmbientEngine();
