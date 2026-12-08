export class SoundManager {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();
    this.noiseBuffer = null;
    this.volume = 0.75;
    this.muted = false;
    this.lastImpactAt = 0;
    this.lastClackAt = 0;

    // Continuous procedural desk-slide synth nodes
    this.slideSource = null;
    this.slideBandpass = null;
    this.slideLowpass = null;
    this.slideGain = null;
  }

  setSettings({ volume, muted }) {
    if (typeof volume === 'number') this.volume = Math.max(0, Math.min(1, volume));
    if (typeof muted === 'boolean') this.muted = muted;
    if (this.muted && this.slideGain && this.ctx) {
      this.slideGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    }
  }

  _createPinkNoiseBuffer(ctx, durationSec = 2.0) {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      const sample = (b0 + b1 + b2 + white * 0.1848) * 0.12;
      data[i] = Math.max(-1, Math.min(1, sample));
    }
    return buffer;
  }

  _setupSlideSynth() {
    if (!this.ctx || this.slideSource) return;

    this.noiseBuffer = this._createPinkNoiseBuffer(this.ctx, 2.0);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const bandpass = this.ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 620;
    bandpass.Q.value = 1.6;

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 2100;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    src.connect(bandpass);
    bandpass.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();

    this.slideSource = src;
    this.slideBandpass = bandpass;
    this.slideLowpass = lowpass;
    this.slideGain = gain;
  }

  async init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this._setupSlideSynth();

    const files = {
      woodLight: './assets/audio/woodImpactLight1Short.ogg',
      woodMedium: './assets/audio/woodImpactMedium1Medium.ogg',
      woodHeavy: './assets/audio/woodImpactHeavy1Medium.ogg',
      uiClick: './assets/audio/click1ShortSoft.ogg',
    };

    await Promise.all(
      Object.entries(files).map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arr);
          this.buffers.set(key, decoded);
        } catch {
          // Graceful fallback if audio decode fails
        }
      }),
    );
  }

  unlock() {
    if (!this.ctx) {
      void this.init();
    } else if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  _playBuffer(key, gainVal = 0.7, pitch = 1.0) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const buf = this.buffers.get(key);
    if (!buf) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = pitch;

    const gain = this.ctx.createGain();
    gain.gain.value = Math.min(1, gainVal * this.volume);

    src.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();
  }

  playUiClick() {
    this._playBuffer('uiClick', 0.55, 1.0 + (Math.random() - 0.5) * 0.08);
  }

  updateDeskSlide(slideSpeed) {
    if (!this.ctx || !this.slideGain || !this.slideBandpass) return;
    const t = this.ctx.currentTime;

    if (this.muted || this.ctx.state !== 'running' || slideSpeed < 0.35) {
      this.slideGain.gain.setTargetAtTime(0, t, 0.03);
      return;
    }

    const norm = Math.min(1, (slideSpeed - 0.35) / 16);
    const targetGain = Math.min(0.28, (0.04 + norm * 0.24) * this.volume);
    const targetFreq = 440 + norm * 960;

    this.slideBandpass.frequency.setTargetAtTime(targetFreq, t, 0.04);
    this.slideGain.gain.setTargetAtTime(targetGain, t, 0.035);
  }

  playWoodImpact(speed) {
    const now = performance.now();
    if (now - this.lastImpactAt < 55) return;
    this.lastImpactAt = now;

    if (speed < 1.8) return;
    if (speed < 6.0) {
      this._playBuffer('woodLight', Math.min(0.65, speed / 7.5), 0.95 + Math.random() * 0.14);
    } else if (speed < 12.0) {
      this._playBuffer('woodMedium', Math.min(0.88, speed / 12.5), 0.92 + Math.random() * 0.16);
    } else {
      this._playBuffer('woodHeavy', 0.96, 0.9 + Math.random() * 0.16);
    }

    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165 + Math.min(90, speed * 5), t);
    osc.frequency.exponentialRampToValueAtTime(68, t + 0.08);
    gain.gain.setValueAtTime(Math.min(0.28, speed * 0.025) * this.volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.095);
  }

  playPenClash(speed) {
    const now = performance.now();
    if (now - this.lastClackAt < 40) return;
    this.lastClackAt = now;

    this.playWoodImpact(Math.max(speed, 6.5));
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;

    const t = this.ctx.currentTime;
    const intensity = Math.min(1.4, Math.max(0.25, speed / 12));

    if (this.noiseBuffer) {
      const noiseSrc = this.ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2600 + intensity * 1100, t);
      bp.Q.value = 3.2;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.42 * intensity * this.volume, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.024);

      noiseSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.ctx.destination);
      noiseSrc.start(t, Math.random() * 0.5, 0.03);
    }

    const modes = [
      { f0: 1120 + intensity * 180, f1: 420, dur: 0.065, type: 'triangle', amp: 0.34 },
      { f0: 2380 + intensity * 260, f1: 890, dur: 0.048, type: 'sine', amp: 0.24 },
      { f0: 3920 + intensity * 350, f1: 2800, dur: 0.036, type: 'sine', amp: 0.14 },
    ];
    for (const m of modes) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = m.type;
      osc.frequency.setValueAtTime(m.f0, t);
      osc.frequency.exponentialRampToValueAtTime(m.f1, t + m.dur);
      g.gain.setValueAtTime(m.amp * intensity * this.volume, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + m.dur + 0.005);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + m.dur + 0.01);
    }
  }

  playFlick(powerRatio, powerId = null) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;

    if (powerId === 'lightning') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1100, t);
      osc.frequency.exponentialRampToValueAtTime(280, t + 0.18);
      gain.gain.setValueAtTime(0.22 * this.volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.2);
      return;
    }

    if (powerId === 'strength') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(48, t + 0.22);
      gain.gain.setValueAtTime(0.32 * this.volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.23);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
      return;
    }

    if (powerId === 'clone') {
      this.playTeleportClone();
      return;
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220 + powerRatio * 180, t);
    osc.frequency.exponentialRampToValueAtTime(510 + powerRatio * 280, t + 0.07);

    gain.gain.setValueAtTime((0.14 + powerRatio * 0.22) * this.volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  playPowerArm(powerId) {
    this.playUiClick();
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const freqMap = {
      lightning: [680, 1020],
      strength: [220, 330],
      shockwave: [440, 660],
      shield: [520, 780],
      clone: [580, 1180],
    };
    const [f0, f1] = freqMap[powerId] ?? [480, 720];

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + 0.1);
    g.gain.setValueAtTime(0.14 * this.volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  playTeleportClone() {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const freqs = [
      [340, 1280, 0.22],
      [680, 420, 0.26],
    ];
    for (const [f0, f1, dur] of freqs) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
      gain.gain.setValueAtTime(0.18 * this.volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.02);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    }
  }

  playShockwavePulse() {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.38);
    gain.gain.setValueAtTime(0.35 * this.volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.42);
  }

  playShieldDeflect() {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    for (const freq of [660, 990]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, t + 0.16);
      gain.gain.setValueAtTime(0.16 * this.volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.19);
    }
  }

  playKnockout(isWin) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const notes = isWin ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 311.13, 261.63];
    notes.forEach((freq, idx) => {
      const t = this.ctx.currentTime + idx * 0.085;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18 * this.volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  playTimerTick(urgent = false) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = urgent ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(urgent ? 920 : 680, t);
    gain.gain.setValueAtTime((urgent ? 0.1 : 0.06) * this.volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  playTimerExpired() {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(160, t + 0.24);
    gain.gain.setValueAtTime(0.14 * this.volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.27);
  }

  /**
   * Synthesized anime battle/charge-up background music motif that plays before & through a special attack.
   */
  playPreAttackMusic(powerId, windupSec = 0.75) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.stopAttackMusic();

    const now = this.ctx.currentTime;
    const totalDur = Math.max(1.0, windupSec + 0.55);

    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(0.24 * this.volume, now + 0.08);
    master.gain.setValueAtTime(0.24 * this.volume, now + windupSec);
    master.gain.exponentialRampToValueAtTime(0.001, now + totalDur);
    master.connect(this.ctx.destination);

    const motifs = {
      lightning: { bass: 110, arp: [440, 523.25, 659.25, 880, 1046.5], wave: 'sawtooth', padWave: 'triangle' },
      strength: { bass: 73.42, arp: [146.83, 220, 293.66, 349.23, 440], wave: 'sawtooth', padWave: 'sawtooth' },
      clone: { bass: 98.0, arp: [329.63, 493.88, 783.99, 987.77, 1318.5], wave: 'sine', padWave: 'triangle' },
      shield: { bass: 98.0, arp: [392, 493.88, 587.33, 739.99, 783.99], wave: 'triangle', padWave: 'sine' },
      shockwave: { bass: 65.41, arp: [130.81, 196, 261.63, 311.13, 392], wave: 'triangle', padWave: 'sawtooth' },
    };
    const cfg = motifs[powerId] ?? motifs.lightning;

    const trackedNodes = [master];

    // 1. Swelling atmospheric anime charge pad
    const padFilter = this.ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(320, now);
    padFilter.frequency.exponentialRampToValueAtTime(2200, now + windupSec);
    padFilter.connect(master);

    const padOsc = this.ctx.createOscillator();
    padOsc.type = cfg.padWave;
    padOsc.frequency.setValueAtTime(cfg.bass, now);
    padOsc.frequency.exponentialRampToValueAtTime(cfg.bass * 1.5, now + totalDur);
    const padGain = this.ctx.createGain();
    padGain.gain.setValueAtTime(0.32, now);
    padGain.gain.exponentialRampToValueAtTime(0.05, now + totalDur);
    padOsc.connect(padGain);
    padGain.connect(padFilter);
    padOsc.start(now);
    padOsc.stop(now + totalDur + 0.04);
    trackedNodes.push(padOsc, padGain, padFilter);

    // 2. Rhythmic rising anime arpeggio notes leading directly into impact beat
    const stepDur = windupSec / cfg.arp.length;
    cfg.arp.forEach((freq, idx) => {
      const t = now + idx * stepDur;
      const osc = this.ctx.createOscillator();
      const noteFilter = this.ctx.createBiquadFilter();
      const noteGain = this.ctx.createGain();
      osc.type = cfg.wave;
      osc.frequency.setValueAtTime(freq, t);
      noteFilter.type = 'lowpass';
      noteFilter.frequency.setValueAtTime(1800, t);
      noteGain.gain.setValueAtTime(0.001, t);
      noteGain.gain.linearRampToValueAtTime(0.28 + idx * 0.04, t + 0.015);
      noteGain.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 1.45);
      osc.connect(noteFilter);
      noteFilter.connect(noteGain);
      noteGain.connect(master);
      osc.start(t);
      osc.stop(t + stepDur * 1.5);
      trackedNodes.push(osc, noteFilter, noteGain);
    });

    // 3. Final beat downbeat hit synced precisely at active strike release (`windupSec`)
    const dropTime = now + windupSec;
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(cfg.bass * 2, dropTime);
    sub.frequency.exponentialRampToValueAtTime(cfg.bass * 0.65, dropTime + 0.35);
    subGain.gain.setValueAtTime(0.5, dropTime);
    subGain.gain.exponentialRampToValueAtTime(0.001, dropTime + 0.38);
    sub.connect(subGain);
    subGain.connect(master);
    sub.start(dropTime);
    sub.stop(dropTime + 0.4);
    trackedNodes.push(sub, subGain);

    this._activeAttackMusic = { master, nodes: trackedNodes };
  }

  stopAttackMusic() {
    if (!this._activeAttackMusic) return;
    try {
      const { master, nodes } = this._activeAttackMusic;
      if (this.ctx && master) {
        master.gain.cancelScheduledValues(this.ctx.currentTime);
        master.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.03);
      }
      for (const n of nodes) {
        if (typeof n.stop === 'function') {
          try {
            n.stop(this.ctx ? this.ctx.currentTime + 0.06 : 0);
          } catch {
            // Already stopped
          }
        }
      }
    } catch {
      // Ignore cleanup errors
    }
    this._activeAttackMusic = null;
  }
}
