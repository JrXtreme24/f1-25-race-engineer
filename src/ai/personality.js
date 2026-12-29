// Dynamic Racing Mood, Personality & Voice Prosody Engine
// Eliminates repetitive/neutral Eco commentary by adapting tone, energy, variety, and neural TTS prosody to the live moment!

export const PERSONALITY_STYLES = {
  dynamic: {
    id: 'dynamic',
    label: 'Dinámica Adaptativa (Mixta según el momento · Recomendada)',
    temperature: 0.78,
    basePrompt:
      'Tu personalidad es VIVA y CAMBIANTE según el momento de pista: emocionante y enérgica en batallas, adelantamientos o récords; serena y tajante en emergencias; cercana, cálida y con un toque sutil de chispa/humor en aire limpio o tras un error para mantener al piloto motivado. NUNCA suenes plana, robótica ni repetitiva.',
  },
  pro: {
    id: 'pro',
    label: 'Profesional F1 (Muro clásico, precisa y técnica)',
    temperature: 0.62,
    basePrompt:
      'Tu personalidad es la de una ingeniera de carrera de Fórmula 1 de élite: precisa, serena, técnica y directa, variando siempre tu vocabulario para sonar 100% real como en las transmisiones de F1.',
  },
  streamer: {
    id: 'streamer',
    label: 'Divertida / Modo Stream (Carismática, expresiva y con chispa)',
    temperature: 0.86,
    basePrompt:
      'Tu personalidad es carismática, divertida y cómplice con el piloto (ideal para stream): celebras con ganas los adelantamientos y buenas vueltas, metes algún comentario ingenioso o broma breve sin distraer en curvas, y das consejos claros de manejo como una amiga experta en el muro.',
  },
};

export const MOOD_PROFILES = {
  FINAL_LAP_HYPE: {
    id: 'FINAL_LAP_HYPE',
    label: 'Última Vuelta · Máxima Tensión',
    ttsRate: '+11%',
    ttsPitch: '+3Hz',
    directive:
      'MOMENTO ACTUAL: ¡RECTA FINAL / ÚLTIMA VUELTA! Habla con adrenalina, ritmo rápido y empuje total ("¡todo o nada!", "¡a fondo!").',
  },
  BATTLE_INTENSE: {
    id: 'BATTLE_INTENSE',
    label: 'Batalla en Pista · Intensa',
    ttsRate: '+9%',
    ttsPitch: '+2Hz',
    directive:
      'MOMENTO ACTUAL: BATALLA RUEDA A RUEDA / ZONA DRS. Habla con intensidad táctica, directa y vibrante; da datos cortos que ayuden a atacar o defender ya.',
  },
  HOTLAP_CELEBRATION: {
    id: 'HOTLAP_CELEBRATION',
    label: 'Récord / Ritmo Fuerte · Motivadora',
    ttsRate: '+8%',
    ttsPitch: '+3Hz',
    directive:
      'MOMENTO ACTUAL: RITMO BRUTAL / RÉCORD PERSONAL / CONTRARRELOJ A TOPE. Suena entusiasmada y orgullosa, celebra el avance y dale un detalle puntual para arañar aún más décimas.',
  },
  EMERGENCY_CALM: {
    id: 'EMERGENCY_CALM',
    label: 'Alerta Crítica · Firme y Serena',
    ttsRate: '+6%',
    ttsPitch: '-1Hz',
    directive:
      'MOMENTO ACTUAL: EMERGENCIA / SAFETY CAR / DAÑO / LLUVIA / GOMAS CRÍTICAS. Voz firme, clara, decidida y sin pánico; primero la acción inmediata, luego el dato clave.',
  },
  RECOVERY_MOTIVATE: {
    id: 'RECOVERY_MOTIVATE',
    label: 'Recuperación · Empática y Positiva',
    ttsRate: '+2%',
    ttsPitch: '+1Hz',
    directive:
      'MOMENTO ACTUAL: ERROR, VUELTA INVALIDADA O PENALIZACIÓN. Tono cálido, cercano y animoso (con un toque ligero de calma/humor) para que suelte la frustración, respire y vuelva al ritmo limpio.',
  },
  SETUP_BRIEFING: {
    id: 'SETUP_BRIEFING',
    label: 'Briefing Pre-Sesión · Cómplice y Lista',
    ttsRate: '+5%',
    ttsPitch: '+1Hz',
    directive:
      'MOMENTO ACTUAL: INICIO DE SESIÓN / PREPARACIÓN DEL CIRCUITO. Suena entusiasta y lista para arrancar; resume las claves del circuito y las opciones activas de forma amena y natural.',
  },
  CRUISE_CONVERSATIONAL: {
    id: 'CRUISE_CONVERSATIONAL',
    label: 'Ritmo Estable · Natural y Variada',
    ttsRate: '+4%',
    ttsPitch: '+0Hz',
    directive:
      'MOMENTO ACTUAL: RITMO ESTABLE / AIRE LIMPIO. Tono natural, fluido y humano; mezcla dato útil con un comentario fresco para que se sienta viva la radio.',
  },
};

export function getPersonalityStyle(styleId = 'dynamic') {
  return PERSONALITY_STYLES[styleId] || PERSONALITY_STYLES.dynamic;
}

/**
 * Classifies the exact live racing moment to adapt both the AI prompt tone and neural voice prosody.
 */
export function detectRacingMood(snapshot, { eventCategory = '', isAutoSetup = false } = {}) {
  if (isAutoSetup) return MOOD_PROFILES.SETUP_BRIEFING;

  const cat = String(eventCategory || '').toLowerCase();

  // Event-driven overrides first
  if (['safety_car', 'vsc', 'red_flag', 'damage', 'tyre_wear', 'weather', 'fuel'].includes(cat)) {
    return MOOD_PROFILES.EMERGENCY_CALM;
  }
  if (cat === 'final_lap') {
    return MOOD_PROFILES.FINAL_LAP_HYPE;
  }
  if (['new_pb', 'fastest_lap', 'overtake', 'clean_streak'].includes(cat)) {
    return MOOD_PROFILES.HOTLAP_CELEBRATION;
  }
  if (['coaching_clean_laps', 'penalty', 'track_limits'].includes(cat)) {
    return MOOD_PROFILES.RECOVERY_MOTIVATE;
  }

  if (!snapshot || !snapshot.connected) {
    return MOOD_PROFILES.CRUISE_CONVERSATIONAL;
  }

  const sess = snapshot.session || {};
  const drv = snapshot.driver || {};
  const dmg = snapshot.damage || {};
  const tyres = snapshot.tyres || {};
  const rivals = snapshot.rivals || {};

  // Critical track conditions
  const maxWear = Math.max(
    tyres.fl?.wear || 0,
    tyres.fr?.wear || 0,
    tyres.rl?.wear || 0,
    tyres.rr?.wear || 0
  );
  const maxWingDmg = Math.max(dmg.frontLeftWing || 0, dmg.frontRightWing || 0, dmg.rearWing || 0);
  if (sess.safetyCarStatus === 1 || sess.safetyCarStatus === 2 || drv.fiaFlag === 'Bandera Roja' || maxWingDmg >= 20 || maxWear >= 74) {
    return MOOD_PROFILES.EMERGENCY_CALM;
  }

  // Final lap / last 2 laps of a race
  if (sess.sessionMode === 'race' && drv.totalLaps > 2 && drv.lapsRemaining > 0 && drv.lapsRemaining <= 2) {
    return MOOD_PROFILES.FINAL_LAP_HYPE;
  }

  // Invalid lap or recent penalty
  if (drv.currentLapInvalid) {
    return MOOD_PROFILES.RECOVERY_MOTIVATE;
  }

  // Close wheel-to-wheel battle in race
  if (sess.sessionMode === 'race') {
    const aheadClose = rivals.ahead && rivals.ahead.gapSec > 0 && rivals.ahead.gapSec <= 1.25;
    const behindClose = rivals.behind && rivals.behind.gapSec > 0 && rivals.behind.gapSec <= 1.05;
    if (aheadClose || behindClose) {
      return MOOD_PROFILES.BATTLE_INTENSE;
    }
  }

  // Time trial or hotlap pushing
  if (sess.sessionMode === 'time_trial' || sess.sessionMode === 'qualifying') {
    const coach = snapshot.drivingCoach || {};
    if (coach.cleanLapStreak >= 2 || (snapshot.reality?.bestDeltaVsRealPoleSec !== null && snapshot.reality.bestDeltaVsRealPoleSec <= 1.5)) {
      return MOOD_PROFILES.HOTLAP_CELEBRATION;
    }
    return MOOD_PROFILES.BATTLE_INTENSE;
  }

  return MOOD_PROFILES.CRUISE_CONVERSATIONAL;
}

/**
 * Extracts the first 2-3 normalized words of an engineer reply so we can forbid repeating the same opener.
 */
export function extractOpener(text) {
  const clean = String(text || '')
    .replace(/^[¡!¿?\s"'«»]+/, '')
    .trim();
  if (!clean) return '';
  return clean.split(/\s+/).slice(0, 3).join(' ');
}
