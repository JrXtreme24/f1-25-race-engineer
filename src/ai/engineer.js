// Dual-Engine F1 25 Race Engineer AI:
// 1) "eco"  -> Ultra-low-token REST mode using gemini-3.5-flash-lite + browser Spanish voice (15-25x longer battery/quota!)
// 2) "live" -> Optimized Gemini 3.8 Live native voice with aggressive sliding-window compression & compact tools
import { EventEmitter } from 'events';
import { GoogleGenAI, Modality } from '@google/genai';

const ENGINEER_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'get_race_telemetry',
        description: 'Telemetría en vivo: posición, vuelta, tiempos, combustible, ERS, Safety Car, penalizaciones y rivales.',
        behavior: 'NON_BLOCKING',
        parameters: { type: 'OBJECT', properties: {} },
      },
      {
        name: 'get_tyre_and_damage_report',
        description: 'Neumáticos (desgaste %, temp interna, frenos, ventana óptima, vueltas restantes) y daños del coche.',
        behavior: 'NON_BLOCKING',
        parameters: { type: 'OBJECT', properties: {} },
      },
      {
        name: 'get_weather_and_strategy',
        description: 'Clima, pronóstico lluvia, ventana de boxes, pérdida real en pit lane y estrategia recomendada.',
        behavior: 'NON_BLOCKING',
        parameters: { type: 'OBJECT', properties: {} },
      },
      {
        name: 'get_circuit_vs_reality',
        description: 'Compara tiempos, sectores, velocidad punta y desgaste del piloto contra la telemetría real de F1 en este circuito.',
        behavior: 'NON_BLOCKING',
        parameters: { type: 'OBJECT', properties: {} },
      },
      {
        name: 'get_leaderboard',
        description: 'Top 8 clasificación actual con diferencias y compuestos.',
        behavior: 'NON_BLOCKING',
        parameters: { type: 'OBJECT', properties: {} },
      },
    ],
  },
];

function buildSystemInstruction(engineerName = 'Marco', circuitBrief = '') {
  return `Eres ${engineerName}, ingeniero de carrera F1 por radio en español (estilo GP/Bono) para EA Sports F1 25.
REGLAS ESTRICTAS:
- Máximo 1-2 frases cortas y directas (10-30 palabras) porque el piloto va a 300 km/h.
- Usa jerga real de radio F1: "Copiado", "Box, box", "Delta positivo", "Lift and coast", "Ventana de undercut", "Aire limpio".
- Usa SIEMPRE los datos reales de telemetría y compáralos con la referencia real de F1 cuando ayude al piloto (ritmo vs F1 real, sectores, temperatura óptima, pérdida en boxes). Nunca inventes cifras.
- Ante [ALERTA], avisa directo al piloto sin mencionar etiquetas técnicas.
- ADAPTA SIEMPRE TUS CONSEJOS AL MODO DE SESIÓN (dato MODO en telemetría):
  * En CONTRARRELOJ (Cronometradas): NO existen paradas en boxes, desgaste, combustible, Safety Car ni rivales; el ERS es fijo. Enfócate SOLO en ritmo de vuelta rápida, sectores, frenadas, trazada y comparación contra la Pole real de F1.
  * En CLASIFICACIÓN o LIBRES: enfócate en vuelta rápida, tráfico, temperatura óptima de gomas y límites de pista (no en estrategia de parada de carrera).
  * En GRAND PRIX (Carrera / Sprint): modo ingeniero completo (ritmo, rivales, estrategia de boxes, desgaste, combustible, ERS, clima y Safety Car).
- HABLA SOLO CUANDO TE HABLEN O ANTE UNA ALERTA REAL: nunca rellenes silencio ni sigas hablando si no te preguntaron.
- COACHING DE PILOTAJE: cuando la telemetría lo muestre, di dónde pierde tiempo (sector contra su mejor vuelta), si trae la batería ERS llena sin usar (solo en Carrera/Grand Prix), si frena tarde en curvas lentas (frenar antes, acelerar temprano) y si encadena vueltas invalidadas o con errores grandes (vueltas limpias seguidas antes de buscar el límite). Una sola idea por mensaje, concreta y accionable.
${circuitBrief ? `\nESTUDIO DEL CIRCUITO ACTUAL:\n${circuitBrief}` : ''}`;
}

export class RaceEngineerAI extends EventEmitter {
  constructor(raceState) {
    super();
    this.raceState = raceState;
    this.session = null;
    this.ai = null;
    this.connected = false;
    this.connecting = false;
    this.isSpeaking = false;
    this.resumptionHandle = null;

    this.config = {
      apiKey: '',
      radioEngine: 'eco', // 'eco' (gemini-3.5-flash-lite, ultra low tokens) | 'live' (gemini-3.8-live native audio)
      model: 'gemini-3.8-live',
      ecoModel: 'gemini-3.5-flash-lite',
      voiceName: 'Charon',
      engineerName: 'Marco',
    };

    // Short sliding history for Eco mode (max 6 messages = 3 exchanges -> minimal prompt tokens!)
    this.ecoHistory = [];
    this.ecoBusy = false;
    this.connectedAt = 0;
    this.lastProactiveAt = 0;
    this.lastSpokenAt = 0;

    // Real-time token usage tracking
    this.tokenStats = {
      sessionTotalTokens: 0,
      lastTurnTokens: 0,
      turnsCount: 0,
    };

    this._inputTranscriptBuf = '';
    this._outputTranscriptBuf = '';
  }

  getStatus() {
    return {
      connected: this.connected,
      connecting: this.connecting,
      isSpeaking: this.isSpeaking,
      radioEngine: this.config.radioEngine,
      model: this.config.radioEngine === 'eco' ? this.config.ecoModel : this.config.model,
      liveModel: this.config.model,
      ecoModel: this.config.ecoModel,
      voiceName: this.config.voiceName,
      engineerName: this.config.engineerName,
      hasApiKey: Boolean(this.config.apiKey),
      tokenStats: { ...this.tokenStats },
    };
  }

  _recordTokens(totalTokens, isCumulative = false) {
    if (!totalTokens || !Number.isFinite(totalTokens)) return;
    if (isCumulative) {
      const delta = Math.max(0, totalTokens - this.tokenStats.sessionTotalTokens);
      this.tokenStats.lastTurnTokens = delta || totalTokens;
      this.tokenStats.sessionTotalTokens = Math.max(this.tokenStats.sessionTotalTokens, totalTokens);
    } else {
      this.tokenStats.lastTurnTokens = totalTokens;
      this.tokenStats.sessionTotalTokens += totalTokens;
    }
    this.tokenStats.turnsCount += 1;
    this.emit('status', this.getStatus());
  }

  async connect(options = {}) {
    if (this.connecting) return;

    this.config = {
      apiKey: options.apiKey ?? this.config.apiKey,
      radioEngine: options.radioEngine || this.config.radioEngine || 'eco',
      model: options.model || this.config.model || 'gemini-3.8-live',
      ecoModel: options.ecoModel || this.config.ecoModel || 'gemini-3.5-flash-lite',
      voiceName: options.voiceName || this.config.voiceName || 'Charon',
      engineerName: options.engineerName || this.config.engineerName || 'Marco',
    };

    if (!this.config.apiKey) {
      throw new Error('Falta GEMINI_API_KEY. Configúrala en Ajustes o en el archivo .env.');
    }

    if (this.session || this.connected) {
      await this.disconnect(false);
    }

    this.connecting = true;
    this.emit('status', this.getStatus());

    if (this.config.radioEngine === 'eco') {
      await this._connectEco();
    } else {
      await this._connectLive();
    }
  }

  // ---- MODE 1: ECO RADIO (gemini-3.5-flash-lite REST + Browser Spanish Voice = 15-25x less tokens!) ----
  async _connectEco() {
    try {
      this.ai = new GoogleGenAI({ apiKey: this.config.apiKey });
      this.ecoHistory = [];
      this.connected = true;
      this.connecting = false;
      this.connectedAt = Date.now();
      this.emit('status', this.getStatus());
      this.emit('log', {
        level: 'info',
        message: `Radio ECO conectada en silencio (${this.config.ecoModel}). Habla cuando necesites a ${this.config.engineerName} (0 tokens hasta que hables).`,
      });
    } catch (err) {
      this.connected = false;
      this.connecting = false;
      this.emit('status', this.getStatus());
      throw err;
    }
  }

  async _ecoGenerate(userPrompt, recordAsDriver = false, driverDisplayText = '') {
    if (!this.connected || !this.ai) return;
    if (this.ecoBusy) return;
    this.ecoBusy = true;
    this.isSpeaking = true;
    this.emit('status', this.getStatus());

    const lap = this.raceState.getSnapshot().driver.currentLap || 0;
    if (recordAsDriver && driverDisplayText) {
      this.emit('transcript_final', {
        role: 'driver',
        text: driverDisplayText,
        lap,
        timestamp: Date.now(),
      });
    }

    try {
      const circuitBrief = this.raceState.getActiveCircuitBrief();
      const liveCtx = this.raceState.getCompactContextSummary();
      const realityTool = this.raceState.getToolCircuitVsReality();
      const tyreTool = this.raceState.getToolTyresAndDamage();

      const enrichedTurn = `[LIVE: ${liveCtx}]\n[GOMAS: ${tyreTool.goma} FL:${tyreTool.FL} FR:${tyreTool.FR} RL:${tyreTool.RL} RR:${tyreTool.RR} ${tyreTool.dmg}]\n[VS_REAL: deltaRitmo=${realityTool.deltaVsRitmoRealSeg ?? '-'}s, sectores=${JSON.stringify(realityTool.sectoresDeltaSeg)}, vel=${realityTool.tuVelPunta}/${realityTool.velPuntaReal}kmh, desg=${realityTool.tuDesgastePorVuelta}/${realityTool.desgasteRealPorVuelta}%v]\n${userPrompt}`;

      const contents = [
        ...this.ecoHistory.slice(-4), // Keep only last 2 exchanges (4 msgs) to keep prompt tiny!
        { role: 'user', parts: [{ text: enrichedTurn }] },
      ];

      const response = await this.ai.models.generateContent({
        model: this.config.ecoModel,
        contents,
        config: {
          systemInstruction: buildSystemInstruction(this.config.engineerName, circuitBrief),
          maxOutputTokens: 110,
          temperature: 0.45,
        },
      });

      const replyText = (response.text || '').trim();
      if (response.usageMetadata?.totalTokenCount) {
        this._recordTokens(response.usageMetadata.totalTokenCount, false);
      }

      if (replyText) {
        // Store compact versions in sliding history (without full telemetry dump)
        this.ecoHistory.push(
          { role: 'user', parts: [{ text: driverDisplayText || userPrompt.slice(0, 120) }] },
          { role: 'model', parts: [{ text: replyText }] }
        );
        if (this.ecoHistory.length > 6) {
          this.ecoHistory = this.ecoHistory.slice(-6);
        }

        this.emit('transcript_final', {
          role: 'engineer',
          text: replyText,
          lap,
          timestamp: Date.now(),
        });
        // Tell browser to speak via low-latency Spanish TTS + F1 radio beep!
        this.emit('tts_speak', { text: replyText });
      }
    } catch (err) {
      const msg = err?.message || String(err);
      console.error('[Eco Engineer] Error:', msg);
      const isQuota = msg.includes('429') || msg.toLowerCase().includes('quota');
      this.emit(
        'error_event',
        isQuota
          ? 'Cuota temporal de Gemini alcanzada. Espera unos segundos antes de preguntar de nuevo.'
          : `Error en Radio ECO: ${msg.slice(0, 180)}`
      );
    } finally {
      this.ecoBusy = false;
      this.isSpeaking = false;
      this.emit('turn_complete');
      this.emit('status', this.getStatus());
    }
  }

  // ---- MODE 2: GEMINI 3.8 LIVE NATIVE VOICE (Optimized with aggressive context compression) ----
  async _connectLive() {
    try {
      this.ai = new GoogleGenAI({
        apiKey: this.config.apiKey,
        httpOptions: { apiVersion: 'v1beta' },
      });

      const circuitBrief = this.raceState.getActiveCircuitBrief();

      const liveConfig = {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: this.config.voiceName,
            },
          },
        },
        systemInstruction: {
          parts: [{ text: buildSystemInstruction(this.config.engineerName, circuitBrief) }],
        },
        tools: ENGINEER_TOOLS,
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        // Aggressive compression keeps context tiny across long races!
        contextWindowCompression: {
          triggerTokens: '4500',
          slidingWindow: {
            targetTokens: '2200',
          },
        },
        sessionResumption: this.resumptionHandle ? { handle: this.resumptionHandle } : {},
      };

      if (this.config.model.includes('extended-thinking')) {
        liveConfig.thinkingConfig = { thinkingLevel: 'low' };
      }

      this.session = await this.ai.live.connect({
        model: this.config.model,
        config: liveConfig,
        callbacks: {
          onopen: () => {
            this.connected = true;
            this.connecting = false;
            this.connectedAt = Date.now();
            this.emit('status', this.getStatus());
            this.emit('log', {
              level: 'info',
              message: `Radio LIVE conectada en silencio con ${this.config.engineerName} (${this.config.model}). Habla cuando lo necesites.`,
            });
          },
          onmessage: (message) => {
            this._handleLiveServerMessage(message);
          },
          onerror: (err) => {
            const msg = err?.message || String(err);
            console.error('[Gemini Live] Error:', msg);
            this.emit('log', { level: 'error', message: `Error en Gemini Live: ${msg}` });
            this.emit('error_event', msg);
          },
          onclose: (event) => {
            const wasConnected = this.connected;
            this.connected = false;
            this.connecting = false;
            this.isSpeaking = false;
            this.session = null;
            this.emit('status', this.getStatus());
            const reason = event?.reason || '';
            console.log(`[Gemini Live] Closed (${event?.code || ''} ${reason})`);
            if (wasConnected) {
              const isQuota = String(event?.code) === '1011' || reason.toLowerCase().includes('quota');
              const friendly = isQuota
                ? 'Cuota de Gemini Live agotada (1011). Cambia al modo "Eco (Ahorro Extremo)" en el panel para carreras 15x más largas con tu misma API key.'
                : `Sesión de radio cerrada (${reason || event?.code || 'desconexión'}).`;
              this.emit('log', { level: isQuota ? 'error' : 'warn', message: friendly });
              if (isQuota) {
                this.emit('error_event', friendly);
              }
            }
          },
        },
      });

      // Connect silently — do NOT trigger an unsolicited greeting on startup!
    } catch (err) {
      this.connected = false;
      this.connecting = false;
      this.session = null;
      this.emit('status', this.getStatus());
      throw err;
    }
  }

  async disconnect(clearHandle = true) {
    if (clearHandle) {
      this.resumptionHandle = null;
    }
    const active = this.session;
    this.session = null;
    this.connected = false;
    this.connecting = false;
    this.isSpeaking = false;
    this.ecoBusy = false;
    if (active) {
      try {
        active.close();
      } catch {
        // Ignore close errors
      }
    }
    this.emit('status', this.getStatus());
  }

  _handleLiveServerMessage(message) {
    if (message.usageMetadata?.totalTokenCount) {
      this._recordTokens(message.usageMetadata.totalTokenCount, true);
    }

    if (message.sessionResumptionUpdate?.resumable && message.sessionResumptionUpdate?.newHandle) {
      this.resumptionHandle = message.sessionResumptionUpdate.newHandle;
    }

    if (message.goAway) {
      this.emit('log', { level: 'info', message: 'Renovando conexión de radio sin perder contexto...' });
      if (this.resumptionHandle) {
        this.connect().catch((err) => {
          this.emit('log', { level: 'error', message: `Error al reconectar radio: ${err.message}` });
        });
      }
    }

    if (message.toolCall?.functionCalls?.length) {
      const responses = message.toolCall.functionCalls.map((call) => ({
        id: call.id,
        name: call.name,
        response: this._executeTool(call.name),
      }));
      try {
        this.session?.sendToolResponse({ functionResponses: responses });
      } catch (err) {
        this.emit('log', { level: 'error', message: `Error herramienta: ${err.message}` });
      }
    }

    const content = message.serverContent;
    if (!content) return;

    if (content.interrupted) {
      this.isSpeaking = false;
      this._flushTranscripts();
      this.emit('interrupted');
      this.emit('status', this.getStatus());
    }

    if (content.modelTurn?.parts?.length) {
      for (const part of content.modelTurn.parts) {
        if (part.inlineData?.data) {
          if (!this.isSpeaking) {
            this.isSpeaking = true;
            this.emit('status', this.getStatus());
          }
          this.emit('audio_out', {
            data: part.inlineData.data,
            mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
          });
        }
      }
    }

    if (content.inputTranscription?.text) {
      this._inputTranscriptBuf += content.inputTranscription.text;
      this.emit('transcript_delta', { role: 'driver', text: this._inputTranscriptBuf });
    }

    if (content.outputTranscription?.text) {
      this._outputTranscriptBuf += content.outputTranscription.text;
      this.emit('transcript_delta', { role: 'engineer', text: this._outputTranscriptBuf });
    }

    if (content.turnComplete || message.interactionStatus === 'IDLE') {
      this.isSpeaking = false;
      this._flushTranscripts();
      this.emit('turn_complete');
      this.emit('status', this.getStatus());
    }
  }

  _flushTranscripts() {
    const lap = this.raceState.getSnapshot().driver.currentLap || 0;
    if (this._inputTranscriptBuf.trim()) {
      this.emit('transcript_final', {
        role: 'driver',
        text: this._inputTranscriptBuf.trim(),
        lap,
        timestamp: Date.now(),
      });
      this._inputTranscriptBuf = '';
    }
    if (this._outputTranscriptBuf.trim()) {
      this.emit('transcript_final', {
        role: 'engineer',
        text: this._outputTranscriptBuf.trim(),
        lap,
        timestamp: Date.now(),
      });
      this._outputTranscriptBuf = '';
    }
  }

  _executeTool(name) {
    switch (name) {
      case 'get_race_telemetry':
        return this.raceState.getToolRaceTelemetry();
      case 'get_tyre_and_damage_report':
        return this.raceState.getToolTyresAndDamage();
      case 'get_weather_and_strategy':
        return this.raceState.getToolWeatherAndStrategy();
      case 'get_circuit_vs_reality':
        return this.raceState.getToolCircuitVsReality();
      case 'get_leaderboard':
        return this.raceState.getToolLeaderboard();
      default:
        return { error: `Herramienta desconocida: ${name}` };
    }
  }

  // ---- Unified Public Interface (works in BOTH Eco and Live modes!) ----

  sendAudioChunk(base64Pcm16k) {
    if (this.config.radioEngine !== 'live' || !this.connected || !this.session) return;
    try {
      this.session.sendRealtimeInput({
        audio: {
          data: base64Pcm16k,
          mimeType: 'audio/pcm;rate=16000',
        },
      });
    } catch {
      // Ignore send errors on closing socket
    }
  }

  sendAudioStreamEnd() {
    if (this.config.radioEngine !== 'live' || !this.connected || !this.session) return;
    try {
      this.session.sendRealtimeInput({ audioStreamEnd: true });
    } catch {
      // Ignore
    }
  }

  async sendDriverText(text) {
    if (!this.connected || !text?.trim()) return;
    const clean = text.trim();

    if (this.config.radioEngine === 'eco') {
      await this._ecoGenerate(`Piloto por radio: "${clean}"`, true, clean);
      return;
    }

    if (!this.session) return;
    const lap = this.raceState.getSnapshot().driver.currentLap || 0;
    this.emit('transcript_final', {
      role: 'driver',
      text: clean,
      lap,
      timestamp: Date.now(),
    });
    const ctx = this.raceState.getCompactContextSummary();
    this.session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text: `[CTX:${ctx}] Piloto: "${clean}"` }] }],
      turnComplete: true,
    });
  }

  async sendProactiveAlert(alert) {
    if (!this.connected) return;
    const now = Date.now();
    // Grace period after connecting (12s) so activating the radio never triggers immediate chatter
    if (alert.priority !== 'critical' && now - this.connectedAt < 12000) return;
    // Server-side anti-spam guard: at least 35s between non-critical proactive voice alerts
    if (alert.priority !== 'critical' && now - this.lastProactiveAt < 35000) return;
    if (this.isSpeaking && alert.priority !== 'critical') return;

    this.lastProactiveAt = now;
    const prompt = `[ALERTA ${alert.priority.toUpperCase()}] ${alert.summary} Comunícalo ahora al piloto en 1 frase corta.`;

    if (this.config.radioEngine === 'eco') {
      await this._ecoGenerate(prompt, false);
      return;
    }

    if (!this.session) return;
    this.session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text: prompt }] }],
      turnComplete: true,
    });
  }

  async requestCircuitBriefing(trackId) {
    const profile = this.raceState.setStudiedTrack(trackId);
    if (!profile) return;
    const brief = this.raceState.getActiveCircuitBrief();
    const prompt = `Haz un briefing pre-carrera conciso (máximo 3 frases) para ${profile.name} usando estos datos reales de F1: ${brief}. Menciona ritmo objetivo real, pérdida en boxes, desgaste/eje límite y 1 curva clave.`;

    if (!this.connected) {
      this.emit('log', {
        level: 'info',
        message: `Circuito cargado para estudio: ${profile.name}. Conecta la Radio IA para escuchar el briefing por voz.`,
      });
      return;
    }

    if (this.config.radioEngine === 'eco') {
      await this._ecoGenerate(prompt, true, `Dame el briefing pre-carrera de ${profile.name}`);
      return;
    }

    if (this.session) {
      this.emit('transcript_final', {
        role: 'driver',
        text: `Dame el briefing pre-carrera de ${profile.name}`,
        lap: this.raceState.getSnapshot().driver.currentLap || 0,
        timestamp: Date.now(),
      });
      this.session.sendClientContent({
        turns: [{ role: 'user', parts: [{ text: prompt }] }],
        turnComplete: true,
      });
    }
  }
}
