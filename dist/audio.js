// Frequencies in Hz. Short phrases leave the snow audible between gates.
const chimes = {
  click: [740], count: [523], start: [1047, 1568], gate: [880, 1319],
  trick: [659, 988, 1319], finish: [523, 659, 784, 1047, 1568],
};

// Fade each new band in over 6 m/s so speed changes never retrigger a cue.
function rush(speed, center) {
  const u = Math.max(0, Math.min(1, (speed - center + 3) / 6));
  return u * u * (3 - 2 * u);
}

export class MountainAudio {
  unlock() {
    if (!this.ctx) {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Audio) return;
      const ctx = this.ctx = new Audio();
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.6;
      this.master.connect(ctx.destination);

      this.voices = new Set();
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 7, ctx.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      this.pan = ctx.createStereoPanner();
      this.pan.connect(this.master);
      this.wind = this.layer(this.master);
      this.gusts = [-0.75, 0.75].map(side => {
        const pan = ctx.createStereoPanner();
        pan.pan.value = side;
        pan.connect(this.master);
        return this.layer(pan);
      });
      this.snow = this.layer(this.pan);
      this.edge = this.layer(this.pan);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  mute(muted) {
    this.muted = muted;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(muted ? 0 : 0.6, t, 0.009);
    if (muted) {
      this.update({ active: false });
      for (const source of this.voices) source.stop(t + 0.04);
    }
  }

  layer(output) {
    const source = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    source.buffer = this.noise;
    source.loop = true;
    filter.type = 'bandpass';
    filter.Q.value = 0.65;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(output);
    source.start(0, Math.random() * this.noise.duration);
    return { source, filter, gain: gain.gain };
  }

  update({ speed, turn = 0, air = 0, brake, board, active, ride, powder, party = 0 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!active || this.muted) {
      if (this.active) {
        for (const layer of [this.wind, ...this.gusts, this.snow, this.edge]) {
          layer.gain.setTargetAtTime(0, t, 0.03);
        }
        this.music?.gain.setTargetAtTime(0, t, 0.05);
      }
      this.active = false;
      this.peak = 0;
      return;
    }
    this.active = true;
    this.ride = ride;
    this.peak = air > 0 ? Math.max(this.peak || 0, air) : 0;
    const v = ride ? 6 : Math.min(40, Math.abs(speed));
    const fast = rush(v, 22), gale = rush(v, 28);
    const lift = Math.min(air, 1);
    const gust = 0.57*Math.sin(t*2.7) + 0.28*Math.sin(t*5.9) + 0.15*Math.sin(t*9.1);
    this.wind.filter.frequency.setTargetAtTime(155 + 8*v + 68*gust, t, 0.16);
    this.wind.gain.setTargetAtTime((0.009*v + 0.06*fast) * (1 + 0.17*gust), t, 0.12);

    // Independent noise on each side widens as the slipstream gets louder.
    const hiss = 0.001*v + 0.085*fast + 0.075*gale + 0.04*lift;
    for (let i = 0; i < 2; i++) {
      const layer = this.gusts[i];
      const pulse = gust*0.2 + (i ? 1 : -1)*Math.sin(t*3.4)*0.12;
      layer.filter.frequency.setTargetAtTime(650 + 450*fast + 920*gale + 350*lift + 520*pulse, t, 0.08);
      layer.gain.setTargetAtTime(hiss * (1 + pulse), t, 0.07);
    }

    // Separate the broad wash of displaced snow from the sharper loaded edge.
    const contact = air > 0 || ride ? 0 : Math.min(1, v / 9);
    const cut = Math.min(1, Math.abs(turn) + (brake ? 0.9 : 0));
    const chatter = 1 + cut * (0.1*Math.sin(t*47) + 0.08*Math.sin(t*71));
    const scrape = (board ? 1050 : 1700) + 25*v + 950*cut;
    this.snow.filter.frequency.setTargetAtTime((powder ? 370 : 610) + 14*v, t, 0.06);
    this.snow.gain.setTargetAtTime(contact * (0.07 + 0.17*cut) * (powder ? 1.4 : 1), t, 0.025);
    this.edge.filter.frequency.setTargetAtTime(scrape * (powder ? 0.62 : 1), t, 0.05);
    this.edge.gain.setTargetAtTime(contact * (0.045 + 0.21*cut) * chatter * (powder ? 0.38 : 1), t, 0.018);
    this.pan.pan.setTargetAtTime(-turn * 0.52, t, 0.06);
    this.party(party, t);
  }

  // Après-ski music from a terrace nearby: a muffled four-on-the-floor kick,
  // off-beat hats and a bass line, scheduled a little ahead of the clock.
  party(level, t) {
    if (!this.music) {
      if (level < 0.01) return;
      const gain = this.ctx.createGain(), muffle = this.ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = 900;
      gain.gain.value = 0;
      gain.connect(muffle).connect(this.master);
      this.music = { gain: gain.gain, input: gain, muffle, next: Math.ceil(t * 2.1) / 2.1, step: 0 };
    }
    const m = this.music, beat = 60 / 126;
    m.gain.setTargetAtTime(level * 0.42, t, 0.25);
    m.muffle.frequency.setTargetAtTime(500 + 2200 * level, t, 0.25);
    if (level < 0.01) { m.next = t + beat; return; }
    const notes = [55, 55, 65.4, 49];
    // Resume on the current beat without replaying missed beats after a pause.
    const at = Math.max(m.next, t);
    if (at < t + 0.2) {
      const bar = Math.floor(m.step / 4) % notes.length;
      this.tone(m.input, 150, 42, 0.9, 0.24, at);
      this.tone(m.input, notes[bar], notes[bar], 0.22, beat * 0.45, at + beat / 2, 'sawtooth');
      this.hat(m.input, at + beat / 2);
      m.next = at + beat;
      m.step++;
    }
  }

  tone(output, hz, end, volume, duration, at, type = 'sine') {
    const osc = this.ctx.createOscillator(), amp = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, at);
    osc.frequency.exponentialRampToValueAtTime(end, at + duration);
    amp.gain.setValueAtTime(volume, at);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(amp).connect(output);
    osc.start(at);
    osc.stop(at + duration);
  }

  hat(output, at) {
    const source = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter(), amp = this.ctx.createGain();
    source.buffer = this.noise;
    filter.type = 'highpass';
    filter.frequency.value = 7000;
    amp.gain.setValueAtTime(0.12, at);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
    source.connect(filter).connect(amp).connect(output);
    source.start(at, Math.random() * 5);
    source.stop(at + 0.06);
  }

  play(name) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const voice = (hz, end, volume, duration, delay = 0, noise = false) => {
      const t = now + delay;
      let source, gain, frequency;
      if (noise) {
        const layer = this.layer(this.master);
        ({ source, gain } = layer);
        frequency = layer.filter.frequency;
      } else {
        source = this.ctx.createOscillator();
        const amp = this.ctx.createGain();
        source.connect(amp).connect(this.master);
        frequency = source.frequency;
        gain = amp.gain;
        source.start(t);
      }
      frequency.setValueAtTime(hz, t);
      frequency.exponentialRampToValueAtTime(end, t + duration);
      gain.setValueAtTime(0, t);
      gain.linearRampToValueAtTime(volume, t + 0.008);
      gain.exponentialRampToValueAtTime(0.0001, t + duration);
      this.voices.add(source);
      source.onended = () => this.voices.delete(source);
      source.stop(t + duration);
    };
    if (name === 'jump') {
      voice(420, 120, 0.38, 0.15, 0, true);
      voice(1650, 4800, 0.31, 0.42, 0, true);
    }
    if (name === 'miss') voice(330, 165, 0.12, 0.26);
    // The grip rolling over a tower's sheaves: a quick double clunk.
    if (name === 'tower') {
      voice(190, 85, 0.17, 0.08);
      voice(170, 80, 0.15, 0.08, 0.12);
      voice(900, 400, 0.05, 0.06, 0, true);
    }
    if ((name === 'land' && !this.ride) || name === 'crash' || name === 'trick') {
      const crash = name === 'crash';
      const impact = crash ? 1.45 : 0.62 + 0.16*Math.min(3, this.peak || 0);
      voice(125, 43, 0.21*impact, 0.22);
      voice(740, 175, 0.38*impact, 0.28, 0, true);
      voice(crash ? 2900 : 2100, 370, 0.39*impact, crash ? 1.25 : 0.47, 0, true);
    }
    chimes[name]?.forEach((hz, i) => {
      const short = name === 'click' || name === 'count';
      voice(hz, hz, short ? 0.08 : 0.13, short ? 0.1 : 0.45, i * (name === 'finish' ? 0.13 : 0.075));
    });
  }
}
