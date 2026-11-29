const MUSIC_KEY = 'aj_music_enabled';
const SFX_KEY = 'aj_sfx_enabled';

const CHORDS = [
  [174.61, 220.0, 261.63, 329.63, 392.0], // Fmaj9
  [146.83, 220.0, 261.63, 329.63, 349.23], // Dm9
  [116.54, 174.61, 220.0, 293.66, 349.23], // Bbmaj7
  [130.81, 196.0, 220.0, 293.66, 329.63], // C6/9
];

export function createAudioEngine() {
  let musicEnabled = localStorage.getItem(MUSIC_KEY) !== 'false';
  let sfxEnabled = localStorage.getItem(SFX_KEY) !== 'false';

  let ctx = null;
  let masterGain = null;
  let musicGain = null;
  let sfxGain = null;
  let musicFilter = null;
  let noiseBuffer = null;
  let chordTimer = null;
  let chordIndex = 0;
  let unlocked = false;

  function ensureContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!ctx) {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.95;
      masterGain.connect(ctx.destination);

      musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 980;
      musicFilter.Q.value = 0.7;

      musicGain = ctx.createGain();
      musicGain.gain.value = musicEnabled ? 0.18 : 0;
      musicFilter.connect(musicGain);
      musicGain.connect(masterGain);

      sfxGain = ctx.createGain();
      sfxGain.gain.value = sfxEnabled ? 0.55 : 0;
      sfxGain.connect(masterGain);

      const len = Math.floor(ctx.sampleRate * 0.25);
      noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return ctx;
  }

  function playAmbientChord() {
    if (!ctx || !musicEnabled || document.hidden || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const chord = CHORDS[chordIndex % CHORDS.length];
    chordIndex++;

    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const voiceGain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime((idx - 2) * 3.5, now);

      const duration = 5.6;
      const peak = 0.34 / chord.length;
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(peak, now + 0.85 + idx * 0.1);
      voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(voiceGain);
      voiceGain.connect(musicFilter);
      osc.start(now);
      osc.stop(now + duration + 0.12);
    });
  }

  function startMusicLoop() {
    if (!musicEnabled || document.hidden) return;
    const c = ensureContext();
    if (!c || c.state !== 'running') return;
    if (!chordTimer) {
      playAmbientChord();
      chordTimer = setInterval(playAmbientChord, 5000);
    }
  }

  function stopMusicLoop() {
    if (chordTimer) {
      clearInterval(chordTimer);
      chordTimer = null;
    }
  }

  function onContextRunning() {
    unlocked = true;
    if (musicEnabled && !document.hidden) {
      startMusicLoop();
    }
  }

  function unlock() {
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'running') {
      onContextRunning();
      return;
    }
    if (typeof c.resume === 'function') {
      c.resume()
        .then(() => {
          if (c.state === 'running') onContextRunning();
        })
        .catch(() => {});
    }
  }

  function setMusicEnabled(enabled) {
    musicEnabled = Boolean(enabled);
    localStorage.setItem(MUSIC_KEY, String(musicEnabled));
    unlock();
    if (ctx && musicGain) {
      const now = ctx.currentTime;
      musicGain.gain.cancelScheduledValues(now);
      musicGain.gain.linearRampToValueAtTime(musicEnabled ? 0.18 : 0, now + 0.25);
    }
    if (musicEnabled) {
      if (ctx && ctx.state === 'running') startMusicLoop();
    } else {
      stopMusicLoop();
    }
  }

  function setSfxEnabled(enabled) {
    sfxEnabled = Boolean(enabled);
    localStorage.setItem(SFX_KEY, String(sfxEnabled));
    unlock();
    if (ctx && sfxGain) {
      sfxGain.gain.setValueAtTime(sfxEnabled ? 0.55 : 0, ctx.currentTime);
    }
  }

  function playCard() {
    if (!sfxEnabled) return;
    const c = ensureContext();
    if (!c) return;
    if (c.state !== 'running') {
      unlock();
      return;
    }
    const now = c.currentTime;

    if (noiseBuffer) {
      const noise = c.createBufferSource();
      noise.buffer = noiseBuffer;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, now);
      bp.frequency.exponentialRampToValueAtTime(950, now + 0.055);
      bp.Q.value = 1.4;

      const ng = c.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.32, now + 0.006);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

      noise.connect(bp);
      bp.connect(ng);
      ng.connect(sfxGain);
      noise.start(now);
      noise.stop(now + 0.07);
    }

    const thump = c.createOscillator();
    const tg = c.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(125, now);
    thump.frequency.exponentialRampToValueAtTime(52, now + 0.07);
    tg.gain.setValueAtTime(0.22, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    thump.connect(tg);
    tg.connect(sfxGain);
    thump.start(now);
    thump.stop(now + 0.08);
  }

  function playBid() {
    if (!sfxEnabled) return;
    const c = ensureContext();
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;

    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(410, now + 0.055);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.connect(g);
    g.connect(sfxGain);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  function playTurnChime() {
    if (!sfxEnabled) return;
    const c = ensureContext();
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;

    [659.25, 830.61].forEach((freq, idx) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      const t = now + idx * 0.075;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.25);
    });
  }

  function playTrickWin() {
    if (!sfxEnabled) return;
    const c = ensureContext();
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;

    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      const t = now + idx * 0.065;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.13, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  function playRoundWin() {
    if (!sfxEnabled) return;
    const c = ensureContext();
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;

    [349.23, 440.0, 523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      const t = now + idx * 0.075;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.13, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  function playGameWin() {
    if (!sfxEnabled) return;
    const c = ensureContext();
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;

    const notes = [392.0, 493.88, 587.33, 783.99, 987.77, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      const t = now + idx * 0.085;
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.15, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.75);
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopMusicLoop();
    } else if (unlocked && musicEnabled) {
      unlock();
    }
  });

  // Keep attempting unlock on user gestures (including touchend/click for iOS Safari) until AudioContext is running
  function handleGesture() {
    if (ctx && ctx.state === 'running' && unlocked) return;
    unlock();
  }

  ['click', 'touchend', 'pointerdown', 'keydown'].forEach((evt) => {
    window.addEventListener(evt, handleGesture, { passive: true });
  });

  return {
    unlock,
    isMusicEnabled: () => musicEnabled,
    isSfxEnabled: () => sfxEnabled,
    setMusicEnabled,
    setSfxEnabled,
    playCard,
    playBid,
    playTurnChime,
    playTrickWin,
    playRoundWin,
    playGameWin,
  };
}
