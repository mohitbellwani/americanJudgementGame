const MUSIC_KEY = 'aj_music_enabled';
const SFX_KEY = 'aj_sfx_enabled';

// Mid-octave lush lounge chords (261Hz–660Hz) so phone speakers reproduce them warmly & audibly
const CHORDS = [
  [261.63, 329.63, 392.0, 440.0, 523.25], // Fmaj9/C
  [293.66, 349.23, 440.0, 523.25, 659.25], // Dm9
  [233.08, 293.66, 349.23, 440.0, 587.33], // Bbmaj9
  [261.63, 329.63, 392.0, 493.88, 587.33], // C6/9
];

// Minimal 44-byte silent PCM WAV to nudge mobile browsers onto the media playback audio route
const SILENT_WAV_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

/**
 * Web Audio synthesizer for relaxing background chords and card/win sound effects,
 * tuned for mobile speaker audibility and reliable touch-gesture unlocking.
 */
export function createAudioEngine() {
  let musicEnabled = localStorage.getItem(MUSIC_KEY) !== 'false';
  let sfxEnabled = localStorage.getItem(SFX_KEY) !== 'false';

  let ctx = null;
  let compressor = null;
  let masterGain = null;
  let musicGain = null;
  let sfxGain = null;
  let musicFilter = null;
  let noiseBuffer = null;
  let silentUnlockBuffer = null;
  let chordTimer = null;
  let chordIndex = 0;
  let chordCount = 0;
  let unlocked = false;
  let htmlAudioUnlocked = false;

  function ensureContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!ctx) {
      ctx = new AudioCtx({ latencyHint: 'interactive' });

      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 3.5;
      compressor.attack.value = 0.01;
      compressor.release.value = 0.18;

      masterGain = ctx.createGain();
      masterGain.gain.value = 1.0;
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 2400;
      musicFilter.Q.value = 0.65;

      musicGain = ctx.createGain();
      musicGain.gain.value = musicEnabled ? 0.42 : 0;
      musicFilter.connect(musicGain);
      musicGain.connect(compressor);

      sfxGain = ctx.createGain();
      sfxGain.gain.value = sfxEnabled ? 0.85 : 0;
      sfxGain.connect(compressor);

      const len = Math.floor(ctx.sampleRate * 0.25);
      noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      silentUnlockBuffer = ctx.createBuffer(1, 1, ctx.sampleRate);

      ctx.addEventListener('statechange', () => {
        if (ctx && ctx.state === 'running') {
          onContextRunning();
        }
      });
    }
    return ctx;
  }

  function nudgeMobileAudioRoute() {
    try {
      if (typeof navigator !== 'undefined' && navigator.audioSession) {
        navigator.audioSession.type = 'playback';
      }
    } catch {}

    if (!htmlAudioUnlocked && typeof Audio === 'function') {
      htmlAudioUnlocked = true;
      try {
        const el = new Audio(SILENT_WAV_URI);
        el.setAttribute('playsinline', '');
        el.volume = 0.01;
        const p = el.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
    }
  }

  function playSilentUnlockPulse(c) {
    if (!c || !silentUnlockBuffer) return;
    try {
      const src = c.createBufferSource();
      src.buffer = silentUnlockBuffer;
      src.connect(c.destination);
      src.start(0);
    } catch {}
  }

  function playAmbientChord() {
    if (!ctx || !musicEnabled || document.hidden || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const chord = CHORDS[chordIndex % CHORDS.length];
    chordIndex++;
    chordCount++;

    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const voiceGain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime((idx - 2) * 4, now);

      const duration = 5.4;
      const peak = 0.65 / chord.length;
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(peak, now + 0.55 + idx * 0.08);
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
    nudgeMobileAudioRoute();
    const c = ensureContext();
    if (!c) return;
    playSilentUnlockPulse(c);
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

  function withRunningContext(fn) {
    if (!sfxEnabled) return;
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'running') {
      fn(c);
      return;
    }
    nudgeMobileAudioRoute();
    playSilentUnlockPulse(c);
    if (typeof c.resume === 'function') {
      c.resume()
        .then(() => {
          if (c.state === 'running') {
            onContextRunning();
            fn(c);
          }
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
      musicGain.gain.linearRampToValueAtTime(musicEnabled ? 0.42 : 0, now + 0.2);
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
      sfxGain.gain.setValueAtTime(sfxEnabled ? 0.85 : 0, ctx.currentTime);
    }
  }

  function playCard() {
    withRunningContext((c) => {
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
        ng.gain.linearRampToValueAtTime(0.4, now + 0.006);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

        noise.connect(bp);
        bp.connect(ng);
        ng.connect(sfxGain);
        noise.start(now);
        noise.stop(now + 0.075);
      }

      const thump = c.createOscillator();
      const tg = c.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(210, now);
      thump.frequency.exponentialRampToValueAtTime(95, now + 0.07);
      tg.gain.setValueAtTime(0.28, now);
      tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      thump.connect(tg);
      tg.connect(sfxGain);
      thump.start(now);
      thump.stop(now + 0.085);
    });
  }

  function playBid() {
    withRunningContext((c) => {
      const now = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.06);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(now);
      osc.stop(now + 0.08);
    });
  }

  function playTurnChime() {
    withRunningContext((c) => {
      const now = c.currentTime;
      [659.25, 880.0].forEach((freq, idx) => {
        const osc = c.createOscillator();
        const g = c.createGain();
        const t = now + idx * 0.075;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.18, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
        osc.connect(g);
        g.connect(sfxGain);
        osc.start(t);
        osc.stop(t + 0.26);
      });
    });
  }

  function playTrumpReveal() {
    withRunningContext((c) => {
      const now = c.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const osc = c.createOscillator();
        const g = c.createGain();
        const t = now + idx * 0.06;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.16, t + 0.016);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
        osc.connect(g);
        g.connect(sfxGain);
        osc.start(t);
        osc.stop(t + 0.36);
      });
    });
  }

  function playTrickWin() {
    withRunningContext((c) => {
      const now = c.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = c.createOscillator();
        const g = c.createGain();
        const t = now + idx * 0.065;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.2, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        osc.connect(g);
        g.connect(sfxGain);
        osc.start(t);
        osc.stop(t + 0.3);
      });
    });
  }

  function playRoundWin() {
    withRunningContext((c) => {
      const now = c.currentTime;
      [392.0, 493.88, 587.33, 783.99].forEach((freq, idx) => {
        const osc = c.createOscillator();
        const g = c.createGain();
        const t = now + idx * 0.075;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.2, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
        osc.connect(g);
        g.connect(sfxGain);
        osc.start(t);
        osc.stop(t + 0.48);
      });
    });
  }

  function playGameWin() {
    withRunningContext((c) => {
      const now = c.currentTime;
      const notes = [392.0, 493.88, 587.33, 783.99, 987.77, 1174.66];
      notes.forEach((freq, idx) => {
        const osc = c.createOscillator();
        const g = c.createGain();
        const t = now + idx * 0.085;
        osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.22, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
        osc.connect(g);
        g.connect(sfxGain);
        osc.start(t);
        osc.stop(t + 0.75);
      });
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopMusicLoop();
    } else if (unlocked && musicEnabled) {
      unlock();
    }
  });

  function handleGesture() {
    if (ctx && ctx.state === 'running' && unlocked) return;
    unlock();
  }

  ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'click', 'keydown'].forEach((evt) => {
    document.addEventListener(evt, handleGesture, { capture: true, passive: true });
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
    playTrumpReveal,
    playTrickWin,
    playRoundWin,
    playGameWin,
    getState: () => ({
      state: ctx ? ctx.state : 'uninitialized',
      unlocked,
      musicEnabled,
      sfxEnabled,
      musicGain: musicGain ? musicGain.gain.value : 0,
      sfxGain: sfxGain ? sfxGain.gain.value : 0,
      chordCount,
    }),
  };
}
