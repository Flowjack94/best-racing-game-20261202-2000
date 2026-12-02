// audio.js — every sound is synthesized in code (WebAudio, no files).
//
// Engine hum: two detuned oscillators whose pitch follows speed. Skid:
// looped noise through a bandpass, gain follows lateral slip. Countdown:
// short beeps, a higher one for GO. Finish: a small major arpeggio.
// Nothing plays until the first user gesture creates the context, and M
// mutes everything.

export function createAudio() {
  const audio = {
    ctx: null, master: null, engineOsc: null, engineOsc2: null,
    engineGain: null, skidGain: null, skidSrc: null, muted: false,
    ready: false,
  };

  function ensure() {
    if (audio.ready) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC();
      audio.ctx = ctx;
      audio.master = ctx.createGain();
      audio.master.gain.value = audio.muted ? 0 : 0.55;
      audio.master.connect(ctx.destination);

      // Engine: saw + square an octave down, through a lowpass.
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass'; filter.frequency.value = 900; filter.Q.value = 2;
      audio.engineGain = ctx.createGain(); audio.engineGain.gain.value = 0;
      audio.engineOsc = ctx.createOscillator(); audio.engineOsc.type = 'sawtooth';
      audio.engineOsc.frequency.value = 70;
      audio.engineOsc2 = ctx.createOscillator(); audio.engineOsc2.type = 'square';
      audio.engineOsc2.frequency.value = 35;
      const g2 = ctx.createGain(); g2.gain.value = 0.5;
      audio.engineOsc.connect(filter); audio.engineOsc2.connect(g2); g2.connect(filter);
      filter.connect(audio.engineGain); audio.engineGain.connect(audio.master);
      audio.engineOsc.start(); audio.engineOsc2.start();

      // Skid: white-noise loop through a bandpass.
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      audio.skidSrc = ctx.createBufferSource();
      audio.skidSrc.buffer = buf; audio.skidSrc.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 950; bp.Q.value = 1.1;
      audio.skidGain = ctx.createGain(); audio.skidGain.gain.value = 0;
      audio.skidSrc.connect(bp); bp.connect(audio.skidGain); audio.skidGain.connect(audio.master);
      audio.skidSrc.start();

      audio.ready = true;
      return true;
    } catch (e) {
      return false;
    }
  }

  function beep(freq, dur, type, vol, when) {
    if (!audio.ready) return;
    const t = audio.ctx.currentTime + (when || 0);
    const o = audio.ctx.createOscillator();
    const g = audio.ctx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol || 0.35, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(audio.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  return {
    ensure,
    get muted() { return audio.muted; },
    toggleMute() {
      audio.muted = !audio.muted;
      if (audio.master) audio.master.gain.value = audio.muted ? 0 : 0.55;
      return audio.muted;
    },
    // speedNorm 0..1, offTrack bool. Called every frame while racing.
    setEngine(speedNorm, drifting, offTrack) {
      if (!audio.ready) return;
      const t = audio.ctx.currentTime;
      const f = 62 + speedNorm * 205 + (drifting ? 26 : 0);
      audio.engineOsc.frequency.setTargetAtTime(f, t, 0.05);
      audio.engineOsc2.frequency.setTargetAtTime(f / 2, t, 0.05);
      audio.engineGain.gain.setTargetAtTime(0.05 + speedNorm * 0.075, t, 0.08);
      const skid = drifting ? 0.16 : offTrack ? 0.05 : 0;
      audio.skidGain.gain.setTargetAtTime(skid, t, 0.06);
    },
    idle() {
      if (!audio.ready) return;
      const t = audio.ctx.currentTime;
      audio.engineGain.gain.setTargetAtTime(0, t, 0.1);
      audio.skidGain.gain.setTargetAtTime(0, t, 0.1);
    },
    countBeep() { beep(880, 0.16, 'square', 0.28); },
    goBeep() { beep(1318, 0.42, 'square', 0.32); },
    scrape() { beep(180, 0.08, 'sawtooth', 0.1); },
    lapBeep() { beep(1046, 0.12, 'sine', 0.3); beep(1568, 0.2, 'sine', 0.3, 0.11); },
    fanfare() {
      const notes = [523, 659, 784, 1046, 784, 1046, 1318];
      notes.forEach((f, i) => beep(f, 0.34, 'triangle', 0.32, i * 0.13));
    },
    click() { beep(1200, 0.05, 'sine', 0.18); },
  };
}
