// EA Sports F1 25 (and 2026 Season Pack) UDP Telemetry Constants & Spanish Mappings

export const PACKET_IDS = {
  MOTION: 0,
  SESSION: 1,
  LAP_DATA: 2,
  EVENT: 3,
  PARTICIPANTS: 4,
  CAR_SETUPS: 5,
  CAR_TELEMETRY: 6,
  CAR_STATUS: 7,
  FINAL_CLASSIFICATION: 8,
  LOBBY_INFO: 9,
  CAR_DAMAGE: 10,
  SESSION_HISTORY: 11,
  TYRE_SETS: 12,
  MOTION_EX: 13,
  TIME_TRIAL: 14,
  LAP_POSITIONS: 15,
};

// EA Sports F1 wheel array order is always [RL, RR, FL, FR]
export const WHEEL_INDEX = {
  RL: 0,
  RR: 1,
  FL: 2,
  FR: 3,
};

export const WEATHER_LABELS = {
  0: 'Despejado',
  1: 'Nubes ligeras',
  2: 'Nublado',
  3: 'Lluvia ligera',
  4: 'Lluvia intensa',
  5: 'Tormenta',
};

export const SESSION_TYPES = {
  0: 'Desconocida',
  1: 'Libres 1 (FP1)',
  2: 'Libres 2 (FP2)',
  3: 'Libres 3 (FP3)',
  4: 'Libres Cortos',
  5: 'Clasificación 1 (Q1)',
  6: 'Clasificación 2 (Q2)',
  7: 'Clasificación 3 (Q3)',
  8: 'Clasificación Corta',
  9: 'Clasificación a Una Vuelta',
  10: 'Sprint Shootout 1',
  11: 'Sprint Shootout 2',
  12: 'Sprint Shootout 3',
  13: 'Sprint Shootout Corto',
  14: 'Sprint Shootout 1 Vuelta',
  15: 'Carrera',
  16: 'Carrera 2 (Sprint)',
  17: 'Carrera 3',
  18: 'Contrarreloj',
};

export const SAFETY_CAR_STATUS = {
  0: 'Sin Safety Car',
  1: 'Safety Car',
  2: 'Virtual Safety Car (VSC)',
  3: 'Vuelta de Formación',
};

export const FIA_FLAGS = {
  [-1]: 'Ninguna',
  0: 'Ninguna',
  1: 'Bandera Verde',
  2: 'Bandera Azul',
  3: 'Bandera Amarilla',
  4: 'Bandera Roja',
};

export const ERS_DEPLOY_MODES = {
  0: 'Ninguno',
  1: 'Medio',
  2: 'Vuelta Rápida (Hotlap)',
  3: 'Adelantamiento (Overtake)',
};

export const FUEL_MIXES = {
  0: 'Pobre (Lean)',
  1: 'Estándar',
  2: 'Rico (Rich)',
  3: 'Máximo',
};

export const ACTUAL_TYRE_COMPOUNDS = {
  16: { code: 'C5', name: 'C5 (Súper Blando)' },
  17: { code: 'C4', name: 'C4' },
  18: { code: 'C3', name: 'C3' },
  19: { code: 'C2', name: 'C2' },
  20: { code: 'C1', name: 'C1' },
  21: { code: 'C0', name: 'C0' },
  22: { code: 'C6', name: 'C6 (Ultra Blando)' },
  7: { code: 'I', name: 'Intermedios' },
  8: { code: 'W', name: 'Lluvia Extrema (Wet)' },
};

export const VISUAL_TYRE_COMPOUNDS = {
  16: { code: 'S', name: 'Blandos', color: '#e10600' },
  17: { code: 'M', name: 'Medios', color: '#ffd12e' },
  18: { code: 'H', name: 'Duros', color: '#f0f0f0' },
  7: { code: 'I', name: 'Intermedios', color: '#39b54a' },
  8: { code: 'W', name: 'Lluvia (Wet)', color: '#00a0e3' },
  19: { code: 'S', name: 'F2 Súper Blando', color: '#a855f7' },
  20: { code: 'S', name: 'F2 Blando', color: '#e10600' },
  21: { code: 'M', name: 'F2 Medio', color: '#ffd12e' },
  22: { code: 'H', name: 'F2 Duro', color: '#f0f0f0' },
  15: { code: 'W', name: 'F2 Lluvia', color: '#00a0e3' },
};

export const TRACK_NAMES = {
  [-1]: 'Circuito Desconocido',
  0: 'Melbourne (Australia)',
  1: 'Paul Ricard (Francia)',
  2: 'Shanghái (China)',
  3: 'Sakhir (Baréin)',
  4: 'Barcelona-Catalunya (España)',
  5: 'Mónaco',
  6: 'Montreal (Canadá)',
  7: 'Silverstone (Gran Bretaña)',
  8: 'Hockenheim (Alemania)',
  9: 'Hungaroring (Hungría)',
  10: 'Spa-Francorchamps (Bélgica)',
  11: 'Monza (Italia)',
  12: 'Marina Bay (Singapur)',
  13: 'Suzuka (Japón)',
  14: 'Yas Marina (Abu Dabi)',
  15: 'COTA - Austin (EE. UU.)',
  16: 'Interlagos (Brasil)',
  17: 'Red Bull Ring (Austria)',
  18: 'Sochi',
  19: 'Hermanos Rodríguez (México)',
  20: 'Bakú (Azerbaiyán)',
  21: 'Sakhir Corto',
  22: 'Silverstone Corto',
  23: 'Texas Corto',
  24: 'Suzuka Corto',
  25: 'Hanói',
  26: 'Zandvoort (Países Bajos)',
  27: 'Imola (Emilia-Romaña)',
  28: 'Portimão (Portugal)',
  29: 'Yeda (Arabia Saudita)',
  30: 'Miami (EE. UU.)',
  31: 'Las Vegas (EE. UU.)',
  32: 'Lusail (Catar)',
  39: 'Silverstone Reverso',
  40: 'Red Bull Ring Reverso',
  41: 'Zandvoort Reverso',
};

export const TEAM_INFO = {
  0: { name: 'Mercedes', color: '#27f4d2' },
  1: { name: 'Ferrari', color: '#e8002d' },
  2: { name: 'Red Bull Racing', color: '#3671c6' },
  3: { name: 'Williams', color: '#64c4ff' },
  4: { name: 'Aston Martin', color: '#229971' },
  5: { name: 'Alpine', color: '#ff87bc' },
  6: { name: 'Racing Bulls', color: '#6692ff' },
  7: { name: 'Haas', color: '#b6babd' },
  8: { name: 'McLaren', color: '#ff8000' },
  9: { name: 'Kick Sauber', color: '#52e252' },
  41: { name: 'F1 Generic', color: '#94a3b8' },
  104: { name: 'F1 Custom Team', color: '#e10600' },
  143: { name: 'APXGP', color: '#d4af37' },
  154: { name: 'Konnersport', color: '#f97316' },
};

export const MAX_ERS_JOULES = 4_000_000;

export function formatLapTime(ms) {
  if (!ms || ms <= 0 || !Number.isFinite(ms)) return '--:--.---';
  const totalSeconds = ms / 1000;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const millis = Math.round(ms % 1000);
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function formatDelta(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--';
  const sign = seconds >= 0 ? '+' : '-';
  return `${sign}${Math.abs(seconds).toFixed(3)}s`;
}
