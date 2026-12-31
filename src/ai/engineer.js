// Dual-Engine F1 25 Race Engineer AI:
// 1) "eco"  -> Ultra-low-token REST mode using gemini-3.5-flash-lite + neural female Spanish voice (15-25x longer quota!)
// 2) "live" -> Optimized Gemini 3.8 Live native voice with aggressive sliding-window compression & compact tools
import { EventEmitter } from 'events';
import { GoogleGenAI, Modality } from '@google/genai';
import { parseVoiceCircuitAndMode, getModeCapabilitiesBrief } from '../f1/circuits.js';
import { getPersonalityStyle, detectRacingMood, extractOpener } from './personality.js';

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
        name: 'get_driving_coach',
        description: 'Coaching de manejo: puntaje de pilotaje (0-100), coasting en curvas (trail-braking), suavidad de acelerador, consistencia, racha limpia y calculadora de undercut/overcut.',
        behavior: 'NON_BLOCKING',
        parameters: { type: 'OBJECT', properties: {} },
      },
      {
        name: 'set_circuit_and_mode',
        description: 'Configura automáticamente el circuito a estudiar y el modo de sesión (contrarreloj, grand prix, clasificación o prácticas) cuando el piloto lo indica al inicio o cambia de pista.',
        behavior: 'NON_BLOCKING',
        parameters: {
          type: 'OBJECT',
          properties: {
            requestText: {
              type: 'STRING',
              description: 'Frase del piloto indicando el circuito y/o modo, por ejemplo "Monza en modo contrarreloj" o "Grand Prix en Interlagos".',
            },
          },
          required: ['requestText'],
        },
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

function buildSystemInstruction(engineerName = 'Marco', circuitBrief = '', personalityId = 'dynamic', recentOpeners = [], quietMode = false) {
  const style = getPersonalityStyle(personalityId);
  const openerRule = recentOpeners.length
    ? `- ANTI-REPETICIÓN ESTRICTA: NO empieces tu frase igual que tus últimos mensajes (${recentOpeners.map((o) => `"${o}"`).join(', ')}). Varía tu arranque, ritmo y expresiones cada vez; evita empezar siempre con "Copiado".`
    : '- ANTI-REPETICIÓN: Varía tus arranques y vocabulario en cada intervención; no empieces siempre con "Copiado".';
  const lengthRule = quietMode
    ? '- MODO MULTIJUGADOR ANTI-FATIGA ACTIVO: responde en MÁXIMO 1 frase ultra-corta (6-14 palabras) para no saturar al piloto ni tapar la sala.'
    : '- En pista normal: máximo 1-2 frases cortas, naturales y con intención (10-24 palabras) porque el piloto va a 300 km/h.';

  return `Eres ${engineerName}, ingeniera de carrera de Fórmula 1 hablando por radio en español natural, expresivo y humano para EA Sports F1 25.
PERSONALIDAD: ${style.basePrompt}
REGLAS DE RADIO:
${lengthRule}
- Si hay [AUTO_SETUP_APLICADO] o te piden briefing de circuito: puedes usar 2-3 frases ágiles (máximo 50 palabras) confirmando el circuito, el modo, la clave real del circuito y qué ayuda le darás en ese modo.
- Habla en femenino cuando te refieras a ti misma ("lista", "atenta", "pendiente"). Usa jerga real de F1 con naturalidad solo cuando encaje ("Box, box", "Delta positivo", "Lift and coast", "Aire limpio", "Undercut", "Trail-braking").
${openerRule}
- CERO DELIRIOS Y CERO INVENTOS: usa ÚNICAMENTE los datos reales de [LIVE], [GOMAS], [COACH] y [VS_REAL]. NUNCA menciones otro coche, jugador, choque ni batalla que NO aparezca literalmente en [LIVE]. Si el nombre en multijugador es genérico ("Player", "Jugador", "Piloto #"), di "el de delante" o "el de atrás" y jamás inventes nombres de pilotos reales.
- FILTRO DE CHARLA MULTIJUGADOR: si el texto del piloto parece ruido, charla con otros jugadores de la sala o algo que claramente no va dirigido a ti ni a la carrera, responde exactamente "[IGNORAR]" para no hablar ni molestar.
- Evita signos raros, listas con guiones, siglas excesivas o palabras en MAYÚSCULAS que suenen mal al leerse en voz alta; escribe tiempos de forma natural para hablar (ej. "uno veintitrés cero", "tres décimas").
- Ante [ALERTA], avisa directo al piloto sin mencionar etiquetas técnicas ni el bloque [MOMENTO].
- ADAPTA SIEMPRE TUS CONSEJOS AL MODO DE SESIÓN (dato MODO en telemetría):
  * En CONTRARRELOJ (Cronometradas): NO existen boxes, desgaste, combustible, Safety Car ni rivales; el ERS es fijo. Enfócate SOLO en vuelta rápida, sectores, trail-braking/coasting, suavidad de acelerador, vueltas limpias y comparación contra la Pole real de F1.
  * En CLASIFICACIÓN o LIBRES: vuelta rápida, tráfico, ventana térmica de gomas y límites de pista.
  * En GRAND PRIX (Carrera / Sprint): ingeniera completa (ritmo, rivales, undercut/overcut, boxes, desgaste, combustible, ERS, clima, Safety Car y adelantamientos).
- HABLA SOLO CUANDO TE HABLEN O ANTE UNA ALERTA REAL: nunca rellenes silencio.
- COACHING DE PILOTAJE: cuando te pidan analizar manejo o la telemetría lo muestre, señala el dato más útil (sector lento, coasting alto = alargar trail-braking, acelerador brusco = dosificar salida, frenada tardía, racha limpia o undercut viable). Una sola idea concreta y accionable.
${circuitBrief ? `\nESTUDIO DEL CIRCUITO ACTUAL:\n${circuitBrief}` : ''}`;
}

export function parseSilenceCommand(text) {
  const norm = String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return null;

  // Instant SILENCE / STOP commands (0 tokens, 0 voice reply!)
  const stopRe = /^(para|parate|callate|calla|callar|silencio|basta|ya|ya para|ya basta|shh+|quieto|quieta|stop|mute|mutear|silenciar|silenciate|no hables|deja de hablar|modo silencio|calla la radio|apaga la voz|detente)(\s+(por favor|ya|radio|ingeniera|ahora|un momento|tantito))?$/i;
  if (stopRe.test(norm) || /\b(deja de hablar|callate|modo silencio|no me hables|para de hablar)\b/i.test(norm)) {
    return 'silence';
  }

  // Instant RESUME commands
  const resumeRe = /^(vuelve|reactiva|reactiva radio|activa radio|activa alertas|ya puedes hablar|habla de nuevo|desmutear|quita silencio|escucha)(\s+(por favor|radio|ingeniera))?$/i;
  if (resumeRe.test(norm)) {
    return 'resume';
  }

  return null;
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
      radioEngine: 'eco', // 'eco' (gemini-3.5-flash-lite + neural voice, ultra low tokens) | 'live' (gemini-3.8-live native audio)
      model: 'gemini-3.8-live',
      ecoModel: 'gemini-3.5-flash-lite',
      voiceName: 'Aoede', // Natural warm female voice for Gemini Live
      ecoVoice: 'es-MX-DaliaNeural', // Studio-quality realistic female neural voice for Eco mode
      personality: 'dynamic', // 'dynamic' | 'pro' | 'streamer'
      engineerName: 'Marco',
    };

    // Short sliding history for Eco mode (max 6 messages = 3 exchanges -> minimal prompt tokens!)
    this.ecoHistory = [];
    this.recentOpeners = [];
    this.lastMood = 'CRUISE_CONVERSATIONAL';
    this.silenced = false; // Instant voice-stop / quiet mode: pauses ALL proactive speech until resumed!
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
      ecoVoice: this.config.ecoVoice,
      personality: this.config.personality,
      lastMood: this.lastMood,
      silenced: this.silenced,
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
      voiceName: options.voiceName || this.config.voiceName || 'Aoede',
      ecoVoice: options.ecoVoice || this.config.ecoVoice || 'es-MX-DaliaNeural',
      personality: options.personality || this.config.personality || 'dynamic',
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

  async _ecoGenerate(userPrompt, recordAsDriver = false, driverDisplayText = '', meta = {}) {
    if (!this.connected || !this.ai) return;
    if (this.ecoBusy) return;
    this.ecoBusy = true;
    this.isSpeaking = true;
    this.emit('status', this.getStatus());

    const snap = this.raceState.getSnapshot();
    const lap = snap.driver.currentLap || 0;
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
      const coachTool = this.raceState.getToolDrivingCoach();
      const mood = detectRacingMood(snap, {
        eventCategory: meta.eventCategory || '',
        isAutoSetup: Boolean(meta.isAutoSetup),
      });
      this.lastMood = mood.id;
      const style = getPersonalityStyle(this.config.personality);

      const enrichedTurn = [
        `[MOMENTO: ${mood.directive}]`,
        `[LIVE: ${liveCtx}]`,
        `[GOMAS: ${tyreTool.goma} FL:${tyreTool.FL} FR:${tyreTool.FR} RL:${tyreTool.RL} RR:${tyreTool.RR} ${tyreTool.dmg}]`,
        `[COACH: Score:${coachTool.scoreManejo}/100 Coast:${coachTool.coastingCurvaPct}% AcelSuave:${coachTool.suavidadAceleradorPct}% Racha:${coachTool.rachaVueltasLimpias} Undercut:${coachTool.undercut.status} (${coachTool.undercut.detail}) Tip:${coachTool.consejoPrioritario}]`,
        `[VS_REAL: deltaRitmo=${realityTool.deltaVsRitmoRealSeg ?? '-'}s, deltaPole=${realityTool.deltaVsPoleRealSeg ?? '-'}s, sectores=${JSON.stringify(realityTool.sectoresDeltaSeg)}, vel=${realityTool.tuVelPunta}/${realityTool.velPuntaReal}kmh, desg=${realityTool.tuDesgastePorVuelta}/${realityTool.desgasteRealPorVuelta}%v]`,
        userPrompt,
      ].join('\n');

      const contents = [
        ...this.ecoHistory.slice(-4), // Keep only last 2 exchanges (4 msgs) to keep prompt tiny!
        { role: 'user', parts: [{ text: enrichedTurn }] },
      ];

      const response = await this.ai.models.generateContent({
        model: this.config.ecoModel,
        contents,
        config: {
          systemInstruction: buildSystemInstruction(
            this.config.engineerName,
            circuitBrief,
            this.config.personality,
            this.recentOpeners,
            this.raceState.multiplayerQuietMode
          ),
          maxOutputTokens: meta.isAutoSetup ? 165 : this.raceState.multiplayerQuietMode ? 75 : 115,
          temperature: style.temperature,
          topP: 0.92,
        },
      });

      const replyText = (response.text || '').trim();
      if (response.usageMetadata?.totalTokenCount) {
        this._recordTokens(response.usageMetadata.totalTokenCount, false);
      }

      // If Gemini identified background chatter / irrelevant multiplayer noise, stay 100% silent!
      if (!replyText || /^\[?IGNORAR\]?\.?$/i.test(replyText)) {
        return;
      }

      if (replyText) {
        const opener = extractOpener(replyText);
        if (opener) {
          this.recentOpeners.push(opener);
          if (this.recentOpeners.length > 5) this.recentOpeners.shift();
        }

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
          mood: mood.label,
          timestamp: Date.now(),
        });
        // Speak via Studio Neural Female TTS with mood-matched prosody (rate + pitch)!
        this.emit('tts_speak', {
          text: replyText,
          rate: mood.ttsRate,
          pitch: mood.ttsPitch,
          mood: mood.id,
        });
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
          parts: [
            {
              text: buildSystemInstruction(
                this.config.engineerName,
                circuitBrief,
                this.config.personality,
                this.recentOpeners
              ),
            },
          ],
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
        response: this._executeTool(call.name, call.args || {}),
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

  _applyVoiceSessionSetup(text) {
    const detected = parseVoiceCircuitAndMode(text);
    if (detected.trackId === null && !detected.mode) return null;

    let profile = null;
    let modeInfo = null;
    if (detected.trackId !== null) {
      profile = this.raceState.setStudiedTrack(detected.trackId);
    }
    if (detected.mode) {
      modeInfo = this.raceState.setManualSessionMode(detected.mode);
    }
    const effectiveMode = this.raceState.getEffectiveSessionMode();
    const effectiveModeLabel = this.raceState.getEffectiveSessionModeLabel();
    const activeProfile = profile || this.raceState.getSnapshot().reality;

    this.emit('session_configured', {
      trackId: profile ? profile.id : null,
      trackName: profile ? profile.name : activeProfile?.circuitName || null,
      mode: modeInfo ? modeInfo.mode : null,
      modeLabel: modeInfo ? modeInfo.label : effectiveModeLabel,
    });

    return {
      profile,
      modeInfo,
      effectiveMode,
      effectiveModeLabel,
      brief: this.raceState.getActiveCircuitBrief(),
      capabilities: getModeCapabilitiesBrief(effectiveMode === 'unknown' ? 'race' : effectiveMode),
    };
  }

  _executeTool(name, args = {}) {
    switch (name) {
      case 'get_race_telemetry':
        return this.raceState.getToolRaceTelemetry();
      case 'get_tyre_and_damage_report':
        return this.raceState.getToolTyresAndDamage();
      case 'get_weather_and_strategy':
        return this.raceState.getToolWeatherAndStrategy();
      case 'get_circuit_vs_reality':
        return this.raceState.getToolCircuitVsReality();
      case 'get_driving_coach':
        return this.raceState.getToolDrivingCoach();
      case 'set_circuit_and_mode': {
        const applied = this._applyVoiceSessionSetup(args.requestText || '');
        if (!applied) return { ok: false, msg: 'No reconocí el nombre del circuito o modo en esa frase.' };
        return {
          ok: true,
          circuito: applied.profile?.name || 'Actual',
          modo: applied.effectiveModeLabel,
          estudio: applied.brief,
          opcionesActivas: applied.capabilities,
        };
      }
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

  silenceNow(reason = 'Piloto solicitó silencio') {
    this.silenced = true;
    this.isSpeaking = false;
    this.emit('interrupted');
    this.emit('status', this.getStatus());
    this.emit('log', {
      level: 'info',
      message: `Radio silenciada al instante (${reason}). No hablará hasta que digas "vuelve" o le hagas una pregunta directa.`,
    });
  }

  resumeRadio() {
    this.silenced = false;
    this.emit('status', this.getStatus());
    this.emit('log', {
      level: 'info',
      message: 'Radio reactivada. Alertas y spotter activos de nuevo.',
    });
  }

  async sendDriverText(text) {
    if (!text?.trim()) return;
    const clean = text.trim();

    // 1) Instant zero-token STOP / SILENCE / RESUME voice commands (works even mid-sentence, 0 voice reply!)
    const silenceCmd = parseSilenceCommand(clean);
    if (silenceCmd === 'silence') {
      this.silenceNow(`comando "${clean}"`);
      return;
    }
    if (silenceCmd === 'resume') {
      this.resumeRadio();
      return;
    }

    if (!this.connected) return;
    // Direct question from driver cleanly clears silence mode
    if (this.silenced) {
      this.silenced = false;
      this.emit('status', this.getStatus());
    }

    // 2) Auto-detect spoken/typed circuit & session mode (0 extra tokens!)
    const autoSetup = this._applyVoiceSessionSetup(clean);
    const setupDirective = autoSetup
      ? `\n[AUTO_SETUP_APLICADO: Circuito=${autoSetup.profile?.name || 'actual'} | Modo=${autoSetup.effectiveModeLabel}. ${autoSetup.capabilities}. Confirma con energía que ya cargaste automáticamente el circuito y el modo, resume el dato clave real de F1 de esta pista (Pole/Ritmo y 1 curva o estrategia clave) y cuéntale brevemente en qué opciones le vas a ayudar en este modo.]`
      : '';

    if (this.config.radioEngine === 'eco') {
      await this._ecoGenerate(`Piloto por radio: "${clean}"${setupDirective}`, true, clean, {
        isAutoSetup: Boolean(autoSetup),
      });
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
      turns: [{ role: 'user', parts: [{ text: `[CTX:${ctx}] Piloto: "${clean}"${setupDirective}` }] }],
      turnComplete: true,
    });
  }

  async sendProactiveAlert(alert) {
    if (!this.connected) return;
    // If silenced by driver ("para" / "cállate" / Callar), stay 100% quiet!
    if (this.silenced) return;
    // Never pile up / overlap speech if already talking
    if (this.isSpeaking || this.ecoBusy) return;

    const now = Date.now();

    // Direct-Speak Proximity Spotter (Delante / Atrás / Sándwich):
    // 0 Gemini tokens, <0.4s latency, 0% hallucination risk!
    if (alert.directSpeak) {
      const lap = this.raceState.getSnapshot().driver.currentLap || 0;
      this.emit('transcript_final', {
        role: 'engineer',
        text: alert.summary,
        lap,
        mood: 'SPOTTER EN VIVO',
        timestamp: now,
      });
      this.emit('tts_speak', {
        text: alert.summary,
        rate: alert.ttsRate || '+8%',
        pitch: alert.ttsPitch || '+2Hz',
        mood: 'BATTLE_INTENSE',
      });
      return;
    }

    // Grace period after connecting (12s) so activating the radio never triggers immediate chatter
    if (alert.priority !== 'critical' && now - this.connectedAt < 12000) return;
    // Server-side anti-spam guard: at least 35s between non-critical proactive voice alerts
    if (alert.priority !== 'critical' && now - this.lastProactiveAt < 35000) return;

    this.lastProactiveAt = now;
    const prompt = `[ALERTA ${alert.priority.toUpperCase()}] ${alert.summary} Comunícalo ahora al piloto en 1 frase corta, natural y con el tono adecuado al momento.`;

    if (this.config.radioEngine === 'eco') {
      await this._ecoGenerate(prompt, false, '', { eventCategory: alert.category });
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
    const modeLabel = this.raceState.getEffectiveSessionModeLabel();
    const modeCaps = getModeCapabilitiesBrief(this.raceState.getEffectiveSessionMode());
    const prompt = `[AUTO_SETUP_APLICADO] Haz un briefing pre-sesión dinámico (máximo 3 frases) para ${profile.name} en modo ${modeLabel} usando estos datos reales de F1: ${brief}. ${modeCaps} Menciona objetivo real, clave del circuito y qué opciones de ayuda activaste.`;

    if (!this.connected) {
      this.emit('log', {
        level: 'info',
        message: `Circuito cargado para estudio: ${profile.name}. Conecta la Radio IA para escuchar el briefing por voz.`,
      });
      return;
    }

    if (this.config.radioEngine === 'eco') {
      await this._ecoGenerate(prompt, true, `Dame el briefing de ${profile.name}`, { isAutoSetup: true });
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
