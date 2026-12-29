// Real-World Formula 1 Circuit Reference Telemetry Database (2025 Calendar + F1 25 Reverse Tracks)
// Used for Pre-Race Circuit Study and Live Telemetry vs Reality Comparison

import { formatLapTime } from './constants.js';

export const TYRE_TEMP_WINDOWS = {
  S: { min: 90, ideal: 97, max: 105, name: 'Blandos' },
  M: { min: 92, ideal: 99, max: 107, name: 'Medios' },
  H: { min: 95, ideal: 102, max: 110, name: 'Duros' },
  I: { min: 75, ideal: 84, max: 94, name: 'Intermedios' },
  W: { min: 65, ideal: 75, max: 86, name: 'Lluvia' },
};

export const CIRCUIT_PROFILES = {
  0: {
    id: 0,
    name: 'Melbourne (Albert Park)',
    country: 'Australia',
    lengthM: 5278,
    turns: 14,
    drsZones: 4,
    realPoleMs: 75915, // 1:15.915
    realRacePaceMs: 80800, // 1:20.800
    realFastestLapMs: 79813,
    realSectorSplitsMs: [26900, 17800, 36100],
    realSpeedTrapKmh: 328,
    pitLossGreenSec: 19.5,
    pitLossScSec: 11.5,
    fuelPerLapKg: 1.72,
    tyreStress: { traction: 3, braking: 3, lateral: 3, wearLevel: 'Media', limitingAxle: 'Delantero' },
    typicalWearPerLapPct: { S: 4.5, M: 3.1, H: 2.0 },
    recommendedStrategy: '1 o 2 paradas: Medios → Duros (o Blandos → Duros si hay Safety Car temprano)',
    keyCorners: '4 zonas DRS (adelantamiento fuerte en T1, T3 y T11). Cuidado con graining en delantero izquierdo en la chicane rápida T9-T10 y límites de pista en T10 y T13.',
  },
  2: {
    id: 2,
    name: 'Shanghái',
    country: 'China',
    lengthM: 5451,
    turns: 16,
    drsZones: 2,
    realPoleMs: 93660, // 1:33.660
    realRacePaceMs: 98900, // 1:38.900
    realFastestLapMs: 97810,
    realSectorSplitsMs: [25900, 30200, 42800],
    realSpeedTrapKmh: 336,
    pitLossGreenSec: 23.0,
    pitLossScSec: 13.5,
    fuelPerLapKg: 1.78,
    tyreStress: { traction: 4, braking: 4, lateral: 4, wearLevel: 'Alta', limitingAxle: 'Delantero Izquierdo' },
    typicalWearPerLapPct: { S: 5.4, M: 3.7, H: 2.4 },
    recommendedStrategy: '2 paradas: Medios → Duros → Duros (el delantero izquierdo sufre mucho en T1-T2 y T13)',
    keyCorners: 'T1-T2 y T13 castigan muchísimo el neumático delantero izquierdo. Gran oportunidad de adelantamiento al final de la recta de 1.2 km en la horquilla T14.',
  },
  3: {
    id: 3,
    name: 'Sakhir',
    country: 'Baréin',
    lengthM: 5412,
    turns: 15,
    drsZones: 3,
    realPoleMs: 89179, // 1:29.179
    realRacePaceMs: 95400, // 1:35.400
    realFastestLapMs: 92608,
    realSectorSplitsMs: [30500, 41200, 23700],
    realSpeedTrapKmh: 326,
    pitLossGreenSec: 22.8,
    pitLossScSec: 13.5,
    fuelPerLapKg: 1.75,
    tyreStress: { traction: 5, braking: 4, lateral: 3, wearLevel: 'Muy Alta', limitingAxle: 'Trasero' },
    typicalWearPerLapPct: { S: 6.2, M: 4.1, H: 2.6 },
    recommendedStrategy: '2 paradas obligatorias casi siempre: Blandos → Duros → Duros (undercut potentísimo de 2.5s+)',
    keyCorners: 'Asfalto muy abrasivo y pista limitada por tracción trasera. Bloqueos frecuentes en T10. Undercut muy fuerte; cuidado límites de pista en T4.',
  },
  4: {
    id: 4,
    name: 'Barcelona-Catalunya',
    country: 'España',
    lengthM: 4657,
    turns: 14,
    drsZones: 2,
    realPoleMs: 71383, // 1:11.383
    realRacePaceMs: 78500, // 1:18.500
    realFastestLapMs: 77115,
    realSectorSplitsMs: [23200, 31400, 23900],
    realSpeedTrapKmh: 325,
    pitLossGreenSec: 22.0,
    pitLossScSec: 13.0,
    fuelPerLapKg: 1.54,
    tyreStress: { traction: 3, braking: 3, lateral: 5, wearLevel: 'Muy Alta', limitingAxle: 'Delantero Izquierdo' },
    typicalWearPerLapPct: { S: 5.5, M: 3.6, H: 2.3 },
    recommendedStrategy: '2 paradas: Blandos → Medios → Blandos/Duros (alta carga lateral en T3 y T9)',
    keyCorners: 'Curva 3 y Curva 9 destruyen el delantero izquierdo. Adelantamiento clave en T1 con DRS y rebufo; vigila temperatura interna en el sector 2.',
  },
  5: {
    id: 5,
    name: 'Mónaco',
    country: 'Mónaco',
    lengthM: 3337,
    turns: 19,
    drsZones: 1,
    realPoleMs: 70270, // 1:10.270
    realRacePaceMs: 75200, // 1:15.200
    realFastestLapMs: 74165,
    realSectorSplitsMs: [20100, 35400, 19700],
    realSpeedTrapKmh: 288,
    pitLossGreenSec: 19.2,
    pitLossScSec: 11.5,
    fuelPerLapKg: 1.15,
    tyreStress: { traction: 4, braking: 3, lateral: 1, wearLevel: 'Muy Baja', limitingAxle: 'Trasero' },
    typicalWearPerLapPct: { S: 2.8, M: 1.9, H: 1.2 },
    recommendedStrategy: '1 parada (posición en pista lo es todo): Medios → Duros u overcut en aire limpio',
    keyCorners: 'Adelantar en pista es casi imposible; prioriza cero daños en alerón en Sainte Dévote, Piscina y Rascasse. El overcut con gomas calientes suele ganar posiciones.',
  },
  6: {
    id: 6,
    name: 'Montreal (Gilles Villeneuve)',
    country: 'Canadá',
    lengthM: 4361,
    turns: 14,
    drsZones: 3,
    realPoleMs: 72000, // 1:12.000
    realRacePaceMs: 76500, // 1:16.500
    realFastestLapMs: 74856,
    realSectorSplitsMs: [21500, 24600, 30400],
    realSpeedTrapKmh: 332,
    pitLossGreenSec: 18.5,
    pitLossScSec: 10.5,
    fuelPerLapKg: 1.52,
    tyreStress: { traction: 5, braking: 5, lateral: 2, wearLevel: 'Media', limitingAxle: 'Trasero y Frenos' },
    typicalWearPerLapPct: { S: 4.4, M: 2.9, H: 1.9 },
    recommendedStrategy: '1 o 2 paradas: Medios → Duros (alta probabilidad de Safety Car, pit loss muy corto)',
    keyCorners: 'Circuito de stop-and-go extremo para frenos (vigila temp >950°C). Cuidado con el Muro de los Campeones en T14; adelantamiento fuerte en T10 y T13.',
  },
  7: {
    id: 7,
    name: 'Silverstone',
    country: 'Gran Bretaña',
    lengthM: 5891,
    turns: 18,
    drsZones: 2,
    realPoleMs: 85819, // 1:25.819
    realRacePaceMs: 90200, // 1:30.200
    realFastestLapMs: 88293,
    realSectorSplitsMs: [29200, 36900, 24100],
    realSpeedTrapKmh: 330,
    pitLossGreenSec: 20.5,
    pitLossScSec: 12.0,
    fuelPerLapKg: 1.92,
    tyreStress: { traction: 3, braking: 2, lateral: 5, wearLevel: 'Muy Alta', limitingAxle: 'Delantero Izquierdo' },
    typicalWearPerLapPct: { S: 5.6, M: 3.7, H: 2.3 },
    recommendedStrategy: '1 o 2 paradas: Medios → Duros (atento al clima cambiante británico)',
    keyCorners: 'Copse, Maggotts-Becketts y Stowe generan máxima energía lateral en el delantero izquierdo. Cuidado con límites de pista en T9 y T15.',
  },
  9: {
    id: 9,
    name: 'Hungaroring',
    country: 'Hungría',
    lengthM: 4381,
    turns: 14,
    drsZones: 2,
    realPoleMs: 75227, // 1:15.227
    realRacePaceMs: 81400, // 1:21.400
    realFastestLapMs: 80305,
    realSectorSplitsMs: [28900, 29400, 23100],
    realSpeedTrapKmh: 315,
    pitLossGreenSec: 20.8,
    pitLossScSec: 12.5,
    fuelPerLapKg: 1.45,
    tyreStress: { traction: 4, braking: 3, lateral: 4, wearLevel: 'Alta', limitingAxle: 'Trasero (térmico)' },
    typicalWearPerLapPct: { S: 5.0, M: 3.3, H: 2.1 },
    recommendedStrategy: '2 paradas: Medios → Duros → Medios/Duros (undercut muy eficaz por tráfico)',
    keyCorners: 'Altas temperaturas de pista y curvas enlazadas sin descanso en S2 sobrecalientan los traseros. Adelantamiento casi exclusivo en T1-T2.',
  },
  10: {
    id: 10,
    name: 'Spa-Francorchamps',
    country: 'Bélgica',
    lengthM: 7004,
    turns: 19,
    drsZones: 2,
    realPoleMs: 103159, // 1:43.159
    realRacePaceMs: 107600, // 1:47.600
    realFastestLapMs: 104701,
    realSectorSplitsMs: [31200, 47200, 29200],
    realSpeedTrapKmh: 342,
    pitLossGreenSec: 19.0,
    pitLossScSec: 11.2,
    fuelPerLapKg: 2.25,
    tyreStress: { traction: 3, braking: 3, lateral: 5, wearLevel: 'Alta', limitingAxle: 'Balanceado' },
    typicalWearPerLapPct: { S: 5.8, M: 3.9, H: 2.5 },
    recommendedStrategy: '2 paradas: Medios → Duros → Duros (el undercut en Spa vale ~2s; clima muy impredecible)',
    keyCorners: 'Eau Rouge/Raidillon a fondo y rebufo masivo por Kemmel hasta Les Combes (T5). Pouhon exige carga aerodinámica y castiga neumáticos.',
  },
  11: {
    id: 11,
    name: 'Monza',
    country: 'Italia',
    lengthM: 5793,
    turns: 11,
    drsZones: 2,
    realPoleMs: 79327, // 1:19.327
    realRacePaceMs: 83000, // 1:23.000
    realFastestLapMs: 81432,
    realSectorSplitsMs: [27500, 28200, 27300],
    realSpeedTrapKmh: 352,
    pitLossGreenSec: 24.2,
    pitLossScSec: 14.5,
    fuelPerLapKg: 1.88,
    tyreStress: { traction: 3, braking: 5, lateral: 2, wearLevel: 'Media-Baja', limitingAxle: 'Trasero y Frenos' },
    typicalWearPerLapPct: { S: 4.3, M: 2.8, H: 1.8 },
    recommendedStrategy: '1 parada: Medios → Duros (pit lane larguísimo de 24s, evita parar 2 veces salvo Safety Car)',
    keyCorners: 'Templo de la velocidad (>345 km/h). Frenadas extremas en Variante del Rettifilo (T1) y Roggia (T4). Vigila límites de pista en Ascari y Parabolica.',
  },
  12: {
    id: 12,
    name: 'Marina Bay',
    country: 'Singapur',
    lengthM: 4940,
    turns: 19,
    drsZones: 4,
    realPoleMs: 89525, // 1:29.525
    realRacePaceMs: 96800, // 1:36.800
    realFastestLapMs: 94486,
    realSectorSplitsMs: [28400, 41200, 27200],
    realSpeedTrapKmh: 320,
    pitLossGreenSec: 28.5,
    pitLossScSec: 17.5,
    fuelPerLapKg: 1.66,
    tyreStress: { traction: 5, braking: 5, lateral: 2, wearLevel: 'Media-Alta', limitingAxle: 'Trasero y Frenos' },
    typicalWearPerLapPct: { S: 4.8, M: 3.2, H: 2.0 },
    recommendedStrategy: '1 parada: Medios → Duros (pit loss más largo del calendario ~28.5s; SC casi garantizado)',
    keyCorners: 'Carrera física con frenos al límite y muros pegados. Gestiona tracción trasera saliendo de curvas lentas y ahorra batería para defender en rectas.',
  },
  13: {
    id: 13,
    name: 'Suzuka',
    country: 'Japón',
    lengthM: 5807,
    turns: 18,
    drsZones: 1,
    realPoleMs: 88197, // 1:28.197
    realRacePaceMs: 94500, // 1:34.500
    realFastestLapMs: 93706,
    realSectorSplitsMs: [33800, 42200, 18500],
    realSpeedTrapKmh: 326,
    pitLossGreenSec: 22.5,
    pitLossScSec: 13.5,
    fuelPerLapKg: 1.86,
    tyreStress: { traction: 3, braking: 3, lateral: 5, wearLevel: 'Muy Alta', limitingAxle: 'Delantero Izquierdo' },
    typicalWearPerLapPct: { S: 5.9, M: 3.9, H: 2.4 },
    recommendedStrategy: '2 paradas: Medios → Duros → Duros (o 1 parada cuidando las Esses en S1)',
    keyCorners: 'Sector 1 (Esses T3-T7) es clave para el desgaste del delantero izquierdo. Adelantamientos en la chicane final (T16) y T1; Spoon Curve exige tracción limpia.',
  },
  14: {
    id: 14,
    name: 'Yas Marina',
    country: 'Abu Dabi',
    lengthM: 5281,
    turns: 16,
    drsZones: 2,
    realPoleMs: 82595, // 1:22.595
    realRacePaceMs: 88200, // 1:28.200
    realFastestLapMs: 85637,
    realSectorSplitsMs: [18200, 38100, 31900],
    realSpeedTrapKmh: 332,
    pitLossGreenSec: 21.5,
    pitLossScSec: 13.0,
    fuelPerLapKg: 1.72,
    tyreStress: { traction: 4, braking: 4, lateral: 3, wearLevel: 'Media', limitingAxle: 'Trasero' },
    typicalWearPerLapPct: { S: 4.5, M: 3.0, H: 1.9 },
    recommendedStrategy: '1 o 2 paradas: Medios → Duros (baja la temperatura de pista al caer la noche)',
    keyCorners: 'Adelantamientos en T6 y T9 con doble zona DRS. Sector 3 (zona hotel) sobrecalienta los traseros al final de la vuelta.',
  },
  15: {
    id: 15,
    name: 'COTA (Austin)',
    country: 'Estados Unidos',
    lengthM: 5513,
    turns: 20,
    drsZones: 2,
    realPoleMs: 92330, // 1:32.330
    realRacePaceMs: 98500, // 1:38.500
    realFastestLapMs: 97330,
    realSectorSplitsMs: [26800, 39600, 32100],
    realSpeedTrapKmh: 332,
    pitLossGreenSec: 20.5,
    pitLossScSec: 12.2,
    fuelPerLapKg: 1.80,
    tyreStress: { traction: 4, braking: 4, lateral: 4, wearLevel: 'Alta', limitingAxle: 'Trasero' },
    typicalWearPerLapPct: { S: 5.3, M: 3.5, H: 2.3 },
    recommendedStrategy: '1 o 2 paradas: Medios → Duros (o Medios → Duros → Medios si hace calor)',
    keyCorners: 'Baches y enlazadas T3-T6 exigentes; adelantamiento principal al final de la recta trasera en T12. Atención a límites de pista en T12 y T19.',
  },
  16: {
    id: 16,
    name: 'Interlagos',
    country: 'Brasil',
    lengthM: 4309,
    turns: 15,
    drsZones: 2,
    realPoleMs: 69000, // 1:09.000
    realRacePaceMs: 72600, // 1:12.600
    realFastestLapMs: 71400,
    realSectorSplitsMs: [18900, 36900, 16800],
    realSpeedTrapKmh: 334,
    pitLossGreenSec: 21.0,
    pitLossScSec: 12.5,
    fuelPerLapKg: 1.48,
    tyreStress: { traction: 4, braking: 3, lateral: 4, wearLevel: 'Alta', limitingAxle: 'Trasero y Delantero Der.' },
    typicalWearPerLapPct: { S: 4.8, M: 3.1, H: 2.0 },
    recommendedStrategy: '2 paradas: Blandos/Medios → Medios → Blandos/Duros (muy sensible a lluvia súbita y Safety Car)',
    keyCorners: 'Doble zona DRS (recta principal y Reta Oposta) clave para adelantar en S de Senna (T1) y Descida do Lago (T4). Sector 2 muy técnico donde se cuida la tracción trasera.',
  },
  17: {
    id: 17,
    name: 'Red Bull Ring',
    country: 'Austria',
    lengthM: 4318,
    turns: 10,
    drsZones: 3,
    realPoleMs: 64314, // 1:04.314
    realRacePaceMs: 68800, // 1:08.800
    realFastestLapMs: 67694,
    realSectorSplitsMs: [17300, 30400, 21100],
    realSpeedTrapKmh: 325,
    pitLossGreenSec: 20.5,
    pitLossScSec: 12.0,
    fuelPerLapKg: 1.44,
    tyreStress: { traction: 4, braking: 4, lateral: 3, wearLevel: 'Alta', limitingAxle: 'Trasero' },
    typicalWearPerLapPct: { S: 4.9, M: 3.2, H: 2.1 },
    recommendedStrategy: '2 paradas: Medios → Duros → Medios/Duros (3 zonas DRS generan trenes de DRS)',
    keyCorners: 'EXTREMO cuidado con límites de pista en T9 y T10 (muy fácil recibir 5s de penalización). Grandes frenadas de adelantamiento en T3 y T4.',
  },
  19: {
    id: 19,
    name: 'Hermanos Rodríguez',
    country: 'México',
    lengthM: 4304,
    turns: 17,
    drsZones: 3,
    realPoleMs: 75946, // 1:15.946
    realRacePaceMs: 80400, // 1:20.400
    realFastestLapMs: 78336,
    realSectorSplitsMs: [28500, 31200, 20700],
    realSpeedTrapKmh: 350,
    pitLossGreenSec: 22.0,
    pitLossScSec: 13.0,
    fuelPerLapKg: 1.42,
    tyreStress: { traction: 3, braking: 4, lateral: 2, wearLevel: 'Media-Baja', limitingAxle: 'Frenos y Motor (altitud)' },
    typicalWearPerLapPct: { S: 4.1, M: 2.7, H: 1.7 },
    recommendedStrategy: '1 parada: Medios → Duros (el aire fino a 2,200m reduce refrigeración de motor y frenos)',
    keyCorners: 'Recta enorme de 1.2 km (>345 km/h) con rebufo masivo hacia T1. Vigila temperaturas de motor y frenos en tráfico; el Foro Sol exige buena tracción.',
  },
  20: {
    id: 20,
    name: 'Bakú',
    country: 'Azerbaiyán',
    lengthM: 6003,
    turns: 20,
    drsZones: 2,
    realPoleMs: 101365, // 1:41.365
    realRacePaceMs: 106800, // 1:46.800
    realFastestLapMs: 105255,
    realSectorSplitsMs: [38100, 42900, 25800],
    realSpeedTrapKmh: 348,
    pitLossGreenSec: 20.5,
    pitLossScSec: 12.0,
    fuelPerLapKg: 1.90,
    tyreStress: { traction: 4, braking: 4, lateral: 2, wearLevel: 'Baja', limitingAxle: 'Trasero' },
    typicalWearPerLapPct: { S: 4.0, M: 2.6, H: 1.7 },
    recommendedStrategy: '1 parada: Medios → Duros (altísima probabilidad de Safety Car / Bandera Roja)',
    keyCorners: 'Recta final de 2.2 km con rebufo brutal hasta T1. Sección del Castillo (T8-T12) sin margen de error; cuida el calentamiento delantero en relanzadas.',
  },
  26: {
    id: 26,
    name: 'Zandvoort',
    country: 'Países Bajos',
    lengthM: 4259,
    turns: 14,
    drsZones: 2,
    realPoleMs: 69673, // 1:09.673
    realRacePaceMs: 74900, // 1:14.900
    realFastestLapMs: 73817,
    realSectorSplitsMs: [25100, 26500, 23300],
    realSpeedTrapKmh: 320,
    pitLossGreenSec: 21.0,
    pitLossScSec: 12.5,
    fuelPerLapKg: 1.42,
    tyreStress: { traction: 3, braking: 3, lateral: 5, wearLevel: 'Alta', limitingAxle: 'Delantero Izquierdo' },
    typicalWearPerLapPct: { S: 5.1, M: 3.4, H: 2.2 },
    recommendedStrategy: '1 o 2 paradas: Medios → Duros (pista estrecha, posición en pista muy valiosa)',
    keyCorners: 'Curvas peraltadas T3 y T14 cargan muchísimo los neumáticos. Adelantar es difícil fuera de T1 con DRS desde la curva peraltada.',
  },
  27: {
    id: 27,
    name: 'Imola (Enzo e Dino Ferrari)',
    country: 'Italia',
    lengthM: 4909,
    turns: 19,
    drsZones: 1,
    realPoleMs: 74746, // 1:14.746
    realRacePaceMs: 80500, // 1:20.500
    realFastestLapMs: 78589,
    realSectorSplitsMs: [25400, 28200, 26900],
    realSpeedTrapKmh: 328,
    pitLossGreenSec: 27.5,
    pitLossScSec: 16.5,
    fuelPerLapKg: 1.62,
    tyreStress: { traction: 3, braking: 4, lateral: 3, wearLevel: 'Media', limitingAxle: 'Balanceado' },
    typicalWearPerLapPct: { S: 4.4, M: 2.9, H: 1.8 },
    recommendedStrategy: '1 parada clara: Medios → Duros (pit lane muy largo de 27.5s penaliza mucho parar 2 veces)',
    keyCorners: 'Pista vieja escuela con grava pegada en Acque Minerali y Piratella. Una sola zona DRS; cuida límites de pista en T9 y Variante Alta.',
  },
  29: {
    id: 29,
    name: 'Yeda (Corniche)',
    country: 'Arabia Saudita',
    lengthM: 6174,
    turns: 27,
    drsZones: 3,
    realPoleMs: 87472, // 1:27.472
    realRacePaceMs: 93200, // 1:33.200
    realFastestLapMs: 91632,
    realSectorSplitsMs: [33800, 30200, 29200],
    realSpeedTrapKmh: 342,
    pitLossGreenSec: 20.0,
    pitLossScSec: 11.8,
    fuelPerLapKg: 1.95,
    tyreStress: { traction: 3, braking: 3, lateral: 4, wearLevel: 'Baja-Media', limitingAxle: 'Delantero Izquierdo' },
    typicalWearPerLapPct: { S: 4.0, M: 2.6, H: 1.6 },
    recommendedStrategy: '1 parada: Medios → Duros (atento al juego de detección DRS antes de T27 y alta tasa de SC)',
    keyCorners: 'Urbano ultrarrápido entre muros (>250 km/h de media). Clave estratégica: la detección de DRS en T27 provoca batallas tácticas por la recta principal.',
  },
  30: {
    id: 30,
    name: 'Miami',
    country: 'Estados Unidos',
    lengthM: 5412,
    turns: 19,
    drsZones: 3,
    realPoleMs: 87241, // 1:27.241
    realRacePaceMs: 92400, // 1:32.400
    realFastestLapMs: 90634,
    realSectorSplitsMs: [30500, 35500, 26400],
    realSpeedTrapKmh: 338,
    pitLossGreenSec: 19.5,
    pitLossScSec: 11.5,
    fuelPerLapKg: 1.78,
    tyreStress: { traction: 4, braking: 4, lateral: 3, wearLevel: 'Media', limitingAxle: 'Trasero (calor)' },
    typicalWearPerLapPct: { S: 4.5, M: 2.9, H: 1.8 },
    recommendedStrategy: '1 parada: Medios → Duros (pista muy caliente; los blandos sobrecalientan rápido)',
    keyCorners: 'Tres zonas DRS; mejores adelantamientos en T11 y T17 tras la recta larga. Chicane T14-T15 muy estrecha, evita dañar suelo o alerón.',
  },
  31: {
    id: 31,
    name: 'Las Vegas',
    country: 'Estados Unidos',
    lengthM: 6201,
    turns: 17,
    drsZones: 2,
    realPoleMs: 92312, // 1:32.312
    realRacePaceMs: 97400, // 1:37.400
    realFastestLapMs: 94876,
    realSectorSplitsMs: [28200, 32600, 36600],
    realSpeedTrapKmh: 354,
    pitLossGreenSec: 20.8,
    pitLossScSec: 12.2,
    fuelPerLapKg: 1.98,
    tyreStress: { traction: 3, braking: 5, lateral: 2, wearLevel: 'Media (graining frío)', limitingAxle: 'Delantero (frío)' },
    typicalWearPerLapPct: { S: 4.6, M: 3.1, H: 2.0 },
    recommendedStrategy: '2 paradas: Medios → Duros → Duros (el frío nocturno genera graining en delanteros)',
    keyCorners: 'Recta del Strip de 1.9 km (>350 km/h) con enorme frenada en T14. El mayor reto es mantener temperatura en los neumáticos en la pista fría.',
  },
  32: {
    id: 32,
    name: 'Lusail',
    country: 'Catar',
    lengthM: 5419,
    turns: 16,
    drsZones: 1,
    realPoleMs: 80520, // 1:20.520
    realRacePaceMs: 85600, // 1:25.600
    realFastestLapMs: 82384,
    realSectorSplitsMs: [32100, 29400, 24100],
    realSpeedTrapKmh: 332,
    pitLossGreenSec: 25.5,
    pitLossScSec: 15.0,
    fuelPerLapKg: 1.76,
    tyreStress: { traction: 3, braking: 2, lateral: 5, wearLevel: 'Extrema', limitingAxle: 'Delantero Izquierdo' },
    typicalWearPerLapPct: { S: 6.1, M: 4.2, H: 2.6 },
    recommendedStrategy: '2 paradas: Medios → Duros → Duros (curvas rápidas T12-T14 destrozan el delantero izquierdo)',
    keyCorners: 'Triple derecha rapidísima T12-T14 genera carga extrema sobre el delantero izquierdo. Cuidado con los pianos y límites de pista.',
  },
};

// Reverse tracks introduced in F1 25 reuse base circuit profiles with adapted names
CIRCUIT_PROFILES[39] = { ...CIRCUIT_PROFILES[7], id: 39, name: 'Silverstone Reverso' };
CIRCUIT_PROFILES[40] = { ...CIRCUIT_PROFILES[17], id: 40, name: 'Red Bull Ring Reverso' };
CIRCUIT_PROFILES[41] = { ...CIRCUIT_PROFILES[26], id: 41, name: 'Zandvoort Reverso' };

export function getCircuitProfile(trackId) {
  if (trackId !== null && trackId !== undefined && CIRCUIT_PROFILES[trackId]) {
    return CIRCUIT_PROFILES[trackId];
  }
  return null;
}

export function listAllCircuits() {
  return Object.values(CIRCUIT_PROFILES)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    .map((c) => ({
      id: c.id,
      name: c.name,
      country: c.country,
      lengthM: c.lengthM,
      turns: c.turns,
      drsZones: c.drsZones,
      realPoleFormatted: formatLapTime(c.realPoleMs),
      realRacePaceFormatted: formatLapTime(c.realRacePaceMs),
      realSpeedTrapKmh: c.realSpeedTrapKmh,
      pitLossGreenSec: c.pitLossGreenSec,
      pitLossScSec: c.pitLossScSec,
      wearLevel: c.tyreStress.wearLevel,
      limitingAxle: c.tyreStress.limitingAxle,
      recommendedStrategy: c.recommendedStrategy,
      keyCorners: c.keyCorners,
    }));
}

/**
 * Compact 1-paragraph pre-race circuit study brief (low tokens!) injected into the AI Engineer
 * when studying a circuit or starting a session.
 */
export function buildCompactCircuitBrief(trackId) {
  const c = getCircuitProfile(trackId);
  if (!c) return '';
  return [
    `CIRCUITO ESTUDIADO: ${c.name} (${c.country}, ${c.lengthM}m, ${c.turns} curvas, ${c.drsZones} DRS).`,
    `REF REAL F1: Pole ${formatLapTime(c.realPoleMs)} | Ritmo carrera ${formatLapTime(c.realRacePaceMs)} | Vuelta rápida ${formatLapTime(c.realFastestLapMs)} | Vel punta ${c.realSpeedTrapKmh} km/h.`,
    `BOXES: pérdida ~${c.pitLossGreenSec}s verde / ~${c.pitLossScSec}s SC. Desgaste: ${c.tyreStress.wearLevel} (eje límite: ${c.tyreStress.limitingAxle}).`,
    `ESTRATEGIA REAL: ${c.recommendedStrategy}.`,
    `CLAVES: ${c.keyCorners}`,
  ].join(' ');
}

// ---- Natural Language Spanish/English Voice Detector for Circuit + Session Mode ----
const CIRCUIT_ALIASES = [
  { id: 39, keys: ['silverstone reverso', 'silverstone al reves', 'silverstone reverse'] },
  { id: 40, keys: ['austria reverso', 'red bull ring reverso', 'red bull ring reverse', 'austria al reves'] },
  { id: 41, keys: ['zandvoort reverso', 'zandvoort al reves', 'zandvoort reverse', 'holanda reverso'] },
  { id: 0, keys: ['melbourne', 'albert park', 'australia'] },
  { id: 2, keys: ['shanghai', 'china'] },
  { id: 3, keys: ['sakhir', 'barein', 'bahrain'] },
  { id: 4, keys: ['barcelona', 'catalunya', 'cataluna', 'espana', 'montmelo'] },
  { id: 5, keys: ['monaco', 'montecarlo', 'monte carlo'] },
  { id: 6, keys: ['montreal', 'canada', 'gilles villeneuve'] },
  { id: 7, keys: ['silverstone', 'gran bretana', 'inglaterra', 'reino unido'] },
  { id: 9, keys: ['hungaroring', 'hungria', 'budapest'] },
  { id: 10, keys: ['spa francorchamps', 'francorchamps', 'belgica', 'spa'] },
  { id: 11, keys: ['monza'] },
  { id: 12, keys: ['marina bay', 'singapur', 'singapore'] },
  { id: 13, keys: ['suzuka', 'japon', 'japan'] },
  { id: 14, keys: ['yas marina', 'abu dabi', 'abu dhabi', 'abudabi'] },
  { id: 15, keys: ['cota', 'austin', 'circuit of the americas', 'texas'] },
  { id: 16, keys: ['interlagos', 'brasil', 'brazil', 'sao paulo', 'san pablo'] },
  { id: 17, keys: ['red bull ring', 'spielberg', 'austria'] },
  { id: 19, keys: ['hermanos rodriguez', 'mexico', 'cdmx', 'autodromo'] },
  { id: 20, keys: ['baku', 'azerbaiyan', 'azerbaijan'] },
  { id: 26, keys: ['zandvoort', 'paises bajos', 'holanda'] },
  { id: 27, keys: ['imola', 'emilia romagna', 'enzo e dino'] },
  { id: 29, keys: ['yeda', 'jeddah', 'arabia saudita', 'arabia', 'corniche'] },
  { id: 30, keys: ['miami'] },
  { id: 31, keys: ['las vegas', 'vegas'] },
  { id: 32, keys: ['lusail', 'losail', 'catar', 'qatar'] },
];

const MODE_PATTERNS = [
  {
    mode: 'time_trial',
    label: 'Contrarreloj (Cronometradas)',
    patterns: [
      /\bcontrarreloj\b/,
      /\bcontra\s+reloj\b/,
      /\bcronometrad[ao]s?\b/,
      /\bcrono\b/,
      /\btime\s*trial\b/,
      /\bhot\s*lap\b/,
      /\bvuelta\s+rapida\s+sol[ao]\b/,
    ],
  },
  {
    mode: 'qualifying',
    label: 'Clasificación',
    patterns: [/\bclasificacion\b/, /\bqualy\b/, /\bquali\b/, /\bqualifying\b/, /\bmodo\s+pole\b/],
  },
  {
    mode: 'practice',
    label: 'Prácticas Libres',
    patterns: [/\bpracticas?\b/, /\blibres\b/, /\bentrenamiento\b/, /\bpractice\b/],
  },
  {
    mode: 'race',
    label: 'Grand Prix (Carrera)',
    patterns: [
      /\bgrand\s*prix\b/,
      /\bgran\s+premio\b/,
      /\bg\.?p\.?\b/,
      /\bmodo\s+carrera\b/,
      /\bcarrera\s+sprint\b/,
      /\bsprint\b/,
      /\bmi\s+equipo\b/,
      /\bmy\s+team\b/,
      /\bcorrer\s+(una\s+)?carrera\b/,
      /\bvoy\s+a\s+correr\s+carrera\b/,
      /\ben\s+carrera\b/,
    ],
  },
];

function normalizeVoiceText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Parses a driver's Spanish/English spoken sentence to auto-detect circuit and/or session mode.
 * Example: "Vamos a correr en Monza en modo contrarreloj" -> { trackId: 11, profile, mode: 'time_trial', modeLabel }
 */
export function parseVoiceCircuitAndMode(text) {
  const norm = normalizeVoiceText(text);
  if (!norm) return { trackId: null, profile: null, mode: null, modeLabel: null };

  // Avoid false triggers on casual questions unless intent or explicit circuit/mode name is clear
  let trackId = null;
  for (const entry of CIRCUIT_ALIASES) {
    for (const key of entry.keys) {
      const re = new RegExp(`\\b${escapeRegex(key)}\\b`, 'i');
      if (re.test(norm)) {
        trackId = entry.id;
        break;
      }
    }
    if (trackId !== null) break;
  }

  let mode = null;
  let modeLabel = null;
  for (const m of MODE_PATTERNS) {
    if (m.patterns.some((re) => re.test(norm))) {
      mode = m.mode;
      modeLabel = m.label;
      break;
    }
  }

  // Only treat as an explicit setup/change command if a circuit was named OR user explicitly requested a mode switch
  const hasSetupIntent =
    trackId !== null ||
    /\b(modo|vamos a|voy a|pon|pone|ponme|cambia|cambiar|prepara|estudia|estudiar|arrancamos|empezamos|corremos|jugamos|configura)\b/.test(norm);

  if (!hasSetupIntent) {
    return { trackId: null, profile: null, mode: null, modeLabel: null };
  }

  return {
    trackId,
    profile: trackId !== null ? getCircuitProfile(trackId) : null,
    mode,
    modeLabel,
  };
}

export function getModeCapabilitiesBrief(mode) {
  switch (mode) {
    case 'time_trial':
      return 'OPCIONES ACTIVAS EN CONTRARRELOJ: comparación directa contra la Pole real de F1, análisis de tus 3 sectores, coaching de frenada/trail-braking, suavidad de acelerador, puntaje de manejo y celebración de récords personales. (Alertas de boxes, desgaste, gasolina y Safety Car desactivadas).';
    case 'qualifying':
      return 'OPCIONES ACTIVAS EN CLASIFICACIÓN: ritmo contra Pole real, ventana térmica óptima de gomas, límites de pista, sectores y coaching de vuelta lanzada.';
    case 'practice':
      return 'OPCIONES ACTIVAS EN PRÁCTICAS LIBRES: estudio de ritmo vs F1 real, desgaste por vuelta, suavidad de acelerador, frenadas y preparación de estrategia.';
    case 'race':
    default:
      return 'OPCIONES ACTIVAS EN GRAND PRIX: estrategia completa de boxes, calculadora de undercut/overcut en vivo, clima y lluvia, gestión de neumáticos/combustible/ERS, huecos con rivales, Safety Car, adelantamientos y coaching de manejo.';
  }
}
