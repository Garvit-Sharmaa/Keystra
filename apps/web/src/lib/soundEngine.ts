'use client';

import type { SoundPack } from '@/store/settingsStore';

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const length = Math.floor(ctx.sampleRate * 0.045);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data   = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.25));
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Pure Web Audio mechanical switch sound synthesizer (zero external audio assets).
 */
export function playKeySound(pack: SoundPack, isCorrect: boolean): void {
  if (pack === 'off') return;
  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  if (!isCorrect) {
    // Subtle low error thud
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.065);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
    return;
  }

  // Synthesize transient click/thock using filtered noise + subtle body resonance
  const src    = ctx.createBufferSource();
  src.buffer   = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  const gain   = ctx.createGain();

  const jitter = 0.94 + Math.random() * 0.12;

  if (pack === 'thock') {
    filter.type            = 'bandpass';
    filter.frequency.value = 520 * jitter;
    filter.Q.value         = 1.8;
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);

    // Warm low-end bottom-out thock
    const body     = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(190 * jitter, now);
    body.frequency.exponentialRampToValueAtTime(65, now + 0.035);
    bodyGain.gain.setValueAtTime(0.16, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    body.connect(bodyGain);
    bodyGain.connect(ctx.destination);
    body.start(now);
    body.stop(now + 0.04);
  } else if (pack === 'clicky') {
    filter.type            = 'highpass';
    filter.frequency.value = 2400 * jitter;
    filter.Q.value         = 2.2;
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
  } else {
    // 'soft' linear switch
    filter.type            = 'lowpass';
    filter.frequency.value = 950 * jitter;
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
  }

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + 0.045);
}
