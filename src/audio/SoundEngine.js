const IDB_NAME = 'blade_fight_audio_db';
const IDB_STORE = 'tracks';
const IDB_KEY = 'custom_gaming_music';

function openAudioDb() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveTrackBlob(file) {
  try {
    const db = await openAudioDb();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ name: file.name, blob: file }, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
}

async function loadTrackBlob() {
  try {
    const db = await openAudioDb();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function deleteTrackBlob() {
  try {
    const db = await openAudioDb();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
}

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.unlocked = false;

    this.musicEnabled = true;
    this.sfxEnabled = true;
    this.musicMode = 'game'; // 'game' | 'custom' | 'off'
    this.onlyMySounds = true;
    this.masterVolume = 1.0;
    this.musicVolume = 0.55;
    this.sfxVolume = 0.75;
    this.sdkMuted = false;

    this.customAudio = null;
    this.customAudioUrl = '';
    this.customTrackName = '';
    this._customRestored = false;

    this.currentTrack = null; // 'lobby' | 'battle' | 'dark' | 'boss' | null
    this.musicTimer = null;
    this.stepIndex = 0;
    this.lastPlayed = new Map();
  }

  async restoreCustomMusic() {
    if (this._customRestored || typeof window === 'undefined') return null;
    this._customRestored = true;
    const saved = await loadTrackBlob();
    if (saved?.blob) {
      this._attachCustomBlob(saved.blob, saved.name || 'My Gaming Music');
      return saved.name || 'My Gaming Music';
    }
    return null;
  }

  _attachCustomBlob(blob, name) {
    if (this.customAudio) {
      try {
        this.customAudio.pause();
      } catch {}
    }
    if (this.customAudioUrl) {
      try {
        URL.revokeObjectURL(this.customAudioUrl);
      } catch {}
    }
    this.customAudioUrl = URL.createObjectURL(blob);
    this.customTrackName = name || 'My Gaming Music';
    const audio = new Audio(this.customAudioUrl);
    audio.loop = true;
    audio.preload = 'auto';
    this.customAudio = audio;
    this._syncCustomAudioState();
  }

  async setCustomMusicFile(file) {
    if (!file || typeof window === 'undefined') return '';
    this._attachCustomBlob(file, file.name);
    this.musicMode = 'custom';
    this.musicEnabled = true;
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    saveTrackBlob(file);
    this._applyVolumes();
    this._syncCustomAudioState(true);
    return this.customTrackName;
  }

  clearCustomMusic() {
    if (this.customAudio) {
      try {
        this.customAudio.pause();
      } catch {}
      this.customAudio = null;
    }
    if (this.customAudioUrl) {
      try {
        URL.revokeObjectURL(this.customAudioUrl);
      } catch {}
      this.customAudioUrl = '';
    }
    this.customTrackName = '';
    if (this.musicMode === 'custom') this.musicMode = 'game';
    deleteTrackBlob();
    this._applyVolumes();
    if (this.currentTrack && this.unlocked && this.musicMode === 'game' && this.musicEnabled) {
      this._startLoop();
    }
  }

  _syncCustomAudioState(forcePlay = false) {
    if (!this.customAudio) return;
    const shouldPlay =
      this.musicMode === 'custom' &&
      this.musicEnabled &&
      !this.sdkMuted &&
      (this.unlocked || forcePlay);

    this.customAudio.volume = Math.max(0, Math.min(1, this.musicVolume * this.masterVolume));
    if (shouldPlay) {
      if (this.customAudio.paused) {
        this.customAudio.play().catch(() => {});
      }
    } else if (!this.customAudio.paused) {
      try {
        this.customAudio.pause();
      } catch {}
    }
  }

  unlock() {
    if (typeof window === 'undefined') return;
    this.unlocked = true;
    this.restoreCustomMusic().then(() => this._syncCustomAudioState());

    if (!this.ctx && (this.sfxEnabled || (this.musicEnabled && this.musicMode === 'game'))) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.musicGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();

        this.musicGain.connect(this.masterGain);
        this.sfxGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);
        this._applyVolumes();
      }
    }
    if (this.ctx?.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.currentTrack && !this.musicTimer && this.musicMode === 'game' && this.musicEnabled) {
      this._startLoop();
    }
    this._syncCustomAudioState();
  }

  applySettings(settings) {
    if (typeof settings.musicEnabled === 'boolean') this.musicEnabled = settings.musicEnabled;
    if (typeof settings.sfxEnabled === 'boolean') this.sfxEnabled = settings.sfxEnabled;
    if (settings.musicMode === 'game' || settings.musicMode === 'custom' || settings.musicMode === 'off') {
      this.musicMode = settings.musicMode;
    }
    if (typeof settings.onlyMySounds === 'boolean') this.onlyMySounds = settings.onlyMySounds;
    if (typeof settings.masterVolume === 'number') this.masterVolume = settings.masterVolume;
    if (typeof settings.musicVolume === 'number') this.musicVolume = settings.musicVolume;
    if (typeof settings.sfxVolume === 'number') this.sfxVolume = settings.sfxVolume;

    if (this.musicMode === 'off' || !this.musicEnabled || this.musicMode === 'custom') {
      if (this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    } else if (this.currentTrack && !this.musicTimer && this.unlocked) {
      this._startLoop();
    }

    this._applyVolumes();
    this._syncCustomAudioState();
  }

  setSdkMuted(muted) {
    this.sdkMuted = Boolean(muted);
    this._applyVolumes();
    this._syncCustomAudioState();
  }

  _applyVolumes() {
    this._syncCustomAudioState();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const muted = this.sdkMuted;
    const master = this.masterVolume;
    const playBuiltInMusic = this.musicEnabled && this.musicMode === 'game';
    this.masterGain.gain.setTargetAtTime(muted ? 0 : master, now, 0.04);
    this.musicGain.gain.setTargetAtTime(playBuiltInMusic ? this.musicVolume * 0.28 : 0, now, 0.08);
    this.sfxGain.gain.setTargetAtTime(this.sfxEnabled ? this.sfxVolume * 0.5 : 0, now, 0.04);
  }

  setMusicTrack(track) {
    if (this.currentTrack === track) return;
    this.currentTrack = track;
    this.stepIndex = 0;
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (track && this.unlocked && this.musicMode === 'game' && this.musicEnabled) {
      this._startLoop();
    }
    this._syncCustomAudioState();
  }

  stopMusic() {
    this.currentTrack = null;
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.customAudio && !this.customAudio.paused) {
      try {
        this.customAudio.pause();
      } catch {}
    }
  }

  _startLoop() {
    if (!this.ctx || !this.currentTrack || this.musicMode !== 'game' || !this.musicEnabled) return;
    const intervals = {
      lobby: 340,
      battle: 185,
      dark: 230,
      boss: 150,
    };
    const ms = intervals[this.currentTrack] || 220;
    this.musicTimer = setInterval(() => this._tickMusic(), ms);
  }

  _tickMusic() {
    if (
      !this.ctx ||
      !this.unlocked ||
      !this.musicEnabled ||
      this.musicMode !== 'game' ||
      this.sdkMuted ||
      !this.currentTrack
    ) {
      return;
    }
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const step = this.stepIndex++;

    if (this.currentTrack === 'lobby') {
      const chords = [
        [293.66, 349.23, 440.0, 587.33],
        [233.08, 293.66, 349.23, 466.16],
        [261.63, 329.63, 392.0, 523.25],
        [220.0, 277.18, 329.63, 440.0],
      ];
      const chord = chords[Math.floor(step / 8) % chords.length];
      const note = chord[step % 4];
      this._tone(note, 'triangle', now, 0.3, 0.22, this.musicGain);
      if (step % 8 === 0) {
        this._tone(chord[0] / 2, 'sine', now, 0.9, 0.28, this.musicGain);
      }
    } else if (this.currentTrack === 'battle') {
      const bass = [146.83, 146.83, 174.61, 146.83, 130.81, 130.81, 164.81, 196.0];
      const lead = [587.33, 0, 659.25, 698.46, 587.33, 523.25, 587.33, 440.0];
      const bNote = bass[step % bass.length];
      const lNote = lead[step % lead.length];
      this._tone(bNote, 'sawtooth', now, 0.14, 0.18, this.musicGain, 520);
      if (lNote > 0 && (step % 2 === 0 || step % 4 === 3)) {
        this._tone(lNote, 'square', now, 0.12, 0.09, this.musicGain, 1400);
      }
      if (step % 2 === 0) this._drum(now, step % 4 === 0 ? 110 : 180, 0.07, 0.14);
    } else if (this.currentTrack === 'dark') {
      const bass = [110.0, 110.0, 116.54, 110.0, 98.0, 110.0, 130.81, 103.83];
      this._tone(bass[step % bass.length], 'sawtooth', now, 0.18, 0.2, this.musicGain, 380);
      if (step % 4 === 2) {
        this._tone(bass[step % bass.length] * 3, 'sine', now, 0.25, 0.12, this.musicGain);
      }
      if (step % 2 === 0) this._drum(now, 85, 0.08, 0.16);
    } else if (this.currentTrack === 'boss') {
      const bass = [130.81, 130.81, 155.56, 130.81, 146.83, 130.81, 174.61, 196.0];
      const lead = [523.25, 622.25, 587.33, 523.25, 783.99, 698.46, 622.25, 587.33];
      this._tone(bass[step % bass.length], 'sawtooth', now, 0.12, 0.24, this.musicGain, 680);
      this._tone(lead[step % lead.length], 'square', now, 0.1, 0.11, this.musicGain, 1800);
      this._drum(now, step % 2 === 0 ? 95 : 160, 0.06, 0.2);
    }
  }

  _tone(freq, type, startTime, duration, volume, dest, filterFreq = null) {
    if (!this.ctx || !dest) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    if (filterFreq) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(filterFreq, startTime);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  _drum(startTime, freq, duration, volume) {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);
    osc.frequency.exponentialRampToValueAtTime(32, startTime + duration);
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
  }

  _canPlay(name, cooldownMs = 55) {
    if (!this.ctx || !this.unlocked || !this.sfxEnabled || this.sdkMuted) return false;
    const nowMs = performance.now();
    const prev = this.lastPlayed.get(name) || 0;
    if (nowMs - prev < cooldownMs) return false;
    this.lastPlayed.set(name, nowMs);
    return true;
  }

  play(name) {
    const cooldowns = {
      swing: 90,
      clash: 75,
      crit: 80,
      enemyHit: 55,
      enemyDeath: 65,
      xp: 45,
      coin: 60,
      levelUp: 250,
      evolution: 400,
      bossSpawn: 500,
      bossAttack: 200,
      playerHit: 120,
      playerDeath: 400,
      victory: 400,
      defeat: 400,
      click: 40,
      roomJoin: 150,
      countdown: 180,
      nitro: 320,
      swordBreak: 80,
      kill_confirm: 70,
      kill_double: 70,
      kill_triple: 70,
      kill_mega: 70,
      kill_king: 90,
      parry: 65,
      dash: 110,
      nearMiss: 240,
      clutch: 140,
      bountyClaim: 140,
      zoneCapture: 180,
      perkPick: 90,
      tierUp: 160,
      shieldPickup: 80,
      speedPotion: 80,
    };
    if (!this._canPlay(name, cooldowns[name] ?? 60)) return;
    const now = this.ctx.currentTime;
    const dest = this.sfxGain;

    switch (name) {
      case 'swordBreak':
        this._tone(1760 + Math.random() * 200, 'triangle', now, 0.08, 0.16, dest);
        this._sweep(920, 340, 'sawtooth', now + 0.02, 0.14, 0.12, dest, 1800);
        break;
      case 'click':
        this._tone(640, 'triangle', now, 0.055, 0.24, dest);
        break;
      case 'roomJoin':
        this._tone(440, 'triangle', now, 0.09, 0.25, dest);
        this._tone(659.25, 'triangle', now + 0.07, 0.14, 0.25, dest);
        break;
      case 'countdown':
        this._tone(523.25, 'sine', now, 0.1, 0.3, dest);
        break;
      case 'swing':
        this._sweep(420, 170, 'triangle', now, 0.08, 0.16, dest);
        break;
      case 'clash':
        this._tone(1320, 'square', now, 0.05, 0.16, dest);
        this._tone(1860, 'triangle', now + 0.02, 0.07, 0.15, dest);
        break;
      case 'parry':
        this._tone(1568, 'triangle', now, 0.06, 0.24, dest);
        this._sweep(1180, 2349, 'sine', now + 0.015, 0.14, 0.22, dest);
        this._tone(2637, 'triangle', now + 0.04, 0.12, 0.18, dest);
        break;
      case 'dash':
        this._sweep(340, 960, 'triangle', now, 0.11, 0.2, dest);
        this._sweep(880, 360, 'sine', now + 0.03, 0.1, 0.12, dest);
        break;
      case 'nearMiss':
        this._sweep(520, 1240, 'sine', now, 0.11, 0.18, dest);
        this._tone(1318.5, 'triangle', now + 0.055, 0.09, 0.14, dest);
        break;
      case 'clutch':
        this._sweep(180, 62, 'sawtooth', now, 0.16, 0.28, dest);
        [659.25, 880, 1318.51, 1760].forEach((f, i) => {
          this._tone(f, 'triangle', now + i * 0.045, 0.18, 0.22, dest);
        });
        break;
      case 'bountyClaim':
        this._sweep(190, 56, 'sawtooth', now, 0.16, 0.28, dest);
        [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => {
          this._tone(f, 'triangle', now + i * 0.05, 0.2, 0.24, dest);
        });
        break;
      case 'zoneCapture':
        [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
          this._tone(f, 'sine', now + i * 0.05, 0.22, 0.22, dest);
        });
        break;
      case 'perkPick':
        this._tone(783.99, 'triangle', now, 0.08, 0.22, dest);
        this._tone(1174.66, 'sine', now + 0.055, 0.14, 0.22, dest);
        break;
      case 'tierUp':
        this._sweep(440, 880, 'triangle', now, 0.14, 0.2, dest);
        [880, 1108.73, 1318.51].forEach((f, i) => {
          this._tone(f, 'triangle', now + 0.05 + i * 0.05, 0.16, 0.2, dest);
        });
        break;
      case 'shieldPickup':
        this._tone(587.33, 'sine', now, 0.08, 0.2, dest);
        this._tone(880, 'triangle', now + 0.05, 0.14, 0.2, dest);
        break;
      case 'speedPotion':
        this._sweep(380, 1120, 'triangle', now, 0.16, 0.2, dest);
        break;
      case 'crit':
        this._sweep(980, 1560, 'sawtooth', now, 0.11, 0.24, dest);
        this._tone(1975, 'triangle', now + 0.04, 0.12, 0.22, dest);
        break;
      case 'enemyHit':
        this._sweep(260, 110, 'sawtooth', now, 0.06, 0.17, dest);
        break;
      case 'enemyDeath':
        this._sweep(310, 75, 'square', now, 0.11, 0.18, dest);
        break;
      case 'xp':
        this._tone(880 + Math.random() * 140, 'sine', now, 0.06, 0.14, dest);
        break;
      case 'coin':
        this._tone(987.77, 'sine', now, 0.07, 0.2, dest);
        this._tone(1318.51, 'sine', now + 0.05, 0.12, 0.2, dest);
        break;
      case 'levelUp':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          this._tone(f, 'triangle', now + i * 0.065, 0.18, 0.26, dest);
        });
        break;
      case 'evolution':
        [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) => {
          this._tone(f, 'sawtooth', now + i * 0.06, 0.24, 0.2, dest, 2200);
        });
        break;
      case 'bossSpawn':
        this._sweep(160, 52, 'sawtooth', now, 0.55, 0.36, dest);
        this._tone(110, 'square', now + 0.1, 0.5, 0.2, dest, 400);
        break;
      case 'bossAttack':
        this._sweep(220, 48, 'sawtooth', now, 0.35, 0.32, dest);
        break;
      case 'playerHit':
        this._sweep(190, 70, 'sawtooth', now, 0.12, 0.3, dest);
        break;
      case 'playerDeath':
        [330, 261.63, 196, 130.81].forEach((f, i) => {
          this._tone(f, 'sawtooth', now + i * 0.1, 0.22, 0.22, dest, 900);
        });
        break;
      case 'victory':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
          this._tone(f, 'triangle', now + i * 0.08, 0.26, 0.26, dest);
        });
        break;
      case 'defeat':
        [293.66, 261.63, 220, 174.61].forEach((f, i) => {
          this._tone(f, 'triangle', now + i * 0.11, 0.24, 0.24, dest);
        });
        break;
      case 'nitro':
        this._sweep(240, 760, 'triangle', now, 0.14, 0.16, dest);
        this._sweep(480, 1180, 'sine', now + 0.02, 0.12, 0.1, dest);
        break;
      case 'kill_confirm':
        this._sweep(165, 48, 'sawtooth', now, 0.14, 0.34, dest);
        this._tone(1046.5, 'triangle', now, 0.09, 0.24, dest);
        this._tone(1567.98, 'sine', now + 0.055, 0.16, 0.28, dest);
        break;
      case 'kill_double':
        this._sweep(185, 52, 'sawtooth', now, 0.16, 0.36, dest);
        [880, 1174.66, 1567.98].forEach((f, i) => {
          this._tone(f, 'triangle', now + i * 0.055, 0.16, 0.25, dest);
        });
        break;
      case 'kill_triple':
        this._sweep(210, 56, 'sawtooth', now, 0.18, 0.38, dest);
        [987.77, 1318.51, 1760, 2093].forEach((f, i) => {
          this._tone(f, 'triangle', now + i * 0.055, 0.18, 0.26, dest);
        });
        break;
      case 'kill_mega':
      case 'kill_king':
        this._sweep(230, 52, 'sawtooth', now, 0.22, 0.4, dest);
        [783.99, 1046.5, 1318.51, 1567.98, 2093].forEach((f, i) => {
          this._tone(f, i >= 3 ? 'sawtooth' : 'triangle', now + i * 0.055, 0.22, 0.24, dest, 2800);
        });
        break;
      default:
        break;
    }
  }

  _sweep(fromFreq, toFreq, type, startTime, duration, volume, dest) {
    if (!this.ctx || !dest) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fromFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, toFreq), startTime + duration);
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}

export const soundEngine = new SoundEngine();
