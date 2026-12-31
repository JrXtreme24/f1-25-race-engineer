// Consolidated F1 25 Race State Manager, Live vs Real-F1 Comparator & Proactive Alert Engine
import { EventEmitter } from 'events';
import {
  WEATHER_LABELS,
  SESSION_TYPES,
  SAFETY_CAR_STATUS,
  FIA_FLAGS,
  ERS_DEPLOY_MODES,
  FUEL_MIXES,
  VISUAL_TYRE_COMPOUNDS,
  ACTUAL_TYRE_COMPOUNDS,
  TRACK_NAMES,
  TEAM_INFO,
  WHEEL_INDEX,
  MAX_ERS_JOULES,
  formatLapTime,
} from './constants.js';
import {
  getCircuitProfile,
  TYRE_TEMP_WINDOWS,
  buildCompactCircuitBrief,
} from './circuits.js';

export class RaceStateManager extends EventEmitter {
  constructor() {
    super();
    this.studiedTrackId = 16; // Default pre-selected circuit (Interlagos) until user or F1 25 selects one
    this.manualSessionMode = null; // Pre-configured via voice/UI ('time_trial' | 'race' | 'qualifying' | 'practice'), overridden automatically by live UDP
    this.reset();
  }

  setStudiedTrack(trackId) {
    const id = Number(trackId);
    if (getCircuitProfile(id)) {
      this.studiedTrackId = id;
      return getCircuitProfile(id);
    }
    return null;
  }

  setManualSessionMode(mode) {
    const labels = {
      time_trial: 'Contrarreloj (Cronometradas)',
      race: 'Grand Prix (Carrera)',
      qualifying: 'Clasificación',
      practice: 'Prácticas Libres',
    };
    if (!labels[mode]) return null;
    this.manualSessionMode = mode;
    // If live telemetry hasn't set a session yet, reflect it immediately in session metadata
    if (!this.lastPacketAt || this.session.sessionMode === 'unknown') {
      this.session.sessionMode = mode;
      this.session.sessionModeLabel = labels[mode];
      this.session.sessionTypeName = labels[mode];
    }
    return { mode, label: labels[mode] };
  }

  getEffectiveSessionMode() {
    if (this.session.sessionMode && this.session.sessionMode !== 'unknown') {
      return this.session.sessionMode;
    }
    return this.manualSessionMode || 'unknown';
  }

  getEffectiveSessionModeLabel() {
    const labels = {
      time_trial: 'Contrarreloj (Cronometradas)',
      race: 'Grand Prix (Carrera)',
      qualifying: 'Clasificación',
      practice: 'Prácticas Libres',
      unknown: 'Sin sesión',
    };
    if (this.session.sessionMode && this.session.sessionMode !== 'unknown') {
      return this.session.sessionModeLabel || labels[this.session.sessionMode] || 'Sin sesión';
    }
    return labels[this.manualSessionMode || 'unknown'];
  }

  getActiveTrackId() {
    if (this.session.trackId >= 0 && getCircuitProfile(this.session.trackId)) {
      return this.session.trackId;
    }
    return this.studiedTrackId;
  }

  getActiveCircuitBrief() {
    return buildCompactCircuitBrief(this.getActiveTrackId());
  }

  reset() {
    this.source = 'waiting'; // 'waiting' | 'udp' | 'simulator'
    this.lastPacketAt = 0;
    this.packetCount = 0;
    this.packetFormat = 2025;
    this.sessionUID = null;
    this.playerCarIndex = 0;

    this.session = {
      trackId: -1,
      trackName: 'Esperando telemetría de F1 25...',
      sessionType: 0,
      sessionTypeName: 'Sin sesión',
      sessionMode: 'unknown', // 'time_trial' | 'practice' | 'qualifying' | 'race' | 'unknown'
      sessionModeLabel: 'Sin sesión',
      networkGame: false,
      isSpectating: false,
      weather: 0,
      weatherName: 'Despejado',
      trackTemp: 0,
      airTemp: 0,
      totalLaps: 0,
      trackLength: 0,
      sessionTimeLeft: 0,
      pitSpeedLimit: 80,
      safetyCarStatus: 0,
      safetyCarName: 'Sin Safety Car',
      gamePaused: false,
      pitStopWindowIdealLap: 0,
      pitStopWindowLatestLap: 0,
      pitStopRejoinPosition: 0,
      weatherForecast: [],
    };

    this.participants = new Map();
    this.lapData = new Map();
    this.carTelemetry = new Map();
    this.carStatus = new Map();
    this.carDamage = new Map();

    // Derived history & live-vs-reality tracking
    this.lapHistory = [];
    this.bestLapMs = null;
    this.lastRecordedLap = 0;
    this.maxSpeedKmh = 0;
    this.lastSector1Ms = 0;
    this.lastSector2Ms = 0;
    this.lastSector3Ms = 0;
    // Driver coaching: personal-best sectors, lap quality, ERS usage, slow corners, trail-braking/coasting & throttle smoothness
    this.bestSectorMs = [0, 0, 0];
    this.currentLapWasInvalid = false;
    this.invalidLapCount = 0;
    this.bigErrorLapCount = 0;
    this.cleanLapStreak = 0;
    this.ersFullSinceLap = null;
    this.brakeEvent = null;
    this.slowCornerCountThisLap = 0;
    this.prevLapMaxWear = null;
    this.measuredWearPerLap = null;

    // Advanced driving telemetry coaching metrics (Trophi.ai / Track Titan style, 100% local math)
    this.cornerSamples = 0;
    this.coastingSamples = 0;
    this.throttleApplySamples = 0;
    this.throttleStabSamples = 0;
    this.prevThrottle = 0;
    this.prevPosition = 0;
    this.cleanLapTimesMs = [];

    this.prevState = {
      safetyCarStatus: 0,
      pitWindowNotified: false,
      finalLapNotified: false,
      weatherAlertRainPct: 0,
      frontLeftWing: 0,
      frontRightWing: 0,
      rearWing: 0,
      floor: 0,
      penalties: 0,
      warnings: 0,
      tyreWearLevel: 0,
    };
    this.alertCooldowns = new Map();
    this.lastGlobalAlertAt = 0;
    this.globalAlertCooldownMs = 45000; // minimum 45s between non-critical proactive radio alerts
    this.proactiveEnabled = true;
    this.spotterEnabled = true;
    this.multiplayerQuietMode = false; // When true: only Spotter + critical emergencies (no chatty coaching)
    this.alertMinPriority = 'high'; // 'medium' | 'high' | 'critical' (default 'high' saves tokens!)

    // Hysteresis state for Front / Rear / Sandwich Proximity Spotter (zero hallucinations, zero spam)
    this.spotterState = {
      aheadActive: false,
      behindActive: false,
      bothActive: false,
      lastAheadAt: 0,
      lastBehindAt: 0,
      lastAnyAt: 0,
      phraseIdx: 0,
    };
  }

  setSource(source) {
    if (this.source !== source) {
      this.source = source;
    }
  }

  ingestPacket(parsed, source = 'udp') {
    if (!parsed || !parsed.data) return;

    this.source = source;
    this.lastPacketAt = Date.now();
    this.packetCount += 1;

    const header = parsed.data.header;
    if (header) {
      this.packetFormat = header.packetFormat;
      if (header.playerCarIndex < 24) {
        this.playerCarIndex = header.playerCarIndex;
      }
      if (this.sessionUID && header.sessionUID !== this.sessionUID) {
        const prevSource = this.source;
        const prevPriority = this.alertMinPriority;
        const prevProactive = this.proactiveEnabled;
        const prevSpotter = this.spotterEnabled;
        const prevMpQuiet = this.multiplayerQuietMode;
        this.reset();
        this.source = prevSource;
        this.alertMinPriority = prevPriority;
        this.proactiveEnabled = prevProactive;
        this.spotterEnabled = prevSpotter;
        this.multiplayerQuietMode = prevMpQuiet;
        this.lastPacketAt = Date.now();
      }
      this.sessionUID = header.sessionUID;
    }

    switch (parsed.type) {
      case 'session':
        this._handleSession(parsed.data);
        break;
      case 'lapData':
        this._handleLapData(parsed.data);
        break;
      case 'participants':
        this._handleParticipants(parsed.data);
        break;
      case 'carTelemetry':
        this._handleCarTelemetry(parsed.data);
        break;
      case 'carStatus':
        this._handleCarStatus(parsed.data);
        break;
      case 'carDamage':
        this._handleCarDamage(parsed.data);
        break;
      case 'event':
        this._handleEvent(parsed.data);
        break;
      default:
        break;
    }
  }

  _passesPriority(priority) {
    const rank = { medium: 1, high: 2, critical: 3 };
    return (rank[priority] || 1) >= (rank[this.alertMinPriority] || 2);
  }

  _canAlert(key, cooldownMs = 60000, priority = 'high') {
    if (!this.proactiveEnabled) return false;
    if (this.session.gamePaused || this.session.isSpectating) return false;
    if (this.multiplayerQuietMode && priority !== 'critical') return false;
    const now = Date.now();
    // Global anti-spam cooldown (only critical emergencies like SC/damage/red flag can bypass)
    if (priority !== 'critical' && this.lastGlobalAlertAt > 0 && now - this.lastGlobalAlertAt < this.globalAlertCooldownMs) {
      return false;
    }
    const last = this.alertCooldowns.get(key) || 0;
    if (now - last < cooldownMs) return false;
    this.alertCooldowns.set(key, now);
    this.lastGlobalAlertAt = now;
    return true;
  }

  _classifySessionMode(sessionType, totalLaps, sessionTimeLeft) {
    // EA Sports F1 25 / 2026: 18 = Time Trial, 15-17 = Race/Sprint, 5-14 = Quali/Shootout, 1-4 = Practice
    // Legacy/alternate builds may also report 13 for Time Trial with totalLaps=0 and sessionTimeLeft=0
    if (
      sessionType === 18 ||
      (sessionType === 13 && totalLaps === 0 && sessionTimeLeft === 0) ||
      (sessionType > 0 && sessionType < 15 && totalLaps === 0 && sessionTimeLeft === 0 && this.participants.size <= 2)
    ) {
      return { mode: 'time_trial', label: 'Contrarreloj (Cronometradas)' };
    }
    if (sessionType >= 15 && sessionType <= 17) {
      return { mode: 'race', label: sessionType === 16 ? 'Carrera Sprint' : 'Grand Prix (Carrera)' };
    }
    if (sessionType >= 5 && sessionType <= 14) {
      return { mode: 'qualifying', label: 'Clasificación' };
    }
    if (sessionType >= 1 && sessionType <= 4) {
      return { mode: 'practice', label: 'Prácticas Libres' };
    }
    if (totalLaps > 1) {
      return { mode: 'race', label: 'Grand Prix (Carrera)' };
    }
    return { mode: 'unknown', label: 'Sin sesión' };
  }

  isTimeTrial() {
    return this.getEffectiveSessionMode() === 'time_trial';
  }

  isRaceMode() {
    return this.getEffectiveSessionMode() === 'race';
  }

  _emitProactive(priority, category, summary, data = {}) {
    if (!this._passesPriority(priority)) return;
    this.emit('proactive_alert', {
      priority, // 'critical' | 'high' | 'medium'
      category,
      summary,
      data,
      timestamp: Date.now(),
    });
  }

  _handleSession(d) {
    const prevSC = this.session.safetyCarStatus;
    const prevTrackId = this.session.trackId;

    if (d.trackId >= 0 && getCircuitProfile(d.trackId)) {
      this.studiedTrackId = d.trackId;
    }

    const classified = this._classifySessionMode(d.sessionType, d.totalLaps, d.sessionTimeLeft);
    const resolvedTypeName =
      classified.mode === 'time_trial'
        ? 'Contrarreloj (Cronometradas)'
        : SESSION_TYPES[d.sessionType] || classified.label;

    this.session = {
      trackId: d.trackId,
      trackName: TRACK_NAMES[d.trackId] || `Circuito #${d.trackId}`,
      sessionType: d.sessionType,
      sessionTypeName: resolvedTypeName,
      sessionMode: classified.mode,
      sessionModeLabel: classified.label,
      networkGame: Boolean(d.networkGame),
      isSpectating: Boolean(d.isSpectating),
      weather: d.weather,
      weatherName: WEATHER_LABELS[d.weather] || 'Desconocido',
      trackTemp: d.trackTemperature,
      airTemp: d.airTemperature,
      totalLaps: d.totalLaps,
      trackLength: d.trackLength,
      sessionTimeLeft: d.sessionTimeLeft,
      pitSpeedLimit: d.pitSpeedLimit,
      safetyCarStatus: d.safetyCarStatus,
      safetyCarName: SAFETY_CAR_STATUS[d.safetyCarStatus] || 'Normal',
      gamePaused: d.gamePaused,
      pitStopWindowIdealLap: d.pitStopWindowIdealLap,
      pitStopWindowLatestLap: d.pitStopWindowLatestLap,
      pitStopRejoinPosition: d.pitStopRejoinPosition,
      weatherForecast: (d.weatherForecastSamples || [])
        .filter((s) => s.sessionType === d.sessionType || d.sessionType === 0)
        .slice(0, 6)
        .map((s) => ({
          timeOffsetMin: s.timeOffset,
          weather: s.weather,
          weatherName: WEATHER_LABELS[s.weather] || 'Desconocido',
          trackTemp: s.trackTemperature,
          airTemp: s.airTemperature,
          rainPercentage: s.rainPercentage,
        })),
    };

    if (d.trackId >= 0 && prevTrackId !== d.trackId) {
      this.emit('circuit_changed', {
        trackId: d.trackId,
        profile: getCircuitProfile(d.trackId),
      });
    }

    const circuit = getCircuitProfile(d.trackId);
    const scPitHint = circuit ? ` Pérdida en boxes bajo SC ~${circuit.pitLossScSec}s (vs ${circuit.pitLossGreenSec}s en verde).` : '';

    // Safety Car transition alerts (Race / Grand Prix only)
    if (this.isRaceMode() && prevSC !== d.safetyCarStatus) {
      if (d.safetyCarStatus === 1 && this._canAlert('sc_full', 15000, 'critical')) {
        this._emitProactive(
          'critical',
          'safety_car',
          `¡SAFETY CAR EN PISTA! Mantén delta positivo.${scPitHint} Evalúa entrar a boxes.`
        );
      } else if (d.safetyCarStatus === 2 && this._canAlert('sc_vsc', 15000, 'critical')) {
        this._emitProactive(
          'critical',
          'vsc',
          `¡VIRTUAL SAFETY CAR! Respeta delta positivo.${scPitHint}`
        );
      } else if ((prevSC === 1 || prevSC === 2) && d.safetyCarStatus === 0 && this._canAlert('sc_end', 15000, 'high')) {
        this._emitProactive('high', 'green_flag', 'Bandera verde, Safety Car fuera. ¡Ritmo de carrera!');
      }
    }

    // Upcoming rain alert (not in Time Trial)
    const nearRain = this.session.weatherForecast.find(
      (f) => f.timeOffsetMin > 0 && f.timeOffsetMin <= 15 && f.rainPercentage >= 45
    );
    if (!this.isTimeTrial() && nearRain && d.weather < 3 && Math.abs(nearRain.rainPercentage - this.prevState.weatherAlertRainPct) >= 20) {
      if (this._canAlert('weather_rain', 90000, 'high')) {
        this.prevState.weatherAlertRainPct = nearRain.rainPercentage;
        this._emitProactive(
          'high',
          'weather',
          `Clima: ${nearRain.weatherName} prevista en ~${nearRain.timeOffsetMin} min (${nearRain.rainPercentage}%).`
        );
      }
    }
  }

  _handleParticipants(d) {
    for (const p of d.participants) {
      const team = TEAM_INFO[p.teamId] || { name: `Equipo #${p.teamId}`, color: '#94a3b8' };
      this.participants.set(p.carIndex, {
        ...p,
        teamName: team.name,
        teamColor: team.color,
      });
    }
  }

  _handleLapData(d) {
    for (const lap of d.lapData) {
      this.lapData.set(lap.carIndex, lap);
    }

    const player = this.lapData.get(this.playerCarIndex);
    if (!player) return;

    if (player.sector1TimeMS > 0) this.lastSector1Ms = player.sector1TimeMS;
    if (player.sector2TimeMS > 0) this.lastSector2Ms = player.sector2TimeMS;
    if (player.currentLapInvalid) this.currentLapWasInvalid = true;

    // Record completed lap
    if (player.currentLapNum > this.lastRecordedLap && this.lastRecordedLap > 0 && player.lastLapTimeInMS > 0) {
      if (this.lastSector1Ms > 0 && this.lastSector2Ms > 0 && player.lastLapTimeInMS > this.lastSector1Ms + this.lastSector2Ms) {
        this.lastSector3Ms = player.lastLapTimeInMS - this.lastSector1Ms - this.lastSector2Ms;
      }

      const dmg = this.carDamage.get(this.playerCarIndex);
      if (dmg) {
        const currentMaxWear = Math.max(...dmg.tyresWear);
        if (this.prevLapMaxWear !== null && currentMaxWear > this.prevLapMaxWear) {
          const deltaWear = currentMaxWear - this.prevLapMaxWear;
          if (deltaWear > 0.2 && deltaWear < 15) {
            this.measuredWearPerLap = this.measuredWearPerLap
              ? Number((this.measuredWearPerLap * 0.6 + deltaWear * 0.4).toFixed(2))
              : Number(deltaWear.toFixed(2));
          }
        }
        this.prevLapMaxWear = currentMaxWear;
      }

      this._coachCompletedLap(player);

      const lapRecord = {
        lap: this.lastRecordedLap,
        timeMs: player.lastLapTimeInMS,
        formatted: formatLapTime(player.lastLapTimeInMS),
      };
      this.lapHistory.push(lapRecord);
      if (this.lapHistory.length > 10) this.lapHistory.shift();
      const prevBest = this.bestLapMs;
      if (!this.bestLapMs || player.lastLapTimeInMS < this.bestLapMs) {
        this.bestLapMs = player.lastLapTimeInMS;
        // Celebrate a real Personal Best improvement (>= 0.15s faster than previous PB)
        if (prevBest && prevBest - player.lastLapTimeInMS >= 150 && this._canAlert('new_pb', 55000, 'high')) {
          const gained = ((prevBest - player.lastLapTimeInMS) / 1000).toFixed(2);
          this._emitProactive(
            'high',
            'new_pb',
            `¡Nuevo récord personal! ${formatLapTime(player.lastLapTimeInMS)}, bajaste ${gained} segundos respecto a tu mejor vuelta.`
          );
        }
      }

      // Check Pit Stop Window opening (Race / Grand Prix only)
      const ideal = this.session.pitStopWindowIdealLap;
      if (
        this.isRaceMode() &&
        ideal > 0 &&
        player.currentLapNum >= ideal &&
        player.numPitStops === 0 &&
        !this.prevState.pitWindowNotified &&
        this._canAlert('pit_window', 90000, 'high')
      ) {
        this.prevState.pitWindowNotified = true;
        this._emitProactive(
          'high',
          'strategy',
          `Ventana de boxes abierta (ideal V${ideal}, límite V${this.session.pitStopWindowLatestLap || ideal + 3}). Salida estimada P${this.session.pitStopRejoinPosition || '?'}.`
        );
      }

      // Check Final Lap (Race / Grand Prix only)
      if (
        this.isRaceMode() &&
        this.session.totalLaps > 2 &&
        player.currentLapNum === this.session.totalLaps &&
        !this.prevState.finalLapNotified &&
        this._canAlert('final_lap', 120000, 'high')
      ) {
        this.prevState.finalLapNotified = true;
        this._emitProactive(
          'high',
          'final_lap',
          `¡Última vuelta! Estás en P${player.carPosition}. Usa toda la batería ERS.`
        );
      }
    }
    if (player.currentLapNum > 0) {
      this.lastRecordedLap = player.currentLapNum;
    }

    // Detect clean on-track overtake in Race mode (after lap 1, outside pit lane)
    if (
      this.isRaceMode() &&
      player.currentLapNum >= 2 &&
      player.pitStatus === 0 &&
      this.prevPosition > 1 &&
      player.carPosition > 0 &&
      player.carPosition < this.prevPosition
    ) {
      const standingsNow = this._getStandings();
      const passedCar = standingsNow.find((r) => r.position === player.carPosition + 1);
      if (passedCar && passedCar.pitStatus === 0 && this._canAlert('overtake', 50000, 'high')) {
        this._emitProactive(
          'high',
          'overtake',
          `¡Adelantamiento limpio sobre ${passedCar.name}! Subes a P${player.carPosition}.`
        );
      }
    }
    if (player.carPosition > 0) {
      this.prevPosition = player.carPosition;
    }

    // Real-time Front / Rear / Sandwich Proximity Spotter (direct zero-token TTS, zero hallucinations!)
    this._checkProximitySpotter(player);

    // Penalties & Track limits (Race / Grand Prix only)
    if (this.isRaceMode() && player.penalties > this.prevState.penalties && this._canAlert('penalty', 30000, 'high')) {
      const added = player.penalties - this.prevState.penalties;
      this._emitProactive('high', 'penalty', `Penalización: +${added}s (total ${player.penalties}s).`);
    }
    this.prevState.penalties = player.penalties;

    if (this.isRaceMode() && player.cornerCuttingWarnings > this.prevState.warnings && player.cornerCuttingWarnings >= 2) {
      if (this._canAlert('track_limits', 60000, 'medium')) {
        this._emitProactive(
          'medium',
          'track_limits',
          `${player.cornerCuttingWarnings} avisos de límites de pista. Cuida los pianos o caerán 5s.`
        );
      }
    }
    this.prevState.warnings = player.cornerCuttingWarnings;
  }

  // ---- Real-Time Proximity Spotter (Front, Rear & Both Close) ----
  // Speaks directly via neural voice (0 Gemini tokens, <0.4s latency, 0% hallucination risk!)
  _formatTenthsSpanish(sec) {
    const tenths = Math.max(1, Math.round(sec * 10));
    if (tenths === 1) return 'una décima';
    if (tenths < 10) return `${tenths} décimas`;
    return `${(tenths / 10).toFixed(1).replace('.', ' coma ')} segundos`;
  }

  _cleanRivalLabel(rival, fallback) {
    if (!rival || !rival.name) return fallback;
    const n = String(rival.name).trim();
    if (!n || /^(player|jugador|piloto\s*#?\d*|driver\s*#?\d*|unknown|usuario)$/i.test(n)) {
      return fallback;
    }
    // Keep only surname / short gamertag (max 18 chars) so spotter callout stays crisp
    const parts = n.split(/\s+/);
    const short = parts.length > 1 && n.length > 14 ? parts[parts.length - 1] : n;
    return short.slice(0, 18);
  }

  _checkProximitySpotter(player) {
    if (!this.spotterEnabled) return;
    if (this.session.gamePaused || this.session.isSpectating) return;
    if (this.isTimeTrial()) return;
    if (!player || player.pitStatus !== 0 || player.carPosition <= 0) return;

    // Must be moving at racing speed (avoid grid launch / pit / stopped car spam)
    const tel = this.carTelemetry.get(this.playerCarIndex);
    if (tel && tel.speed < 70) return;

    const standings = this._getStandings();
    const myIdx = standings.findIndex((r) => r.isPlayer);
    if (myIdx < 0) return;

    // Strictly find active on-track rivals immediately ahead and behind (ignore pitted / DNF / retired cars!)
    const rawAhead = myIdx > 0 ? standings[myIdx - 1] : null;
    const rawBehind = myIdx < standings.length - 1 ? standings[myIdx + 1] : null;

    const aheadValid =
      rawAhead &&
      rawAhead.pitStatus === 0 &&
      rawAhead.isActiveOnTrack &&
      player.deltaToCarInFrontMS > 50 &&
      player.deltaToCarInFrontMS < 120000;
    const aheadGap = aheadValid ? player.deltaToCarInFrontMS / 1000 : null;

    const behindValid =
      rawBehind &&
      rawBehind.pitStatus === 0 &&
      rawBehind.isActiveOnTrack &&
      rawBehind.gapToFrontSec > 0.05 &&
      rawBehind.gapToFrontSec < 120;
    const behindGap = behindValid ? rawBehind.gapToFrontSec : null;

    const ss = this.spotterState;
    const now = Date.now();

    // Hysteresis thresholds: trigger tight, reset only once rival pulls away clearly
    const AHEAD_TRIGGER = 0.72;
    const AHEAD_RESET = 1.35;
    const BEHIND_TRIGGER = 0.90;
    const BEHIND_RESET = 1.55;
    const MIN_ANY_GAP_MS = 10000; // never fire two spotter alerts within 10s
    const REPEAT_SAME_MS = 26000; // if stuck in a DRS train, remind at most every 26s

    if (aheadGap === null || aheadGap > AHEAD_RESET) ss.aheadActive = false;
    if (behindGap === null || behindGap > BEHIND_RESET) ss.behindActive = false;
    if (!ss.aheadActive || !ss.behindActive) ss.bothActive = false;

    const isCloseAhead = aheadGap !== null && aheadGap <= AHEAD_TRIGGER;
    const isCloseBehind = behindGap !== null && behindGap <= BEHIND_TRIGGER;

    if (!isCloseAhead && !isCloseBehind) return;
    if (now - ss.lastAnyAt < MIN_ANY_GAP_MS) return;

    const pick = (arr) => {
      ss.phraseIdx = (ss.phraseIdx + 1) % 1000;
      return arr[ss.phraseIdx % arr.length];
    };

    // Priority 1: BOTH close ahead AND close behind (sandwich warning!)
    if (isCloseAhead && isCloseBehind) {
      const canFire = !ss.bothActive || now - ss.lastAnyAt >= REPEAT_SAME_MS;
      if (canFire) {
        ss.bothActive = true;
        ss.aheadActive = true;
        ss.behindActive = true;
        ss.lastAnyAt = now;
        ss.lastAheadAt = now;
        ss.lastBehindAt = now;
        const aTxt = this._formatTenthsSpanish(aheadGap);
        const bTxt = this._formatTenthsSpanish(behindGap);
        const text = pick([
          `Atento, tráfico doble: rival pegado delante a ${aTxt} y otro atrás a ${bTxt}, protege tu línea.`,
          `Cuidado, uno muy cerca adelante a ${aTxt} y otro encima atrás a ${bTxt}.`,
          `Sándwich en pista: ${aTxt} delante y ${bTxt} detrás, frena limpio y cuida el interior.`,
        ]);
        this.emit('proactive_alert', {
          priority: 'high',
          category: 'spotter_both',
          summary: text,
          directSpeak: true,
          ttsRate: '+9%',
          ttsPitch: '+2Hz',
          timestamp: now,
        });
      }
      return;
    }

    // Priority 2: Close opponent BEHIND (safety / defense priority!)
    if (isCloseBehind) {
      const canFire = !ss.behindActive || now - ss.lastBehindAt >= REPEAT_SAME_MS;
      if (canFire) {
        ss.behindActive = true;
        ss.lastAnyAt = now;
        ss.lastBehindAt = now;
        const bTxt = this._formatTenthsSpanish(behindGap);
        const who = this._cleanRivalLabel(rawBehind, 'coche');
        const namePart = who === 'coche' ? 'Coche atrás' : `${who} atrás`;
        const text = pick([
          `${namePart} muy cerca, a ${bTxt}. Vigila los espejos.`,
          `Oponente encima por detrás a ${bTxt}, protege el interior.`,
          `Cuidado atrás, ${who === 'coche' ? 'rival' : who} a ${bTxt}, puede intentar el ataque.`,
        ]);
        this.emit('proactive_alert', {
          priority: 'high',
          category: 'spotter_behind',
          summary: text,
          directSpeak: true,
          ttsRate: '+9%',
          ttsPitch: '+2Hz',
          timestamp: now,
        });
      }
      return;
    }

    // Priority 3: Very close opponent AHEAD (attack / slipstream / watch braking!)
    if (isCloseAhead) {
      const canFire = !ss.aheadActive || now - ss.lastAheadAt >= REPEAT_SAME_MS;
      if (canFire) {
        ss.aheadActive = true;
        ss.lastAnyAt = now;
        ss.lastAheadAt = now;
        const aTxt = this._formatTenthsSpanish(aheadGap);
        const who = this._cleanRivalLabel(rawAhead, 'el de delante');
        const text = pick([
          `Muy cerca de ${who}, a ${aTxt}. Prepara el adelantamiento.`,
          `Pegado al de delante a ${aTxt}, ojo a su frenada y busca buena salida.`,
          `Tienes a ${who} a solo ${aTxt}, listo para atacar en la siguiente recta.`,
        ]);
        this.emit('proactive_alert', {
          priority: 'high',
          category: 'spotter_ahead',
          summary: text,
          directSpeak: true,
          ttsRate: '+8%',
          ttsPitch: '+2Hz',
          timestamp: now,
        });
      }
    }
  }

  // Coaching after each completed lap: where time is lost vs personal-best
  // sectors, invalid laps and big-error laps (clean-lap consistency).
  _coachCompletedLap(player) {
    const sectors = [this.lastSector1Ms, this.lastSector2Ms, this.lastSector3Ms];
    const lapMs = player.lastLapTimeInMS;
    const wasInvalid = this.currentLapWasInvalid;
    this.currentLapWasInvalid = false;
    this.slowCornerCountThisLap = 0;

    const isBigError = this.bestLapMs && lapMs > this.bestLapMs + 3000;
    if (wasInvalid || isBigError) {
      if (wasInvalid) this.invalidLapCount += 1;
      if (isBigError) this.bigErrorLapCount += 1;
      this.cleanLapStreak = 0;
      if (this._canAlert('coach_clean_laps', 120000, 'high')) {
        const reason = wasInvalid
          ? 'Vuelta invalidada por límites de pista'
          : `Error grande: +${((lapMs - this.bestLapMs) / 1000).toFixed(1)}s contra tu mejor vuelta`;
        this._emitProactive('high', 'coaching_clean_laps',
          `${reason}. Olvida el límite un rato: busca vueltas limpias seguidas y el tiempo llega solo.`);
      }
      return; // don't learn sectors from a spoiled lap
    }
    this.cleanLapStreak += 1;
    if (lapMs > 30000) {
      this.cleanLapTimesMs.push(lapMs);
      if (this.cleanLapTimesMs.length > 8) this.cleanLapTimesMs.shift();
    }

    // Compare against personal-best sectors BEFORE updating them, so the
    // driver hears where this lap lost time vs their own best (ghost proxy).
    if (this.bestSectorMs.every((v) => v > 0) && sectors.every((v) => v > 0)) {
      const deltas = sectors.map((v, i) => (v - this.bestSectorMs[i]) / 1000);
      const worst = deltas.indexOf(Math.max(...deltas));
      if (deltas[worst] >= 0.3 && this._canAlert('coach_sector', 120000, 'high')) {
        const gains = deltas
          .map((d, i) => (d <= -0.05 ? `ganas ${Math.abs(d).toFixed(1)}s en sector ${i + 1}` : null))
          .filter(Boolean)
          .join(', ');
        this._emitProactive('high', 'coaching_sector',
          `Pierdes ${deltas[worst].toFixed(1)}s en el sector ${worst + 1} contra tu mejor vuelta${gains ? `; ${gains}` : ''}. Ahí está el tiempo.`);
      }
    }
    sectors.forEach((v, i) => {
      if (v > 0 && (!this.bestSectorMs[i] || v < this.bestSectorMs[i])) this.bestSectorMs[i] = v;
    });
  }

  _handleCarTelemetry(d) {
    for (const t of d.carTelemetryData) {
      this.carTelemetry.set(t.carIndex, t);
    }

    const player = this.carTelemetry.get(this.playerCarIndex);
    if (!player) return;

    if (player.speed > this.maxSpeedKmh && player.speed < 410) {
      this.maxSpeedKmh = player.speed;
    }

    this._coachBraking(player);
    this._coachPedalInputs(player);

    const maxInnerTemp = Math.max(...player.tyresInnerTemperature);
    if (maxInnerTemp >= 111 && this._canAlert('tyre_overheat', 70000)) {
      this._emitProactive(
        'medium',
        'tyre_temp',
        `Neumáticos sobrecalentados (${maxInnerTemp}°C internos). Cuida curvas rápidas para evitar blistering.`
      );
    }
  }

  // Late-braking / low minimum-speed coaching: heavy braking from high speed
  // down to a very slow apex usually means braking too late and getting back
  // on throttle late. Two such corners in a lap triggers the tip.
  _coachBraking(t) {
    if (!this.brakeEvent && t.brake > 0.6 && t.speed > 220) {
      this.brakeEvent = { startSpeed: t.speed, minSpeed: t.speed };
      return;
    }
    if (!this.brakeEvent) return;
    this.brakeEvent.minSpeed = Math.min(this.brakeEvent.minSpeed, t.speed);
    if (t.throttle > 0.5 && t.brake < 0.1) {
      const { startSpeed, minSpeed } = this.brakeEvent;
      this.brakeEvent = null;
      if (minSpeed < 115) {
        this.slowCornerCountThisLap += 1;
        if (this.slowCornerCountThisLap >= 2 && this._canAlert('coach_braking', 180000, 'high')) {
          this._emitProactive('high', 'coaching_braking',
            `Estás frenando muy tarde en las curvas lentas: de ${startSpeed} bajas a ${minSpeed} km/h y aceleras tarde. Frena un poco antes, gira con el coche asentado y acelera temprano a la salida.`);
        }
      }
    }
  }

  // Trail-braking / coasting & throttle smoothness detector (inspired by Trophi.ai & Track Titan)
  _coachPedalInputs(t) {
    if (t.speed >= 65 && t.speed <= 220) {
      this.cornerSamples += 1;
      if (t.throttle < 0.05 && t.brake < 0.05) {
        this.coastingSamples += 1;
      }
    }

    if (t.speed >= 40 && t.speed <= 190 && t.throttle > 0.15) {
      this.throttleApplySamples += 1;
      if (t.throttle - this.prevThrottle >= 0.42 && this.prevThrottle < 0.35) {
        this.throttleStabSamples += 1;
      }
    }
    this.prevThrottle = t.throttle;
  }

  _computeDrivingCoach(lap, status, dmg, carAhead, reality) {
    const coastingPct = this.cornerSamples >= 15
      ? Math.round((this.coastingSamples / this.cornerSamples) * 100)
      : 0;
    const throttleStabPct = this.throttleApplySamples >= 15
      ? Math.round((this.throttleStabSamples / this.throttleApplySamples) * 100)
      : 0;
    const throttleSmoothnessPct = Math.max(0, Math.min(100, 100 - throttleStabPct * 3));

    // Lap-to-lap consistency (std-dev in seconds across recent clean laps)
    let consistencyStdSec = null;
    if (this.cleanLapTimesMs.length >= 2) {
      const mean = this.cleanLapTimesMs.reduce((a, b) => a + b, 0) / this.cleanLapTimesMs.length;
      const variance =
        this.cleanLapTimesMs.reduce((a, b) => a + (b - mean) ** 2, 0) / this.cleanLapTimesMs.length;
      consistencyStdSec = Number((Math.sqrt(variance) / 1000).toFixed(2));
    }

    // Composite Pilot Score (0-100)
    let score = 84;
    if (consistencyStdSec !== null) {
      score += consistencyStdSec <= 0.35 ? 10 : consistencyStdSec <= 0.7 ? 5 : consistencyStdSec >= 1.5 ? -10 : -3;
    }
    if (this.cornerSamples >= 15) {
      if (coastingPct > 28) score -= Math.min(14, Math.round((coastingPct - 25) * 0.6));
      else if (coastingPct <= 14) score += 4;
    }
    if (this.throttleApplySamples >= 15) {
      if (throttleSmoothnessPct < 72) score -= Math.min(12, Math.round((75 - throttleSmoothnessPct) * 0.4));
      else if (throttleSmoothnessPct >= 88) score += 4;
    }
    score += Math.min(6, this.cleanLapStreak * 2);
    score -= Math.min(15, this.invalidLapCount * 4);
    score = Math.max(25, Math.min(100, Math.round(score)));

    // Live Undercut / Overcut window calculator (Race mode only)
    let undercut = { status: 'N/A', detail: 'Solo disponible en carrera' };
    if (this.isRaceMode() && carAhead && reality) {
      const pitLoss = reality.pitLossGreenSec || 21;
      const gap = carAhead.gapSec || 0;
      const myWear = dmg ? Math.max(...dmg.tyresWear) : 0;
      const myAge = status?.tyresAgeLaps || 0;
      const rivalAge = carAhead.tyreAge || 0;
      const freshTyreGainSec = 2.4; // typical F1 fresh-tyre outlap advantage

      if (gap <= freshTyreGainSec && (myAge >= 10 || myWear >= 42)) {
        undercut = {
          status: 'UNDERCUT VIABLE',
          detail: `${carAhead.name} a ${gap.toFixed(1)}s (gomas ${rivalAge}v) · Parando antes ganas ~${freshTyreGainSec.toFixed(1)}s`,
        };
      } else if (gap <= 4.5 && myWear < 45 && rivalAge > myAge + 4) {
        undercut = {
          status: 'OVERCUT VIABLE',
          detail: `Tus gomas más frescas (${myAge}v vs ${rivalAge}v); alarga en aire limpio`,
        };
      } else if (gap > pitLoss - freshTyreGainSec) {
        undercut = {
          status: 'VENTANA LIBRE',
          detail: `Hueco amplio (${gap.toFixed(1)}s vs pit ${pitLoss}s)`,
        };
      } else {
        undercut = {
          status: 'MANTENER RITMO',
          detail: `Gap ${gap.toFixed(1)}s con ${carAhead.name} · Sin undercut inmediato`,
        };
      }
    }

    // Actionable top coaching focus
    let focusTip = 'Mantén vueltas limpias y busca consistencia en frenadas.';
    if (this.invalidLapCount > 0 && this.cleanLapStreak === 0) {
      focusTip = 'Prioriza 2 vueltas limpias dentro de límites de pista antes de apretar.';
    } else if (this.cornerSamples >= 15 && coastingPct >= 26) {
      focusTip = `Mucho coasting en curvas (${coastingPct}%): alarga el trail-braking hacia el vértice.`;
    } else if (this.throttleApplySamples >= 15 && throttleSmoothnessPct < 75) {
      focusTip = `Acelerador brusco a la salida (${throttleSmoothnessPct}% suave): dosifica progresivo para evitar patinaje.`;
    } else if (this.slowCornerCountThisLap >= 2) {
      focusTip = 'Frenando tarde en curvas lentas: frena unos metros antes y sal más rápido.';
    } else if (this.cleanLapStreak >= 3) {
      focusTip = `Excelente racha de ${this.cleanLapStreak} vueltas limpias; ya puedes buscar 2 décimas en frenada.`;
    }

    return {
      score,
      cleanLapStreak: this.cleanLapStreak,
      invalidLapCount: this.invalidLapCount,
      consistencyStdSec,
      coastingPct,
      throttleSmoothnessPct,
      undercut,
      focusTip,
    };
  }

  _handleCarStatus(d) {
    for (const s of d.carStatusData) {
      this.carStatus.set(s.carIndex, s);
    }

    const playerStatus = this.carStatus.get(this.playerCarIndex);
    const playerLap = this.lapData.get(this.playerCarIndex);
    if (!playerStatus || !playerLap) return;

    const lapsRemaining = Math.max(0, (this.session.totalLaps || 0) - (playerLap.currentLapNum || 1) + 1);
    // In EA Sports F1 25, m_fuelRemainingLaps is already the MFD fuel surplus/deficit (+/- laps to finish)
    const fuelDelta = playerStatus.fuelRemainingLaps;

    // ERS never deployed & Low Fuel (Race / Grand Prix only — in Time Trial ERS & fuel are fixed/infinite!)
    if (!this.isTimeTrial()) {
      const ersPercent = Math.min(100, Math.max(0, (playerStatus.ersStoreEnergy / MAX_ERS_JOULES) * 100));
      const deployedPct = (playerStatus.ersDeployedThisLap / MAX_ERS_JOULES) * 100;
      if (ersPercent >= 95 && deployedPct < 3 && playerStatus.ersDeployMode !== 3) {
        if (this.ersFullSinceLap === null) this.ersFullSinceLap = playerLap.currentLapNum;
        const fullForLaps = playerLap.currentLapNum - this.ersFullSinceLap;
        if (fullForLaps >= 1 && this._canAlert('coach_ers_unused', 180000, 'high')) {
          this._emitProactive('high', 'coaching_ers',
            `Batería ERS al ${Math.round(ersPercent)}% sin usar desde hace ${fullForLaps + 1} vueltas: es potencia gratis tirada. Activa Overtake en las rectas largas y vacíala ahí.`);
        }
      } else if (ersPercent < 90 || deployedPct >= 10) {
        this.ersFullSinceLap = null;
      }

      if (
        this.isRaceMode() &&
        this.session.totalLaps > 3 &&
        lapsRemaining > 1 &&
        fuelDelta < -0.5 &&
        this._canAlert('low_fuel', 120000, 'high')
      ) {
        this._emitProactive(
          'high',
          'fuel',
          `Combustible bajo: déficit de ${Math.abs(fuelDelta).toFixed(2)} vueltas. Haz lift-and-coast al final de rectas.`
        );
      }
    }
  }

  _handleCarDamage(d) {
    for (const dmg of d.carDamageData) {
      this.carDamage.set(dmg.carIndex, dmg);
    }

    const player = this.carDamage.get(this.playerCarIndex);
    if (!player) return;

    const flDiff = player.frontLeftWingDamage - this.prevState.frontLeftWing;
    const frDiff = player.frontRightWingDamage - this.prevState.frontRightWing;
    const rwDiff = player.rearWingDamage - this.prevState.rearWing;
    const floorDiff = player.floorDamage - this.prevState.floor;

    if (!this.isTimeTrial() && (flDiff >= 12 || frDiff >= 12 || rwDiff >= 12 || floorDiff >= 15) && this._canAlert('aero_damage', 25000, 'critical')) {
      const parts = [];
      if (player.frontLeftWingDamage >= 12) parts.push(`alerón FL ${player.frontLeftWingDamage}%`);
      if (player.frontRightWingDamage >= 12) parts.push(`alerón FR ${player.frontRightWingDamage}%`);
      if (player.rearWingDamage >= 12) parts.push(`alerón tras ${player.rearWingDamage}%`);
      if (player.floorDamage >= 15) parts.push(`suelo ${player.floorDamage}%`);
      this._emitProactive('critical', 'damage', `Daño detectado: ${parts.join(', ')}. Evalúa entrar a boxes.`);
    }

    this.prevState.frontLeftWing = player.frontLeftWingDamage;
    this.prevState.frontRightWing = player.frontRightWingDamage;
    this.prevState.rearWing = player.rearWingDamage;
    this.prevState.floor = player.floorDamage;

    const maxWear = Math.max(...player.tyresWear);
    if (this.isRaceMode() && maxWear >= 78 && this.prevState.tyreWearLevel < 78 && this._canAlert('tyre_wear_78', 60000, 'critical')) {
      this.prevState.tyreWearLevel = 78;
      this._emitProactive('critical', 'tyre_wear', `Desgaste crítico de gomas (${Math.round(maxWear)}%). Riesgo de pinchazo, entra a boxes.`);
    } else if (this.isRaceMode() && maxWear >= 64 && this.prevState.tyreWearLevel < 64 && this._canAlert('tyre_wear_64', 90000, 'high')) {
      this.prevState.tyreWearLevel = 64;
      this._emitProactive('high', 'tyre_wear', `Desgaste alto (${Math.round(maxWear)}%). Prepara ventana de boxes.`);
    } else if (maxWear < 15) {
      this.prevState.tyreWearLevel = 0;
      this.prevLapMaxWear = maxWear;
      this.measuredWearPerLap = null;
    }
  }

  _handleEvent(d) {
    const code = d.eventCode;
    if (code === 'DRSE' && this._canAlert('drs_enabled', 45000)) {
      this._emitProactive('medium', 'drs', 'DRS habilitado.');
    } else if (code === 'RDFL' && this._canAlert('red_flag', 20000)) {
      this._emitProactive('critical', 'red_flag', '¡BANDERA ROJA! Vuelve despacio al pit lane.');
    } else if (code === 'FTLP' && d.details.vehicleIdx === this.playerCarIndex && this._canAlert('player_fl', 40000)) {
      this._emitProactive(
        'medium',
        'fastest_lap',
        `¡Vuelta rápida! ${formatLapTime(Math.round((d.details.lapTime || 0) * 1000))}.`
      );
    }
  }

  _getStandings() {
    const rows = [];
    for (const [idx, lap] of this.lapData.entries()) {
      if (!lap.carPosition || lap.carPosition === 0) continue;
      // Filter out retired/DNF/DSQ/inactive slots (0=unset in mock/sim, 2=active on track, 3=finished)
      const resStatus = lap.resultStatus ?? 2;
      const isRetiredOrInactive = resStatus === 1 || resStatus === 4 || resStatus === 5 || resStatus === 6 || resStatus === 7;
      if (isRetiredOrInactive && idx !== this.playerCarIndex) continue;

      const part = this.participants.get(idx);
      const status = this.carStatus.get(idx);
      const visual = status ? VISUAL_TYRE_COMPOUNDS[status.visualTyreCompound] : null;
      const isActiveOnTrack = !isRetiredOrInactive && (lap.pitStatus || 0) === 0 && (lap.driverStatus ?? 4) !== 0;
      rows.push({
        carIndex: idx,
        isPlayer: idx === this.playerCarIndex,
        position: lap.carPosition,
        name: part?.name || `Piloto ${idx + 1}`,
        team: part?.teamName || 'Equipo',
        teamColor: part?.teamColor || '#94a3b8',
        lapNum: lap.currentLapNum,
        lastLapMs: lap.lastLapTimeInMS,
        lastLapFormatted: formatLapTime(lap.lastLapTimeInMS),
        gapToFrontSec: lap.deltaToCarInFrontMS / 1000,
        gapToLeaderSec: lap.deltaToRaceLeaderMS / 1000,
        pitStops: lap.numPitStops,
        pitStatus: lap.pitStatus,
        resultStatus: resStatus,
        isActiveOnTrack,
        penalties: lap.penalties,
        tyreCode: visual?.code || '?',
        tyreName: visual?.name || 'Desconocido',
        tyreColor: visual?.color || '#94a3b8',
        tyreAge: status?.tyresAgeLaps || 0,
      });
    }
    rows.sort((a, b) => a.position - b.position);
    return rows;
  }

  _computeRealityComparison(lap, tel, status, dmg, visualTyre) {
    const profile = getCircuitProfile(this.getActiveTrackId());
    if (!profile) return null;

    const lastLapMs = lap?.lastLapTimeInMS || 0;
    const bestLapMs = this.bestLapMs || lastLapMs;

    const paceDeltaVsRealRaceSec = lastLapMs > 30000
      ? Number(((lastLapMs - profile.realRacePaceMs) / 1000).toFixed(2))
      : null;

    const bestDeltaVsRealPoleSec = bestLapMs > 30000
      ? Number(((bestLapMs - profile.realPoleMs) / 1000).toFixed(2))
      : null;

    const [refS1, refS2, refS3] = profile.realSectorSplitsMs;
    const sectorDeltas = {
      s1: this.lastSector1Ms > 5000 ? Number(((this.lastSector1Ms - refS1) / 1000).toFixed(2)) : null,
      s2: this.lastSector2Ms > 5000 ? Number(((this.lastSector2Ms - refS2) / 1000).toFixed(2)) : null,
      s3: this.lastSector3Ms > 5000 ? Number(((this.lastSector3Ms - refS3) / 1000).toFixed(2)) : null,
    };

    const compoundCode = visualTyre?.code || 'M';
    const tempWin = TYRE_TEMP_WINDOWS[compoundCode] || TYRE_TEMP_WINDOWS.M;
    const avgInner = tel
      ? Math.round(tel.tyresInnerTemperature.reduce((a, b) => a + b, 0) / 4)
      : 0;

    let tyreWindowStatus = 'SIN DATOS';
    if (avgInner > 0) {
      if (avgInner < tempWin.min) tyreWindowStatus = `FRÍOS (<${tempWin.min}°C)`;
      else if (avgInner > tempWin.max) tyreWindowStatus = `CALIENTES (>${tempWin.max}°C)`;
      else tyreWindowStatus = `ÓPTIMOS (${tempWin.min}-${tempWin.max}°C)`;
    }

    const maxWear = dmg ? Math.max(...dmg.tyresWear) : 0;
    const realWearPerLap = profile.typicalWearPerLapPct[compoundCode] || profile.typicalWearPerLapPct.M;
    const effectiveWearRate = this.measuredWearPerLap || (status?.tyresAgeLaps > 0 ? Number((maxWear / status.tyresAgeLaps).toFixed(2)) : realWearPerLap);
    const estimatedLapsToCliff = effectiveWearRate > 0.2
      ? Math.max(0, Math.round((72 - maxWear) / effectiveWearRate))
      : null;

    const speedTrapDeltaKmh = this.maxSpeedKmh > 100
      ? this.maxSpeedKmh - profile.realSpeedTrapKmh
      : null;

    return {
      circuitId: profile.id,
      circuitName: profile.name,
      country: profile.country,
      lengthM: profile.lengthM,
      turns: profile.turns,
      drsZones: profile.drsZones,
      realPoleFormatted: formatLapTime(profile.realPoleMs),
      realRacePaceFormatted: formatLapTime(profile.realRacePaceMs),
      realFastestLapFormatted: formatLapTime(profile.realFastestLapMs),
      realSpeedTrapKmh: profile.realSpeedTrapKmh,
      pitLossGreenSec: profile.pitLossGreenSec,
      pitLossScSec: profile.pitLossScSec,
      wearLevel: profile.tyreStress.wearLevel,
      limitingAxle: profile.tyreStress.limitingAxle,
      recommendedStrategy: profile.recommendedStrategy,
      keyCorners: profile.keyCorners,
      // Live deltas against real F1
      paceDeltaVsRealRaceSec,
      bestDeltaVsRealPoleSec,
      sectorDeltas,
      playerMaxSpeedKmh: this.maxSpeedKmh,
      speedTrapDeltaKmh,
      tyreWindowStatus,
      tyreIdealWindow: `${tempWin.min}-${tempWin.max}°C`,
      avgTyreInnerTemp: avgInner,
      realWearPerLapPct: realWearPerLap,
      playerWearPerLapPct: effectiveWearRate,
      estimatedLapsToCliff,
    };
  }

  getSnapshot() {
    const idx = this.playerCarIndex;
    const lap = this.lapData.get(idx) || null;
    const tel = this.carTelemetry.get(idx) || null;
    const status = this.carStatus.get(idx) || null;
    const dmg = this.carDamage.get(idx) || null;
    const part = this.participants.get(idx) || null;
    const standings = this._getStandings();

    const playerPosIdx = standings.findIndex((r) => r.isPlayer);
    const carAhead = playerPosIdx > 0 ? standings[playerPosIdx - 1] : null;
    const carBehind = playerPosIdx >= 0 && playerPosIdx < standings.length - 1 ? standings[playerPosIdx + 1] : null;

    const visualTyre = status
      ? VISUAL_TYRE_COMPOUNDS[status.visualTyreCompound] || { code: '?', name: 'Desconocido', color: '#94a3b8' }
      : { code: '-', name: '-', color: '#64748b' };
    const actualTyre = status
      ? ACTUAL_TYRE_COMPOUNDS[status.actualTyreCompound] || { code: '?', name: '-' }
      : { code: '-', name: '-' };

    const lapsRemaining = lap && this.session.totalLaps > 0
      ? Math.max(0, this.session.totalLaps - lap.currentLapNum + 1)
      : 0;
    // In EA Sports F1 25, m_fuelRemainingLaps is the MFD +/- laps delta directly
    const fuelDeltaLaps = status ? Number(status.fuelRemainingLaps.toFixed(2)) : 0;
    const ersPercent = status
      ? Math.min(100, Math.max(0, Math.round((status.ersStoreEnergy / MAX_ERS_JOULES) * 100)))
      : 0;

    const mapCorner = (wIdx) => ({
      wear: dmg?.tyresWear ? Number((dmg.tyresWear[wIdx] || 0).toFixed(1)) : 0,
      damage: dmg?.tyresDamage ? dmg.tyresDamage[wIdx] || 0 : 0,
      blister: dmg?.tyreBlisters ? dmg.tyreBlisters[wIdx] || 0 : 0,
      surfaceTemp: tel?.tyresSurfaceTemperature ? tel.tyresSurfaceTemperature[wIdx] || 0 : 0,
      innerTemp: tel?.tyresInnerTemperature ? tel.tyresInnerTemperature[wIdx] || 0 : 0,
      pressure: tel?.tyresPressure ? Number((tel.tyresPressure[wIdx] || 0).toFixed(1)) : 0,
      brakeTemp: tel?.brakesTemperature ? tel.brakesTemperature[wIdx] || 0 : 0,
    });

    const isConnected = this.lastPacketAt > 0 && Date.now() - this.lastPacketAt < 4000;
    const reality = this._computeRealityComparison(lap, tel, status, dmg, visualTyre);
    const drivingCoach = this._computeDrivingCoach(lap, status, dmg, carAhead, reality);

    const effectiveSession = {
      ...this.session,
      sessionMode: this.getEffectiveSessionMode(),
      sessionModeLabel: this.getEffectiveSessionModeLabel(),
    };

    return {
      connected: isConnected,
      source: isConnected ? this.source : 'waiting',
      packetCount: this.packetCount,
      packetFormat: this.packetFormat,
      session: effectiveSession,
      reality,
      drivingCoach,
      driver: {
        name: part?.name || 'Piloto',
        team: part?.teamName || 'Escudería F1',
        teamColor: part?.teamColor || '#e10600',
        position: lap?.carPosition || 0,
        totalCars: standings.length || 20,
        currentLap: lap?.currentLapNum || 0,
        totalLaps: this.session.totalLaps || 0,
        lapsRemaining,
        sector: lap ? lap.sector + 1 : 1,
        currentLapMs: lap?.currentLapTimeInMS || 0,
        currentLapFormatted: formatLapTime(lap?.currentLapTimeInMS),
        lastLapMs: lap?.lastLapTimeInMS || 0,
        lastLapFormatted: formatLapTime(lap?.lastLapTimeInMS),
        bestLapFormatted: formatLapTime(this.bestLapMs),
        currentLapInvalid: lap?.currentLapInvalid || false,
        pitStatus: lap?.pitStatus || 0,
        numPitStops: lap?.numPitStops || 0,
        penaltiesSec: lap?.penalties || 0,
        warnings: lap?.cornerCuttingWarnings || 0,
        safetyCarDelta: lap ? Number(lap.safetyCarDelta.toFixed(2)) : 0,
        fiaFlag: status ? FIA_FLAGS[status.vehicleFiaFlags] || 'Ninguna' : 'Ninguna',
      },
      telemetry: {
        speed: tel?.speed || 0,
        throttle: tel ? Math.round(tel.throttle * 100) : 0,
        brake: tel ? Math.round(tel.brake * 100) : 0,
        gear: tel?.gear ?? 0,
        rpm: tel?.engineRPM || 0,
        revLightsPercent: tel?.revLightsPercent || 0,
        drsActive: tel?.drs || false,
        drsAllowed: status?.drsAllowed || false,
        engineTemp: tel?.engineTemperature || 0,
        brakeBias: status?.frontBrakeBias || 50,
      },
      powertrain: {
        fuelInTankKg: status ? Number(status.fuelInTank.toFixed(2)) : 0,
        fuelRemainingLaps: status ? Number(status.fuelRemainingLaps.toFixed(2)) : 0,
        fuelDeltaLaps,
        fuelMix: status ? FUEL_MIXES[status.fuelMix] || 'Estándar' : 'Estándar',
        ersPercent,
        ersDeployMode: status ? ERS_DEPLOY_MODES[status.ersDeployMode] || 'Medio' : 'Medio',
      },
      tyres: {
        compoundCode: visualTyre.code,
        compoundName: visualTyre.name,
        compoundColor: visualTyre.color,
        actualCompound: actualTyre.code,
        ageLaps: status?.tyresAgeLaps || 0,
        fl: mapCorner(WHEEL_INDEX.FL),
        fr: mapCorner(WHEEL_INDEX.FR),
        rl: mapCorner(WHEEL_INDEX.RL),
        rr: mapCorner(WHEEL_INDEX.RR),
      },
      damage: {
        frontLeftWing: dmg?.frontLeftWingDamage || 0,
        frontRightWing: dmg?.frontRightWingDamage || 0,
        rearWing: dmg?.rearWingDamage || 0,
        floor: dmg?.floorDamage || 0,
        diffuser: dmg?.diffuserDamage || 0,
        sidepod: dmg?.sidepodDamage || 0,
        gearbox: dmg?.gearBoxDamage || 0,
        engine: dmg?.engineDamage || 0,
        drsFault: dmg?.drsFault || false,
        ersFault: dmg?.ersFault || false,
      },
      rivals: {
        ahead: carAhead
          ? {
              position: carAhead.position,
              name: carAhead.name,
              team: carAhead.team,
              gapSec: lap ? Number((lap.deltaToCarInFrontMS / 1000).toFixed(2)) : 0,
              tyreCode: carAhead.tyreCode,
              tyreName: carAhead.tyreName,
              tyreAge: carAhead.tyreAge,
              lastLap: carAhead.lastLapFormatted,
            }
          : null,
        behind: carBehind
          ? {
              position: carBehind.position,
              name: carBehind.name,
              team: carBehind.team,
              gapSec: Number(carBehind.gapToFrontSec.toFixed(2)),
              tyreCode: carBehind.tyreCode,
              tyreName: carBehind.tyreName,
              tyreAge: carBehind.tyreAge,
              lastLap: carBehind.lastLapFormatted,
            }
          : null,
      },
      standings: standings.slice(0, 12),
      lapHistory: this.lapHistory.slice(-5),
    };
  }

  // ---- Ultra-Compact Token-Saving Briefings for Gemini (Eco & Live) ----

  getCompactContextSummary() {
    const s = this.getSnapshot();
    const r = s.reality;
    const c = s.drivingCoach;
    const modeLabel = this.getEffectiveSessionModeLabel();
    if (!s.connected) {
      return r
        ? `Sin pista aún. MODO:${modeLabel} | Circuito estudiado: ${r.circuitName} (Pole F1 ${r.realPoleFormatted}, Ritmo ${r.realRacePaceFormatted}, Pit ${r.pitLossGreenSec}s/${r.pitLossScSec}s SC).`
        : `Sin telemetría activa. MODO:${modeLabel}.`;
    }
    if (this.isTimeTrial()) {
      const vsPole = r && r.bestDeltaVsRealPoleSec !== null
        ? `vsPoleF1:${r.bestDeltaVsRealPoleSec >= 0 ? '+' : ''}${r.bestDeltaVsRealPoleSec}s`
        : '';
      return `MODO:CONTRARRELOJ (CRONOMETRADAS)|${s.session.trackName}|V${s.driver.currentLap}|Ult:${s.driver.lastLapFormatted}|Mejor:${s.driver.bestLapFormatted}(${vsPole})|Score:${c.score}/100|Coast:${c.coastingPct}%|AcelSuave:${c.throttleSmoothnessPct}%|RachaLimpia:${c.cleanLapStreak}|Sin pits/fuel/desgaste/rivales`;
    }
    const maxWear = Math.max(s.tyres.fl.wear, s.tyres.fr.wear, s.tyres.rl.wear, s.tyres.rr.wear);
    const ahead = s.rivals.ahead ? `Del:P${s.rivals.ahead.position} ${s.rivals.ahead.name}(-${s.rivals.ahead.gapSec}s,${s.rivals.ahead.tyreCode}${s.rivals.ahead.tyreAge}v)` : 'Líder';
    const behind = s.rivals.behind ? `Det:P${s.rivals.behind.position} ${s.rivals.behind.name}(+${s.rivals.behind.gapSec}s,${s.rivals.behind.tyreCode}${s.rivals.behind.tyreAge}v)` : '-';
    const vsReal = r && r.paceDeltaVsRealRaceSec !== null
      ? `vsF1Real:${r.paceDeltaVsRealRaceSec >= 0 ? '+' : ''}${r.paceDeltaVsRealRaceSec}s`
      : '';
    return `MODO:${modeLabel}|${s.session.trackName}|P${s.driver.position}|V${s.driver.currentLap}/${s.driver.totalLaps}|Ult:${s.driver.lastLapFormatted}(${vsReal})|Goma:${s.tyres.compoundCode}${s.tyres.ageLaps}v(${Math.round(maxWear)}%,${r?.tyreWindowStatus || ''})|Fuel:${s.powertrain.fuelDeltaLaps >= 0 ? '+' : ''}${s.powertrain.fuelDeltaLaps}v|ERS:${s.powertrain.ersPercent}%|Clima:${s.session.weatherName}|SC:${s.session.safetyCarName}|${ahead}|${behind}|Undercut:${c.undercut.status}|Score:${c.score}/100|DmgFL/FR:${s.damage.frontLeftWing}/${s.damage.frontRightWing}%|Pen:${s.driver.penaltiesSec}s`;
  }

  getToolDrivingCoach() {
    const s = this.getSnapshot();
    const c = s.drivingCoach;
    return {
      ok: s.connected,
      scoreManejo: c.score,
      rachaVueltasLimpias: c.cleanLapStreak,
      vueltasInvalidadas: c.invalidLapCount,
      consistenciaStdSeg: c.consistencyStdSec,
      coastingCurvaPct: c.coastingPct,
      suavidadAceleradorPct: c.throttleSmoothnessPct,
      undercut: c.undercut,
      consejoPrioritario: c.focusTip,
    };
  }

  getToolRaceTelemetry() {
    const s = this.getSnapshot();
    return {
      ok: s.connected,
      modoSesion: s.session.sessionModeLabel,
      tipoSesion: s.session.sessionTypeName,
      esContrarreloj: this.isTimeTrial(),
      pista: s.session.trackName,
      pos: s.driver.position,
      vuelta: s.driver.totalLaps ? `${s.driver.currentLap}/${s.driver.totalLaps}` : `V${s.driver.currentLap}`,
      ult: s.driver.lastLapFormatted,
      mejor: s.driver.bestLapFormatted,
      sc: s.session.safetyCarName,
      fuelDelta: s.powertrain.fuelDeltaLaps,
      ersPct: s.powertrain.ersPercent,
      penSeg: s.driver.penaltiesSec,
      avisos: s.driver.warnings,
      delante: this.isTimeTrial() ? 'N/A (Contrarreloj)' : (s.rivals.ahead ? `P${s.rivals.ahead.position} ${s.rivals.ahead.name} -${s.rivals.ahead.gapSec}s (${s.rivals.ahead.tyreCode}/${s.rivals.ahead.tyreAge}v)` : 'Líder'),
      detras: this.isTimeTrial() ? 'N/A (Contrarreloj)' : (s.rivals.behind ? `P${s.rivals.behind.position} ${s.rivals.behind.name} +${s.rivals.behind.gapSec}s (${s.rivals.behind.tyreCode}/${s.rivals.behind.tyreAge}v)` : 'Nadie'),
    };
  }

  getToolTyresAndDamage() {
    const s = this.getSnapshot();
    const fmt = (c) => `${Math.round(c.wear)}%/${c.innerTemp}°C/fr${c.brakeTemp}°`;
    return {
      ok: s.connected,
      goma: `${s.tyres.compoundName}(${s.tyres.ageLaps}v)`,
      ventana: s.reality?.tyreWindowStatus || '-',
      vueltasRestEst: s.reality?.estimatedLapsToCliff,
      FL: fmt(s.tyres.fl),
      FR: fmt(s.tyres.fr),
      RL: fmt(s.tyres.rl),
      RR: fmt(s.tyres.rr),
      dmg: `FL:${s.damage.frontLeftWing}% FR:${s.damage.frontRightWing}% RW:${s.damage.rearWing}% Suelo:${s.damage.floor}% Mot:${s.damage.engine}%`,
    };
  }

  getToolWeatherAndStrategy() {
    const s = this.getSnapshot();
    return {
      ok: s.connected,
      clima: `${s.session.weatherName} (pista ${s.session.trackTemp}°C)`,
      pronostico: s.session.weatherForecast.slice(0, 3).map((f) => `+${f.timeOffsetMin}m:${f.weatherName}(${f.rainPercentage}%)`),
      boxIdeal: s.session.pitStopWindowIdealLap,
      boxMax: s.session.pitStopWindowLatestLap,
      salidaEst: s.session.pitStopRejoinPosition,
      pitLossReal: s.reality ? `${s.reality.pitLossGreenSec}s verde / ${s.reality.pitLossScSec}s SC` : '-',
      estrategiaReal: s.reality?.recommendedStrategy || '-',
    };
  }

  getToolCircuitVsReality() {
    const s = this.getSnapshot();
    const r = s.reality;
    if (!r) return { ok: false, msg: 'Sin perfil de circuito' };
    return {
      circuito: r.circuitName,
      poleReal: r.realPoleFormatted,
      ritmoReal: r.realRacePaceFormatted,
      tuUltima: s.driver.lastLapFormatted,
      deltaVsRitmoRealSeg: r.paceDeltaVsRealRaceSec,
      deltaVsPoleRealSeg: r.bestDeltaVsRealPoleSec,
      sectoresDeltaSeg: r.sectorDeltas,
      velPuntaReal: r.realSpeedTrapKmh,
      tuVelPunta: r.playerMaxSpeedKmh,
      desgasteRealPorVuelta: r.realWearPerLapPct,
      tuDesgastePorVuelta: r.playerWearPerLapPct,
      ejeLimite: r.limitingAxle,
      claves: r.keyCorners,
    };
  }

  getToolLeaderboard() {
    const s = this.getSnapshot();
    return {
      vuelta: `${s.driver.currentLap}/${s.driver.totalLaps}`,
      top: s.standings.slice(0, 8).map((r) => `P${r.position} ${r.name}${r.isPlayer ? '*' : ''} +${r.gapToLeaderSec.toFixed(1)}s ${r.tyreCode}${r.tyreAge}v`),
    };
  }
}
