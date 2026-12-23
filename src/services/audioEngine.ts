import type { AmbientSoundMode, AudioConfig } from '../types/game';

export const DEFAULT_AUDIO_CONFIG: AudioConfig = {
  sfxEnabled: false,
  hapticsEnabled: true,
  ambient: 'off',
  volume: 50,
};

export const AMBIENT_OPTIONS: { id: AmbientSoundMode; label: string; desc: string }[] = [
  { id: 'off', label: '关闭', desc: '静默无声（默认）' },
  { id: 'rain', label: '细雨滴瓦', desc: '雨打青瓦，静夜微凉' },
  { id: 'wind', label: '古刹夜风', desc: '松风过檐，幽远清寂' },
  { id: 'furnace', label: '丹炉微火', desc: '炭火轻鸣，闭关凝神' },
];

type AmbientNodes = {
  source: AudioBufferSourceNode;
  gain: GainNode;
  lfo?: OscillatorNode;
  lfoGain?: GainNode;
  dripTimer?: number;
};

class AncientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientNodes: AmbientNodes | null = null;
  private currentAmbient: AmbientSoundMode = 'off';
  private volume = 50;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.normalizedMasterGain();
        this.masterGain.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {
          // ignore autoplay rejections
        });
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private normalizedMasterGain(): number {
    const v = Math.max(0, Math.min(100, this.volume)) / 100;
    // Keep overall level gentle and unobtrusive
    return v * 0.28;
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(100, Math.round(volume)));
    if (this.ctx && this.masterGain) {
      try {
        this.masterGain.gain.setTargetAtTime(this.normalizedMasterGain(), this.ctx.currentTime, 0.06);
      } catch {
        // ignore
      }
    }
  }

  private createNoiseBuffer(ctx: AudioContext, seconds = 2.5, pink = true): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sampleRate * seconds));
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      if (pink) {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
        b6 = white * 0.115926;
      } else {
        data[i] = white * 0.25;
      }
    }
    return buffer;
  }

  /** 翻页沙沙声（转世 / 翻阅往生录） */
  public playPageTurn(enabled: boolean): void {
    if (!enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    try {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 0.32, false);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1750, now);
      filter.frequency.exponentialRampToValueAtTime(620, now + 0.26);
      filter.Q.value = 1.4;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.45, now + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.3);
    } catch {
      // ignore audio failures
    }
  }

  /** 朱砂落印声（结算阁落印） */
  public playSealStamp(enabled: boolean): void {
    if (!enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    try {
      const now = ctx.currentTime;
      // Soft wooden thump
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(148, now);
      osc.frequency.exponentialRampToValueAtTime(56, now + 0.09);

      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(0.0001, now);
      oscGain.gain.linearRampToValueAtTime(0.95, now + 0.008);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

      osc.connect(oscGain);
      oscGain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.16);

      // Brief paper press transient
      const noise = ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(ctx, 0.06, false);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 950;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.28, now + 0.004);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      noise.connect(hp);
      hp.connect(ng);
      ng.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.06);
    } catch {
      // ignore
    }
  }

  /** 玉磬清音（破境 / 解锁成就） */
  public playJadeChime(enabled: boolean): void {
    if (!enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    try {
      const now = ctx.currentTime;
      const notes = [1046.5, 1318.5]; // C6, E6
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.11;
        const osc1 = ctx.createOscillator();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(freq, start);

        const osc2 = ctx.createOscillator();
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(freq * 2.01, start);

        const g1 = ctx.createGain();
        g1.gain.setValueAtTime(0.0001, start);
        g1.gain.linearRampToValueAtTime(0.32, start + 0.015);
        g1.gain.exponentialRampToValueAtTime(0.0001, start + 1.05);

        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(0.0001, start);
        g2.gain.linearRampToValueAtTime(0.08, start + 0.01);
        g2.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);

        osc1.connect(g1);
        osc2.connect(g2);
        g1.connect(this.masterGain!);
        g2.connect(this.masterGain!);

        osc1.start(start);
        osc2.start(start);
        osc1.stop(start + 1.15);
        osc2.stop(start + 0.65);
      });
    } catch {
      // ignore
    }
  }

  public stopAmbient(): void {
    const nodes = this.ambientNodes;
    this.ambientNodes = null;
    this.currentAmbient = 'off';
    if (!nodes) return;
    if (nodes.dripTimer !== undefined && typeof window !== 'undefined') {
      window.clearInterval(nodes.dripTimer);
    }
    try {
      if (this.ctx) {
        nodes.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      }
      window.setTimeout(() => {
        try {
          nodes.source.stop();
          nodes.lfo?.stop();
        } catch {
          // ignore
        }
      }, 220);
    } catch {
      // ignore
    }
  }

  /** 启动或切换环境白噪音（仅在用户主动选择非 off 后创建 AudioContext） */
  public setAmbient(mode: AmbientSoundMode, volume?: number): void {
    if (typeof volume === 'number') this.setVolume(volume);
    if (mode === 'off') {
      this.stopAmbient();
      return;
    }
    if (this.currentAmbient === mode && this.ambientNodes) {
      return;
    }
    this.stopAmbient();

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    try {
      const now = ctx.currentTime;
      const source = ctx.createBufferSource();
      source.buffer = this.createNoiseBuffer(ctx, 3.0, true);
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);

      let lfo: OscillatorNode | undefined;
      let lfoGain: GainNode | undefined;
      let dripTimer: number | undefined;

      if (mode === 'rain') {
        filter.type = 'bandpass';
        filter.frequency.value = 1250;
        filter.Q.value = 0.7;
        gain.gain.linearRampToValueAtTime(0.75, now + 0.45);
        // Subtle eaves droplet ping
        dripTimer = window.setInterval(() => {
          if (!this.ctx || !this.masterGain || this.currentAmbient !== 'rain') return;
          if (Math.random() > 0.52) return;
          try {
            const t = this.ctx.currentTime;
            const dOsc = this.ctx.createOscillator();
            const dGain = this.ctx.createGain();
            dOsc.type = 'sine';
            const f = 1300 + Math.random() * 900;
            dOsc.frequency.setValueAtTime(f, t);
            dOsc.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.05);
            dGain.gain.setValueAtTime(0.0001, t);
            dGain.gain.linearRampToValueAtTime(0.045, t + 0.006);
            dGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
            dOsc.connect(dGain);
            dGain.connect(gain);
            dOsc.start(t);
            dOsc.stop(t + 0.09);
          } catch {
            // ignore
          }
        }, 700);
      } else if (mode === 'wind') {
        filter.type = 'lowpass';
        filter.frequency.value = 340;
        filter.Q.value = 2.2;
        lfo = ctx.createOscillator();
        lfoGain = ctx.createGain();
        lfo.type = 'sine';
        lfo.frequency.value = 0.14;
        lfoGain.gain.value = 160;
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        lfo.start(now);
        gain.gain.linearRampToValueAtTime(0.95, now + 0.55);
      } else {
        // furnace
        filter.type = 'lowpass';
        filter.frequency.value = 190;
        filter.Q.value = 1.2;
        gain.gain.linearRampToValueAtTime(1.15, now + 0.5);
        dripTimer = window.setInterval(() => {
          if (!this.ctx || !this.masterGain || this.currentAmbient !== 'furnace') return;
          if (Math.random() > 0.35) return;
          try {
            const t = this.ctx.currentTime;
            const cSrc = this.ctx.createBufferSource();
            cSrc.buffer = this.createNoiseBuffer(this.ctx, 0.03, false);
            const cF = this.ctx.createBiquadFilter();
            cF.type = 'highpass';
            cF.frequency.value = 2200;
            const cG = this.ctx.createGain();
            cG.gain.setValueAtTime(0.0001, t);
            cG.gain.linearRampToValueAtTime(0.11, t + 0.003);
            cG.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
            cSrc.connect(cF);
            cF.connect(cG);
            cG.connect(gain);
            cSrc.start(t);
            cSrc.stop(t + 0.03);
          } catch {
            // ignore
          }
        }, 900);
      }

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      source.start(now);

      this.currentAmbient = mode;
      this.ambientNodes = { source, gain, lfo, lfoGain, dripTimer };
    } catch {
      this.stopAmbient();
    }
  }
}

export const audioEngine = new AncientAudioEngine();
