'use client';

// ============================================================
// Arcade Procedural Web Audio Synthesizer
//
// Zero external audio assets — pure Web Audio API synthesis for:
//  1. Terminal Breach tactical SFX (clicks, glitch, overclock, ICE, vault)
//  2. Cadence sample-accurate lookahead rhythm sequencer with adaptive
//     4-layer music that builds dynamically with player combo.
// ============================================================

let sharedCtx: AudioContext | null = null;
let sharedNoiseBuf: AudioBuffer | null = null;

export function getArcadeAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (sharedNoiseBuf && sharedNoiseBuf.sampleRate === ctx.sampleRate) return sharedNoiseBuf;
  const length = Math.floor(ctx.sampleRate * 0.2);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  sharedNoiseBuf = buf;
  return buf;
}

// ── Terminal Breach SFX ─────────────────────────────────────────────────────

const PENTATONIC_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];

export function playTerminalKey(streak: number, overclock: boolean, muted: boolean): void {
  if (muted) return;
  const ctx = getArcadeAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const note = PENTATONIC_HZ[Math.min(streak, 24) % PENTATONIC_HZ.length];

  // Tactile mechanical click transient
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = overclock ? 2100 : 1450;
  filter.Q.value = 2.0;
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.11, now);
  nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.025);

  // Subtle melodic cyber-ping
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = overclock ? 'triangle' : 'sine';
  osc.frequency.setValueAtTime(note * (overclock ? 1.5 : 1.0), now);
  gain.gain.setValueAtTime(0.055, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.06);
}

export function playTerminalError(muted: boolean): void {
  if (muted) return;
  const ctx = getArcadeAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(145, now);
  osc.frequency.exponentialRampToValueAtTime(62, now + 0.11);
  gain.gain.setValueAtTime(0.13, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.13);
}

export function playNodeBreached(muted: boolean): void {
  if (muted) return;
  const ctx = getArcadeAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  [440, 659.25, 880].forEach((freq, i) => {
    const t = now + i * 0.055;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
  });
}

export function playOverclockActivated(muted: boolean): void {
  if (muted) return;
  const ctx = getArcadeAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(320, now);
  osc.frequency.exponentialRampToValueAtTime(960, now + 0.22);
  gain.gain.setValueAtTime(0.11, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.26);
}

export function playIceAlert(muted: boolean): void {
  if (muted) return;
  const ctx = getArcadeAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  [0, 0.1].forEach((offset) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(920, now + offset);
    gain.gain.setValueAtTime(0.07, now + offset);
    gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.075);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + offset);
    osc.stop(now + offset + 0.08);
  });
}

export function playVaultUnlocked(muted: boolean): void {
  if (muted) return;
  const ctx = getArcadeAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  [261.63, 329.63, 392.0, 493.88, 587.33, 783.99].forEach((freq, i) => {
    const t = now + i * 0.06;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.085, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.48);
  });
}

export function playTraceDetected(muted: boolean): void {
  if (muted) return;
  const ctx = getArcadeAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  [310, 230, 155].forEach((freq, i) => {
    const t = now + i * 0.11;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, t + 0.12);
    gain.gain.setValueAtTime(0.11, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
  });
}

// ── Cadence Procedural Rhythm Engine ────────────────────────────────────────

export type CadenceTrackId = 'lofi' | 'synthwave' | 'neon' | 'hyperdrive';

export interface CadenceTrackSpec {
  id:       CadenceTrackId;
  name:     string;
  subtitle: string;
  bpm:      number;
  accent:   string;
  bassHz:   number[]; // 16-step pattern (0 = rest)
  arpHz:    number[]; // 16-step pattern (0 = rest)
  padChord: number[]; // harmonic pad frequencies
  waveType: OscillatorType;
}

export const CADENCE_TRACKS: Record<CadenceTrackId, CadenceTrackSpec> = {
  lofi: {
    id:       'lofi',
    name:     'Lo-Fi Flow',
    subtitle: '86 BPM · Warm Rhodes & Dusty Vinyl',
    bpm:      86,
    accent:   '#f59e0b',
    bassHz:   [110, 0, 0, 110, 0, 0, 98, 0, 87.31, 0, 0, 87.31, 0, 0, 130.81, 0],
    arpHz:    [329.63, 0, 392.0, 0, 440.0, 0, 392.0, 0, 349.23, 0, 440.0, 0, 523.25, 0, 493.88, 0],
    padChord: [220, 261.63, 329.63, 392.0],
    waveType: 'sine',
  },
  synthwave: {
    id:       'synthwave',
    name:     'Midnight Synthwave',
    subtitle: '98 BPM · Analog Outrun Pulse',
    bpm:      98,
    accent:   '#a855f7',
    bassHz:   [73.42, 73.42, 0, 73.42, 87.31, 0, 87.31, 0, 65.41, 65.41, 0, 65.41, 98.0, 0, 87.31, 0],
    arpHz:    [293.66, 349.23, 440.0, 523.25, 440.0, 349.23, 329.63, 293.66, 261.63, 329.63, 392.0, 523.25, 493.88, 392.0, 349.23, 329.63],
    padChord: [146.83, 220.0, 261.63, 329.63],
    waveType: 'sawtooth',
  },
  neon: {
    id:       'neon',
    name:     'Neon Pulse',
    subtitle: '115 BPM · Crisp Electro Drive',
    bpm:      115,
    accent:   '#10b981',
    bassHz:   [82.41, 0, 82.41, 0, 98.0, 0, 110.0, 0, 82.41, 0, 82.41, 0, 123.47, 0, 110.0, 98.0],
    arpHz:    [329.63, 493.88, 392.0, 587.33, 440.0, 659.25, 493.88, 587.33, 329.63, 493.88, 659.25, 587.33, 493.88, 440.0, 392.0, 329.63],
    padChord: [164.81, 246.94, 329.63, 392.0],
    waveType: 'triangle',
  },
  hyperdrive: {
    id:       'hyperdrive',
    name:     'Hyperdrive',
    subtitle: '132 BPM · High-Velocity Cyber',
    bpm:      132,
    accent:   '#38bdf8',
    bassHz:   [65.41, 65.41, 130.81, 65.41, 77.78, 77.78, 155.56, 77.78, 87.31, 87.31, 174.61, 87.31, 98.0, 98.0, 196.0, 98.0],
    arpHz:    [523.25, 622.25, 783.99, 622.25, 587.33, 783.99, 932.33, 783.99, 698.46, 880.0, 1046.5, 880.0, 783.99, 932.33, 1174.66, 932.33],
    padChord: [130.81, 196.0, 233.08, 311.13],
    waveType: 'sawtooth',
  },
};

export type HitJudgment = 'perfect' | 'great' | 'good' | 'miss';

export class CadenceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(32));

  private track: CadenceTrackSpec;
  private muted = false;
  private running = false;
  private combo = 0;

  private startTime = 0;
  private nextStepTime = 0;
  private currentStep = 0;
  private timerId: number | null = null;

  constructor(trackId: CadenceTrackId, muted = false) {
    this.track = CADENCE_TRACKS[trackId];
    this.muted = muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.45, this.ctx.currentTime, 0.02);
    }
  }

  public setCombo(combo: number): void {
    this.combo = combo;
  }

  public getBeatDurationSec(): number {
    return 60 / this.track.bpm;
  }

  public getStartTime(): number {
    return this.startTime;
  }

  public getCurrentTime(): number {
    return this.ctx ? this.ctx.currentTime : performance.now() / 1000;
  }

  /** Returns elapsed seconds since song start on the Web Audio clock */
  public getElapsedSec(): number {
    if (!this.running) return 0;
    return Math.max(0, this.getCurrentTime() - this.startTime);
  }

  public getSpectrumBars(count = 16): number[] {
    if (!this.analyser || !this.running) {
      return new Array(count).fill(0.08);
    }
    this.analyser.getByteFrequencyData(this.freqBins);
    const out: number[] = [];
    const stride = Math.max(1, Math.floor(this.freqBins.length / count));
    for (let i = 0; i < count; i++) {
      const val = this.freqBins[Math.min(this.freqBins.length - 1, i * stride)] ?? 0;
      out.push(Math.max(0.08, val / 255));
    }
    return out;
  }

  public start(): number {
    this.disconnectNodes();
    const ctx = getArcadeAudioContext();
    this.ctx = ctx;
    this.running = true;
    this.currentStep = 0;

    if (ctx) {
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.45;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      master.connect(analyser);
      analyser.connect(ctx.destination);
      this.masterGain = master;
      this.analyser = analyser;
      this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

      this.startTime = ctx.currentTime + 0.08;
      this.nextStepTime = this.startTime;
      this.timerId = window.setInterval(() => this.scheduler(), 25);
    } else {
      this.startTime = performance.now() / 1000;
    }

    return this.startTime;
  }

  private disconnectNodes(): void {
    try { this.masterGain?.disconnect(); } catch { /* ignore */ }
    try { this.analyser?.disconnect(); } catch { /* ignore */ }
    this.masterGain = null;
    this.analyser   = null;
  }

  public stop(): void {
    this.running = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    const mg = this.masterGain;
    const an = this.analyser;
    if (mg && this.ctx) {
      try {
        mg.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
      } catch { /* ignore */ }
      window.setTimeout(() => {
        try { mg.disconnect(); } catch { /* ignore */ }
        try { an?.disconnect(); } catch { /* ignore */ }
      }, 90);
    }
    this.masterGain = null;
    this.analyser   = null;
  }

  public playHitFeedback(judgment: HitJudgment): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (judgment === 'miss') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(70, now + 0.09);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    } else {
      const freq = judgment === 'perfect' ? 880 : judgment === 'great' ? 659.25 : 523.25;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.15, now + 0.045);
      gain.gain.setValueAtTime(judgment === 'perfect' ? 0.22 : 0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    }

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  private scheduler(): void {
    if (!this.running || !this.ctx || !this.masterGain) return;
    const stepDur = this.getBeatDurationSec() / 4; // 16th-note resolution
    const now     = this.ctx.currentTime;

    // If browser tab was backgrounded and setInterval throttled, snap forward to avoid audio blast
    if (this.nextStepTime < now - stepDur * 2) {
      const skipped = Math.floor((now - this.nextStepTime) / stepDur);
      this.nextStepTime += skipped * stepDur;
      this.currentStep = (this.currentStep + skipped) % 16;
    }

    let scheduled = 0;
    while (this.nextStepTime < now + 0.12 && scheduled < 8) {
      this.scheduleStep(this.currentStep, this.nextStepTime, stepDur);
      this.nextStepTime += stepDur;
      this.currentStep = (this.currentStep + 1) % 16;
      scheduled++;
    }
  }

  private scheduleStep(step: number, time: number, stepDur: number): void {
    if (!this.ctx || !this.masterGain) return;
    const layer = this.combo >= 50 ? 3 : this.combo >= 25 ? 2 : this.combo >= 10 ? 1 : 0;

    // Layer 0: Kick (steps 0, 4, 8, 12) + Bassline
    if (step % 4 === 0) {
      this.triggerKick(time);
    }
    const bassFreq = this.track.bassHz[step];
    if (bassFreq > 0) {
      this.triggerBass(time, bassFreq, stepDur * 1.8);
    }

    // Layer 1 (combo >= 10): Snare (steps 4, 12) + Hi-hats (every 2 steps)
    if (layer >= 1) {
      if (step === 4 || step === 12) this.triggerSnare(time);
      if (step % 2 === 0) this.triggerHat(time, step % 4 === 2 ? 0.12 : 0.06);
    }

    // Layer 2 (combo >= 25): Melodic Arpeggiator
    if (layer >= 2) {
      const arpFreq = this.track.arpHz[step];
      if (arpFreq > 0) {
        this.triggerArp(time, arpFreq, stepDur * 1.4);
      }
    }

    // Layer 3 (combo >= 50): Warm Harmonic Pad on beat 1 of each bar
    if (layer >= 3 && step === 0) {
      this.triggerPad(time, stepDur * 15.5);
    }
  }

  private triggerKick(time: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);
    gain.gain.setValueAtTime(0.65, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.17);
  }

  private triggerSnare(time: number): void {
    if (!this.ctx || !this.masterGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = getNoiseBuffer(this.ctx);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1200;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(time);
    src.stop(time + 0.12);
  }

  private triggerHat(time: number, vol: number): void {
    if (!this.ctx || !this.masterGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = getNoiseBuffer(this.ctx);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 6500;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.035);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(time);
    src.stop(time + 0.04);
  }

  private triggerBass(time: number, freq: number, dur: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = this.track.waveType;
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, time);
    filter.frequency.exponentialRampToValueAtTime(180, time + dur);
    gain.gain.setValueAtTime(0.24, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private triggerArp(time: number, freq: number, dur: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.11, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.01);
  }

  private triggerPad(time: number, dur: number): void {
    if (!this.ctx || !this.masterGain) return;
    for (const freq of this.track.padChord) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, time);
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.045, time + 0.25);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(time);
      osc.stop(time + dur + 0.05);
    }
  }
}
