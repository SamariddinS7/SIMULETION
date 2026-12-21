export interface SoundscapeUpdate {
  rainIntensity: number;
  windSpeedMps: number;
  currentSpeedMps: number;
  floodWaterRiseM: number;
  droneActive: boolean;
  lightningFlash: number;
}

/**
 * Pure Web Audio API procedural soundscape for HydroTwin SAR.
 * Synthesizes river rush, rain hiss, thunder rumbles, soft rotor hum, and SAR chimes
 * with zero external audio files and safe browser autoplay unlocking.
 */
export class HydroSoundscape {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private riverGain: GainNode | null = null;
  private riverFilter: BiquadFilterNode | null = null;
  private rotorGain: GainNode | null = null;
  private rotorOsc: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = false;
  private lastThunderAt = 0;

  private ensureContext(): boolean {
    if (typeof window === 'undefined') return false;
    if (this.ctx) return true;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Generate 2-second white noise buffer shared by rain, river, and thunder
      const length = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;

      // 1. River rush (low-pass filtered noise)
      const riverSrc = ctx.createBufferSource();
      riverSrc.buffer = buf;
      riverSrc.loop = true;
      const riverFilter = ctx.createBiquadFilter();
      riverFilter.type = 'lowpass';
      riverFilter.frequency.value = 420;
      riverFilter.Q.value = 0.8;
      const riverGain = ctx.createGain();
      riverGain.gain.value = 0.08;
      riverSrc.connect(riverFilter).connect(riverGain).connect(master);
      riverSrc.start();
      this.riverFilter = riverFilter;
      this.riverGain = riverGain;

      // 2. Rain hiss (band-pass filtered noise)
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = buf;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 2600;
      rainFilter.Q.value = 0.65;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      rainSrc.connect(rainFilter).connect(rainGain).connect(master);
      rainSrc.start();
      this.rainGain = rainGain;

      // 3. Soft drone rotor hum (warm filtered triangle wave)
      const rotorOsc = ctx.createOscillator();
      rotorOsc.type = 'triangle';
      rotorOsc.frequency.value = 92;
      const rotorFilter = ctx.createBiquadFilter();
      rotorFilter.type = 'lowpass';
      rotorFilter.frequency.value = 240;
      const rotorGain = ctx.createGain();
      rotorGain.gain.value = 0;
      rotorOsc.connect(rotorFilter).connect(rotorGain).connect(master);
      rotorOsc.start();
      this.rotorOsc = rotorOsc;
      this.rotorGain = rotorGain;

      return true;
    } catch {
      return false;
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      }
      return;
    }
    if (!this.ensureContext() || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.masterGain.gain.setTargetAtTime(0.45, this.ctx.currentTime, 0.12);
  }

  public update(params: SoundscapeUpdate): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // River intensity scales with flow speed and flood rise
    const riverLevel = Math.min(
      0.34,
      0.06 + params.currentSpeedMps * 0.042 + params.floodWaterRiseM * 0.06
    );
    const riverCutoff = Math.min(1100, 320 + params.currentSpeedMps * 110 + params.floodWaterRiseM * 140);
    this.riverGain?.gain.setTargetAtTime(riverLevel, now, 0.25);
    this.riverFilter?.frequency.setTargetAtTime(riverCutoff, now, 0.25);

    // Rain hiss scales with rain intensity and wind speed
    const rainLevel = Math.min(
      0.32,
      params.rainIntensity * (0.16 + Math.min(0.16, params.windSpeedMps * 0.012))
    );
    this.rainGain?.gain.setTargetAtTime(rainLevel, now, 0.25);

    // Subtle rotor hum when mission is active
    const rotorTarget = params.droneActive ? 0.055 : 0.01;
    const rotorFreq = params.droneActive ? 104 + Math.min(28, params.windSpeedMps * 1.6) : 84;
    this.rotorGain?.gain.setTargetAtTime(rotorTarget, now, 0.35);
    this.rotorOsc?.frequency.setTargetAtTime(rotorFreq, now, 0.35);

    // Distant thunder rumble triggered on lightning flash
    if (params.lightningFlash > 0.35 && now - this.lastThunderAt > 3.5) {
      this.lastThunderAt = now;
      this.playThunder();
    }
  }

  public playThunder(): void {
    if (!this.enabled || !this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, now);
    filter.frequency.exponentialRampToValueAtTime(52, now + 2.2);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.62, now + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.4);

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now + 0.12);
    src.stop(now + 2.6);
  }

  public playCue(
    kind:
      | 'target_acquired'
      | 'rescue_complete'
      | 'warning_alert'
      | 'hazard_drop'
      | 'queue_next'
  ): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    let freqs: number[] = [660, 880];
    let oscType: OscillatorType = 'sine';
    let stepS = 0.11;
    let gainPeak = 0.14;
    if (kind === 'rescue_complete') {
      freqs = [523.25, 659.25, 783.99];
    } else if (kind === 'warning_alert') {
      freqs = [440, 349.23, 440];
      oscType = 'triangle';
      stepS = 0.12;
      gainPeak = 0.12;
    } else if (kind === 'hazard_drop') {
      freqs = [220, 155];
      oscType = 'triangle';
      stepS = 0.08;
      gainPeak = 0.13;
    } else if (kind === 'queue_next') {
      freqs = [587.33, 739.99];
      stepS = 0.09;
      gainPeak = 0.12;
    }
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = oscType;
      osc.frequency.value = f;
      const start = now + idx * stepS;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(gainPeak, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain).connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.rainGain = null;
    this.riverGain = null;
    this.riverFilter = null;
    this.rotorGain = null;
    this.rotorOsc = null;
    this.noiseBuffer = null;
  }
}
