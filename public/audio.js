// Bidirectional Team Radio Audio Engine:
// - Live Mode: 16kHz PCM Mic (with multi-frame Noise Gate VAD) + 24kHz PCM Engineer Out + F1 Radio EQ/Beep
// - Eco Mode:  Browser Spanish SpeechRecognition (0 audio tokens!) + Spanish Neural TTS + F1 Radio Beep

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export class TeamRadioAudioEngine {
  constructor({ onMicChunk, onSpeechEnd, onEcoTranscript, onSpeakingState, onLevel }) {
    this.onMicChunk = onMicChunk;
    this.onSpeechEnd = onSpeechEnd;
    this.onEcoTranscript = onEcoTranscript;
    this.onSpeakingState = onSpeakingState;
    this.onLevel = onLevel;
    this._lastDriverSpeaking = false;

    this.captureCtx = null;
    this.playbackCtx = null;
    this.mediaStream = null;
    this.workletNode = null;

    this.micReady = false;
    this.micMuted = false;
    this.pttMode = false; // false = Open Mic (VAD), true = Push-to-Talk
    this.pttActive = false;

    // Multi-frame Noise Gate VAD (blocks FFB wheel bumps & engine hum -> huge Gemini Live token savings!)
    this.vadThreshold = 0.025;
    this.vadConfirmFrames = 2; // require 2 consecutive 100ms frames above threshold
    this.vadConsecutive = 0;
    this.vadHangoverMs = 650;
    this.vadSpeaking = false;
    this.lastVoiceAt = 0;

    // Eco mode browser SpeechRecognition + SpeechSynthesis (with strict anti-echo loop guard!)
    this.ecoMode = true;
    this.recognition = null;
    this.ecoListening = false;
    this.isSpeakingTts = false;
    this.echoGuardUntil = 0;
    this.lastSpokenNorm = '';
    this.cachedSpanishVoice = null;

    this.radioFxEnabled = true;
    this.volume = 0.95;

    this.nextPlayTime = 0;
    this.activeSources = new Set();
    this.outputGain = null;
    this.isPlayingTurn = false;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = () => this._pickSpanishVoice();
      this._pickSpanishVoice();
    }
  }

  _pickSpanishVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    // Prefer natural Spanish male/neural voices in Edge/Chrome Windows
    const preferred =
      voices.find((v) => /es[-_](ES|MX|US|419)/i.test(v.lang) && /alvaro|jorge|diego|raul|pablo|alonso|natural|online/i.test(v.name)) ||
      voices.find((v) => /es[-_](ES|MX|US)/i.test(v.lang) && /microsoft|google/i.test(v.name)) ||
      voices.find((v) => /^es/i.test(v.lang));
    this.cachedSpanishVoice = preferred || null;
    return this.cachedSpanishVoice;
  }

  setVadThreshold(val) {
    this.vadThreshold = Math.max(0.005, Math.min(0.12, Number(val) || 0.025));
  }

  setRadioFx(enabled) {
    this.radioFxEnabled = Boolean(enabled);
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1.5, Number(val) || 0.95));
    if (this.outputGain) {
      this.outputGain.gain.value = this.volume;
    }
  }

  async ensurePlaybackContext() {
    if (!this.playbackCtx) {
      this.playbackCtx = new AudioContext({ sampleRate: 24000 });
      this._buildOutputChain();
    }
    if (this.playbackCtx.state === 'suspended') {
      await this.playbackCtx.resume();
    }
  }

  _buildOutputChain() {
    const ctx = this.playbackCtx;
    this.outputGain = ctx.createGain();
    this.outputGain.gain.value = this.volume;

    this.highpass = ctx.createBiquadFilter();
    this.highpass.type = 'highpass';
    this.highpass.frequency.value = 280;

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 3400;

    this.presence = ctx.createBiquadFilter();
    this.presence.type = 'peaking';
    this.presence.frequency.value = 1650;
    this.presence.Q.value = 1.1;
    this.presence.gain.value = 3.5;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -20;
    this.compressor.ratio.value = 5;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.12;

    this.highpass.connect(this.lowpass);
    this.lowpass.connect(this.presence);
    this.presence.connect(this.compressor);
    this.compressor.connect(this.outputGain);
    this.outputGain.connect(ctx.destination);
  }

  // Synthesized classic F1 Team Radio "chirp" beep
  async playRadioBeep(type = 'start') {
    if (!this.radioFxEnabled) return;
    try {
      await this.ensurePlaybackContext();
      const ctx = this.playbackCtx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      if (type === 'start') {
        osc.frequency.setValueAtTime(1180, now);
        osc.frequency.setValueAtTime(1480, now + 0.045);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.08 * this.volume, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.1);
      } else {
        osc.frequency.setValueAtTime(940, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.055 * this.volume, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.08);
      }
    } catch {
      // Ignore autoplay errors before user gesture
    }
  }

  // ---- ECO MODE: Free Browser SpeechRecognition (0 audio tokens!) + Anti-Echo Guard + Spanish TTS ----
  _normalizeText(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  _isLikelySelfEcho(transcript) {
    if (!this.lastSpokenNorm) return false;
    const norm = this._normalizeText(transcript);
    if (norm.length < 3) return true;
    if (this.lastSpokenNorm.includes(norm) && norm.length >= 6) return true;
    const words = norm.split(' ').filter((w) => w.length >= 4);
    if (words.length >= 2) {
      const hits = words.filter((w) => this.lastSpokenNorm.includes(w)).length;
      if (hits / words.length >= 0.65) return true;
    }
    return false;
  }

  startEcoVoiceRecognition() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      throw new Error('Tu navegador no soporta reconocimiento de voz nativo (usa Chrome o Edge, o cambia a modo Live).');
    }
    this.stopEcoVoiceRecognition();

    const rec = new SpeechRec();
    rec.lang = 'es-ES';
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      if (this.micMuted || this.isSpeakingTts) return;
      if (Date.now() < this.echoGuardUntil) return;
      if (this.pttMode && !this.pttActive) return;

      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          const text = event.results[i][0]?.transcript?.trim();
          if (!text || text.length < 3) continue;
          if (this._isLikelySelfEcho(text)) continue;
          if (this.onEcoTranscript) {
            this.onEcoTranscript(text);
          }
        }
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        this.ecoListening = false;
      }
    };

    rec.onend = () => {
      // Only auto-restart when Eco radio is active AND engineer is NOT speaking
      if (this.ecoListening && !this.isSpeakingTts) {
        const waitMs = Math.max(250, this.echoGuardUntil - Date.now());
        setTimeout(() => {
          if (this.ecoListening && !this.isSpeakingTts && this.recognition) {
            try {
              this.recognition.start();
            } catch {
              // Ignore rapid restart race
            }
          }
        }, waitMs);
      }
    };

    this.recognition = rec;
    this.ecoListening = true;
    try {
      rec.start();
    } catch {
      // Ignore already started
    }
  }

  stopEcoVoiceRecognition() {
    this.ecoListening = false;
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {
        // Ignore
      }
      this.recognition = null;
    }
  }

  speakEcoTts(text) {
    if (!('speechSynthesis' in window) || !text) return;
    try {
      // Pause SpeechRecognition while engineer speaks so the mic NEVER hears its own TTS!
      this.isSpeakingTts = true;
      this.lastSpokenNorm = this._normalizeText(text);
      if (this.recognition) {
        try {
          this.recognition.abort();
        } catch {
          // Ignore
        }
      }

      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'es-ES';
      utter.rate = 1.08;
      utter.pitch = 0.95;
      utter.volume = Math.min(1, this.volume);
      const voice = this.cachedSpanishVoice || this._pickSpanishVoice();
      if (voice) utter.voice = voice;

      const finishTts = (withBeep) => {
        this.isSpeakingTts = false;
        // 1.4s cooldown after TTS ends to ignore any buffered room/headset echo
        this.echoGuardUntil = Date.now() + 1400;
        if (withBeep) this.playRadioBeep('end');
        if (this.onLevel) this.onLevel('engineer', 0);
        if (this.onSpeakingState) this.onSpeakingState('engineer', false, 0);
        if (this.ecoListening && this.recognition) {
          setTimeout(() => {
            if (this.ecoListening && !this.isSpeakingTts && this.recognition) {
              try {
                this.recognition.start();
              } catch {
                // Ignore
              }
            }
          }, 1450);
        }
      };

      utter.onstart = () => {
        this.isSpeakingTts = true;
        this.playRadioBeep('start');
        if (this.onLevel) this.onLevel('engineer', 0.65);
        if (this.onSpeakingState) this.onSpeakingState('engineer', true, 0.85);
      };
      utter.onend = () => finishTts(true);
      utter.onerror = () => finishTts(false);

      window.speechSynthesis.speak(utter);
    } catch {
      this.isSpeakingTts = false;
    }
  }

  // ---- LIVE MODE: 16kHz PCM Mic Capture with Multi-Frame Noise Gate VAD ----
  async startMicrophone() {
    if (this.micReady) return;
    await this.ensurePlaybackContext();

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.captureCtx = new AudioContext();
    await this.captureCtx.audioWorklet.addModule('/pcm-processor.js');

    const source = this.captureCtx.createMediaStreamSource(this.mediaStream);
    this.workletNode = new AudioWorkletNode(this.captureCtx, 'pcm-16k-processor');

    this.workletNode.port.onmessage = (ev) => {
      const { pcm, rms } = ev.data;
      const now = Date.now();
      let transmitting = false;

      if (!this.micMuted) {
        if (this.pttMode) {
          transmitting = this.pttActive;
        } else if (!this.ecoMode) {
          // Multi-frame speech confirmation blocks wheel bumps & brief engine clicks
          if (rms >= this.vadThreshold) {
            this.vadConsecutive += 1;
            if (this.vadConsecutive >= this.vadConfirmFrames) {
              this.vadSpeaking = true;
              this.lastVoiceAt = now;
            }
          } else {
            this.vadConsecutive = 0;
          }

          if (this.vadSpeaking) {
            if (now - this.lastVoiceAt <= this.vadHangoverMs) {
              transmitting = true;
            } else {
              this.vadSpeaking = false;
              if (this.onSpeechEnd) this.onSpeechEnd();
            }
          }
        } else {
          // In Eco mode, just drive waveform meter visually (0 PCM bytes sent!)
          transmitting = rms >= this.vadThreshold;
        }
      }

      const driverActive = transmitting && rms >= this.vadThreshold;
      if (driverActive !== this._lastDriverSpeaking) {
        this._lastDriverSpeaking = driverActive;
        if (this.onSpeakingState) this.onSpeakingState('driver', driverActive, Math.min(1, rms * 5.5));
      }

      if (this.onLevel) {
        this.onLevel('driver', transmitting ? Math.min(1, rms * 5.5) : 0);
      }
      if (!this.ecoMode && transmitting && this.onMicChunk) {
        this.onMicChunk(arrayBufferToBase64(pcm));
      }
    };

    source.connect(this.workletNode);
    this.micReady = true;
  }

  stopMicrophone() {
    this.stopEcoVoiceRecognition();
    if (this.workletNode) {
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.captureCtx) {
      this.captureCtx.close().catch(() => {});
      this.captureCtx = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    this.micReady = false;
    this.vadSpeaking = false;
    this.vadConsecutive = 0;
  }

  async enqueuePcm24k(base64Data) {
    await this.ensurePlaybackContext();
    const ctx = this.playbackCtx;
    const int16 = base64ToInt16Array(base64Data);
    if (int16.length === 0) return;

    if (!this.isPlayingTurn) {
      this.isPlayingTurn = true;
      this.playRadioBeep('start');
      if (this.onSpeakingState) this.onSpeakingState('engineer', true, 0.9);
    }

    const float32 = new Float32Array(int16.length);
    let sumSq = 0;
    for (let i = 0; i < int16.length; i++) {
      const s = int16[i] / 32768;
      float32[i] = s;
      sumSq += s * s;
    }

    if (this.onLevel) {
      const rms = Math.sqrt(sumSq / int16.length);
      this.onLevel('engineer', Math.min(1, rms * 4.2));
    }

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (this.radioFxEnabled) {
      src.connect(this.highpass);
    } else {
      src.connect(this.outputGain);
    }

    const now = ctx.currentTime;
    if (this.nextPlayTime < now + 0.015) {
      this.nextPlayTime = now + 0.02;
    }
    src.start(this.nextPlayTime);
    this.nextPlayTime += buffer.duration;

    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0) {
        if (this.onLevel) this.onLevel('engineer', 0);
        if (this.onSpeakingState) this.onSpeakingState('engineer', false, 0);
      }
    };
  }

  finishTurn() {
    if (this.isPlayingTurn) {
      this.isPlayingTurn = false;
      const delayMs = this.playbackCtx
        ? Math.max(0, (this.nextPlayTime - this.playbackCtx.currentTime) * 1000)
        : 0;
      setTimeout(() => {
        if (!this.isPlayingTurn) {
          this.playRadioBeep('end');
        }
      }, Math.min(delayMs, 2500));
    }
  }

  interruptPlayback() {
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.isSpeakingTts = false;
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
    this.isPlayingTurn = false;
    if (this.onLevel) {
      this.onLevel('engineer', 0);
    }
    if (this.onSpeakingState) {
      this.onSpeakingState('engineer', false, 0);
    }
  }
}
