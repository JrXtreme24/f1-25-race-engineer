// Binary Little-Endian UDP Telemetry Parser for EA Sports F1 25 (and 2026 Season Pack)
import { PACKET_IDS } from './constants.js';

export const HEADER_SIZE = 29;

/**
 * Determine max grid cars from packetFormat and buffer geometry.
 * Base F1 25 uses 22 cars; 2026 Season Pack uses 24 cars.
 */
function inferCarLayout(bufLength, headerSize, trailingBytes, candidateStrides, packetFormat) {
  const payload = bufLength - headerSize - trailingBytes;
  const preferredCounts = packetFormat >= 2026 ? [24, 22] : [22, 24];

  for (const stride of candidateStrides) {
    for (const count of preferredCounts) {
      if (payload === count * stride) {
        return { count, stride };
      }
    }
  }
  // Fallback: pick count based on format and compute integer stride
  const count = packetFormat >= 2026 ? 24 : 22;
  const stride = Math.floor((bufLength - headerSize - trailingBytes) / count);
  return { count, stride };
}

export function parseHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < HEADER_SIZE) {
    return null;
  }
  return {
    packetFormat: buf.readUInt16LE(0),
    gameYear: buf.readUInt8(2),
    gameMajorVersion: buf.readUInt8(3),
    gameMinorVersion: buf.readUInt8(4),
    packetVersion: buf.readUInt8(5),
    packetId: buf.readUInt8(6),
    sessionUID: buf.readBigUInt64LE(7).toString(),
    sessionTime: buf.readFloatLE(15),
    frameIdentifier: buf.readUInt32LE(19),
    overallFrameIdentifier: buf.readUInt32LE(23),
    playerCarIndex: buf.readUInt8(27),
    secondaryPlayerCarIndex: buf.readUInt8(28),
  };
}

export function parseSessionPacket(buf, header) {
  if (buf.length < 156) return null;

  const weather = buf.readUInt8(29);
  const trackTemperature = buf.readInt8(30);
  const airTemperature = buf.readInt8(31);
  const totalLaps = buf.readUInt8(32);
  const trackLength = buf.readUInt16LE(33);
  const sessionType = buf.readUInt8(35);
  const trackId = buf.readInt8(36);
  const formula = buf.readUInt8(37);
  const sessionTimeLeft = buf.readUInt16LE(38);
  const sessionDuration = buf.readUInt16LE(40);
  const pitSpeedLimit = buf.readUInt8(42);
  const gamePaused = buf.readUInt8(43) === 1;
  const isSpectating = buf.readUInt8(44) === 1;
  const spectatedCarIndex = buf.readUInt8(45);
  const numMarshalZones = Math.min(buf.readUInt8(47), 21);

  const marshalZones = [];
  let offset = 48;
  for (let i = 0; i < 21; i++) {
    const zoneStart = buf.readFloatLE(offset);
    const zoneFlag = buf.readInt8(offset + 4);
    if (i < numMarshalZones) {
      marshalZones.push({ zoneStart, zoneFlag });
    }
    offset += 5;
  }
  // offset is now 153
  const safetyCarStatus = buf.readUInt8(153);
  const networkGame = buf.readUInt8(154) === 1;
  const numWeatherForecastSamples = Math.min(buf.readUInt8(155), 64);

  const weatherForecastSamples = [];
  offset = 156;
  const maxSamples = Math.min(64, Math.floor((buf.length - offset) / 8));
  for (let i = 0; i < maxSamples; i++) {
    if (i < numWeatherForecastSamples) {
      weatherForecastSamples.push({
        sessionType: buf.readUInt8(offset),
        timeOffset: buf.readUInt8(offset + 1), // minutes ahead
        weather: buf.readUInt8(offset + 2),
        trackTemperature: buf.readInt8(offset + 3),
        trackTemperatureChange: buf.readInt8(offset + 4),
        airTemperature: buf.readInt8(offset + 5),
        airTemperatureChange: buf.readInt8(offset + 6),
        rainPercentage: buf.readUInt8(offset + 7),
      });
    }
    offset += 8;
  }

  // Offset after 64 samples = 156 + 512 = 668
  let forecastAccuracy = 0;
  let aiDifficulty = 0;
  let pitStopWindowIdealLap = 0;
  let pitStopWindowLatestLap = 0;
  let pitStopRejoinPosition = 0;

  if (buf.length >= 685) {
    forecastAccuracy = buf.readUInt8(668);
    aiDifficulty = buf.readUInt8(669);
    // 670..681: seasonLinkId(4), weekendLinkId(4), sessionLinkId(4)
    pitStopWindowIdealLap = buf.readUInt8(682);
    pitStopWindowLatestLap = buf.readUInt8(683);
    pitStopRejoinPosition = buf.readUInt8(684);
  }

  return {
    header,
    weather,
    trackTemperature,
    airTemperature,
    totalLaps,
    trackLength,
    sessionType,
    trackId,
    formula,
    sessionTimeLeft,
    sessionDuration,
    pitSpeedLimit,
    gamePaused,
    isSpectating,
    spectatedCarIndex,
    marshalZones,
    safetyCarStatus,
    networkGame,
    weatherForecastSamples,
    forecastAccuracy,
    aiDifficulty,
    pitStopWindowIdealLap,
    pitStopWindowLatestLap,
    pitStopRejoinPosition,
  };
}

export function parseLapDataPacket(buf, header) {
  // F1 25 LapData = 57 bytes per car, +2 trailing bytes (timeTrialPBCarIdx, timeTrialRivalCarIdx)
  const { count, stride } = inferCarLayout(buf.length, HEADER_SIZE, 2, [57, 56], header.packetFormat);
  if (stride < 55) return null;

  const lapData = [];
  for (let i = 0; i < count; i++) {
    const base = HEADER_SIZE + i * stride;
    if (base + 55 > buf.length) break;

    const lastLapTimeInMS = buf.readUInt32LE(base + 0);
    const currentLapTimeInMS = buf.readUInt32LE(base + 4);
    const sector1TimeMSPart = buf.readUInt16LE(base + 8);
    const sector1TimeMinutesPart = buf.readUInt8(base + 10);
    const sector2TimeMSPart = buf.readUInt16LE(base + 11);
    const sector2TimeMinutesPart = buf.readUInt8(base + 13);

    let deltaToCarInFrontMS = 0;
    let deltaToRaceLeaderMS = 0;
    let dOff = 14;

    if (stride >= 57) {
      // Standard F1 24/25 layout with separate MS + Minutes parts
      const frontMS = buf.readUInt16LE(base + 14);
      const frontMin = buf.readUInt8(base + 16);
      const leaderMS = buf.readUInt16LE(base + 17);
      const leaderMin = buf.readUInt8(base + 19);
      deltaToCarInFrontMS = frontMin * 60000 + frontMS;
      deltaToRaceLeaderMS = leaderMin * 60000 + leaderMS;
      dOff = 20;
    } else {
      deltaToCarInFrontMS = buf.readUInt16LE(base + 14);
      deltaToRaceLeaderMS = buf.readUInt16LE(base + 16);
      dOff = 18;
    }

    const lapDistance = buf.readFloatLE(base + dOff);
    const totalDistance = buf.readFloatLE(base + dOff + 4);
    const safetyCarDelta = buf.readFloatLE(base + dOff + 8);
    const carPosition = buf.readUInt8(base + dOff + 12);
    const currentLapNum = buf.readUInt8(base + dOff + 13);
    const pitStatus = buf.readUInt8(base + dOff + 14);
    const numPitStops = buf.readUInt8(base + dOff + 15);
    const sector = buf.readUInt8(base + dOff + 16);
    const currentLapInvalid = buf.readUInt8(base + dOff + 17) === 1;
    const penalties = buf.readUInt8(base + dOff + 18);
    const totalWarnings = buf.readUInt8(base + dOff + 19);
    const cornerCuttingWarnings = buf.readUInt8(base + dOff + 20);
    const numUnservedDriveThroughPens = buf.readUInt8(base + dOff + 21);
    const numUnservedStopGoPens = buf.readUInt8(base + dOff + 22);
    const gridPosition = buf.readUInt8(base + dOff + 23);
    const driverStatus = buf.readUInt8(base + dOff + 24);
    const resultStatus = buf.readUInt8(base + dOff + 25);
    const pitLaneTimerActive = buf.readUInt8(base + dOff + 26) === 1;
    const pitLaneTimeInLaneInMS = buf.readUInt16LE(base + dOff + 27);
    const pitStopTimerInMS = buf.readUInt16LE(base + dOff + 29);
    const pitStopShouldServePen = buf.readUInt8(base + dOff + 31) === 1;
    const speedTrapFastestSpeed = base + dOff + 36 <= buf.length ? buf.readFloatLE(base + dOff + 32) : 0;
    const speedTrapFastestLap = base + dOff + 37 <= buf.length ? buf.readUInt8(base + dOff + 36) : 255;

    lapData.push({
      carIndex: i,
      lastLapTimeInMS,
      currentLapTimeInMS,
      sector1TimeMS: sector1TimeMinutesPart * 60000 + sector1TimeMSPart,
      sector2TimeMS: sector2TimeMinutesPart * 60000 + sector2TimeMSPart,
      deltaToCarInFrontMS,
      deltaToRaceLeaderMS,
      lapDistance,
      totalDistance,
      safetyCarDelta,
      carPosition,
      currentLapNum,
      pitStatus,
      numPitStops,
      sector,
      currentLapInvalid,
      penalties,
      totalWarnings,
      cornerCuttingWarnings,
      numUnservedDriveThroughPens,
      numUnservedStopGoPens,
      gridPosition,
      driverStatus,
      resultStatus,
      pitLaneTimerActive,
      pitLaneTimeInLaneInMS,
      pitStopTimerInMS,
      pitStopShouldServePen,
      speedTrapFastestSpeed,
      speedTrapFastestLap,
    });
  }

  return { header, lapData };
}

export function parseEventPacket(buf, header) {
  if (buf.length < HEADER_SIZE + 4) return null;
  const code = buf.toString('ascii', HEADER_SIZE, HEADER_SIZE + 4);
  const detailsOffset = HEADER_SIZE + 4;
  const details = {};

  switch (code) {
    case 'FTLP':
      if (buf.length >= detailsOffset + 5) {
        details.vehicleIdx = buf.readUInt8(detailsOffset);
        details.lapTime = buf.readFloatLE(detailsOffset + 1);
      }
      break;
    case 'RTMT':
      if (buf.length >= detailsOffset + 1) {
        details.vehicleIdx = buf.readUInt8(detailsOffset);
        if (buf.length >= detailsOffset + 2) {
          details.reason = buf.readUInt8(detailsOffset + 1);
        }
      }
      break;
    case 'PENA':
      if (buf.length >= detailsOffset + 7) {
        details.penaltyType = buf.readUInt8(detailsOffset);
        details.infringementType = buf.readUInt8(detailsOffset + 1);
        details.vehicleIdx = buf.readUInt8(detailsOffset + 2);
        details.otherVehicleIdx = buf.readUInt8(detailsOffset + 3);
        details.time = buf.readUInt8(detailsOffset + 4);
        details.lapNum = buf.readUInt8(detailsOffset + 5);
        details.placesGained = buf.readUInt8(detailsOffset + 6);
      }
      break;
    case 'OVTK':
      if (buf.length >= detailsOffset + 2) {
        details.overtakingVehicleIdx = buf.readUInt8(detailsOffset);
        details.beingOvertakenVehicleIdx = buf.readUInt8(detailsOffset + 1);
      }
      break;
    case 'SCAR':
      if (buf.length >= detailsOffset + 2) {
        details.safetyCarType = buf.readUInt8(detailsOffset); // 0=none, 1=full, 2=vsc, 3=formation
        details.eventType = buf.readUInt8(detailsOffset + 1); // 0=deployed, 1=returning, 2=returned, 3=resume
      }
      break;
    case 'DRSD':
      if (buf.length >= detailsOffset + 1) {
        details.reason = buf.readUInt8(detailsOffset);
      }
      break;
    case 'TMPT':
    case 'RCWN':
    case 'DTSV':
    case 'SGSV':
      if (buf.length >= detailsOffset + 1) {
        details.vehicleIdx = buf.readUInt8(detailsOffset);
      }
      break;
    default:
      break;
  }

  return { header, eventCode: code, details };
}

export function parseParticipantsPacket(buf, header) {
  if (buf.length < HEADER_SIZE + 1) return null;
  const numActiveCars = buf.readUInt8(HEADER_SIZE);
  // F1 25 2026 Season Pack: 24 cars * 60 bytes = 1470 bytes total (driverId/networkId/teamId are uint16, name[32] at +10)
  // F1 25 base (2025):      22 cars * 57 bytes = 1284 bytes total (driverId/networkId/teamId are uint8,  name[32] at +7)
  const { count, stride } = inferCarLayout(buf.length, HEADER_SIZE + 1, 0, [60, 57, 56, 44], header.packetFormat);
  if (stride < 40) return null;

  const is2026Layout = header.packetFormat >= 2026 || (stride === 60 && count === 24);
  const participants = [];
  for (let i = 0; i < count; i++) {
    const base = HEADER_SIZE + 1 + i * stride;
    if (base + 42 > buf.length) break;

    let aiControlled, driverId, networkId, teamId, myTeam, raceNumber, nationality, nameOffset;
    if (is2026Layout) {
      aiControlled = buf.readUInt8(base + 0) === 1;
      driverId = buf.readUInt16LE(base + 1);
      networkId = buf.readUInt16LE(base + 3);
      teamId = buf.readUInt16LE(base + 5);
      myTeam = buf.readUInt8(base + 7) === 1;
      raceNumber = buf.readUInt8(base + 8);
      nationality = buf.readUInt8(base + 9);
      nameOffset = 10;
    } else {
      aiControlled = buf.readUInt8(base + 0) === 1;
      driverId = buf.readUInt8(base + 1);
      networkId = buf.readUInt8(base + 2);
      teamId = buf.readUInt8(base + 3);
      myTeam = buf.readUInt8(base + 4) === 1;
      raceNumber = buf.readUInt8(base + 5);
      nationality = buf.readUInt8(base + 6);
      nameOffset = 7;
    }

    const rawName = buf.toString('utf8', base + nameOffset, base + nameOffset + 32);
    const nullIdx = rawName.indexOf('\0');
    const name = (nullIdx >= 0 ? rawName.slice(0, nullIdx) : rawName).trim();

    participants.push({
      carIndex: i,
      aiControlled,
      driverId,
      networkId,
      teamId,
      myTeam,
      raceNumber,
      nationality,
      name: name || `Piloto #${raceNumber || i + 1}`,
    });
  }

  return { header, numActiveCars, participants };
}

export function parseCarTelemetryPacket(buf, header) {
  // F1 25 2026 Season Pack: 24 cars * 59 bytes + 3 trailing = 1448 bytes (engineTemperature is uint8 at +38)
  // F1 25 base (2025):      22 cars * 60 bytes + 3 trailing = 1352 bytes (engineTemperature is uint16 at +38)
  const { count, stride } = inferCarLayout(buf.length, HEADER_SIZE, 3, [59, 60], header.packetFormat);
  if (stride < 59) return null;

  const isCompactEngineTemp = stride === 59 || (header.packetFormat >= 2026 && buf.length === 1448);
  const carTelemetryData = [];
  for (let i = 0; i < count; i++) {
    const base = HEADER_SIZE + i * stride;
    if (base + stride > buf.length) break;

    const engineTemperature = isCompactEngineTemp
      ? buf.readUInt8(base + 38)
      : buf.readUInt16LE(base + 38);
    const pressOff = isCompactEngineTemp ? 39 : 40;
    const surfOff = isCompactEngineTemp ? 55 : 56;

    carTelemetryData.push({
      carIndex: i,
      speed: buf.readUInt16LE(base + 0),
      throttle: buf.readFloatLE(base + 2),
      steer: buf.readFloatLE(base + 6),
      brake: buf.readFloatLE(base + 10),
      clutch: buf.readUInt8(base + 14),
      gear: buf.readInt8(base + 15),
      engineRPM: buf.readUInt16LE(base + 16),
      drs: buf.readUInt8(base + 18) === 1,
      revLightsPercent: buf.readUInt8(base + 19),
      revLightsBitValue: buf.readUInt16LE(base + 20),
      // Order is [RL, RR, FL, FR]
      brakesTemperature: [
        buf.readUInt16LE(base + 22),
        buf.readUInt16LE(base + 24),
        buf.readUInt16LE(base + 26),
        buf.readUInt16LE(base + 28),
      ],
      tyresSurfaceTemperature: [
        buf.readUInt8(base + 30),
        buf.readUInt8(base + 31),
        buf.readUInt8(base + 32),
        buf.readUInt8(base + 33),
      ],
      tyresInnerTemperature: [
        buf.readUInt8(base + 34),
        buf.readUInt8(base + 35),
        buf.readUInt8(base + 36),
        buf.readUInt8(base + 37),
      ],
      engineTemperature,
      tyresPressure: [
        buf.readFloatLE(base + pressOff),
        buf.readFloatLE(base + pressOff + 4),
        buf.readFloatLE(base + pressOff + 8),
        buf.readFloatLE(base + pressOff + 12),
      ],
      surfaceType: [
        buf.readUInt8(base + surfOff),
        buf.readUInt8(base + surfOff + 1),
        buf.readUInt8(base + surfOff + 2),
        buf.readUInt8(base + surfOff + 3),
      ],
    });
  }

  const trailerBase = HEADER_SIZE + count * stride;
  const suggestedGear = trailerBase + 2 < buf.length ? buf.readInt8(trailerBase + 2) : 0;

  return { header, carTelemetryData, suggestedGear };
}

export function parseCarStatusPacket(buf, header) {
  // F1 25 CarStatusData = 55 bytes (2026 pack = 59 bytes)
  const { count, stride } = inferCarLayout(buf.length, HEADER_SIZE, 0, [55, 59, 56], header.packetFormat);
  if (stride < 55) return null;

  const carStatusData = [];
  for (let i = 0; i < count; i++) {
    const base = HEADER_SIZE + i * stride;
    if (base + 55 > buf.length) break;

    carStatusData.push({
      carIndex: i,
      tractionControl: buf.readUInt8(base + 0),
      antiLockBrakes: buf.readUInt8(base + 1) === 1,
      fuelMix: buf.readUInt8(base + 2),
      frontBrakeBias: buf.readUInt8(base + 3),
      pitLimiterStatus: buf.readUInt8(base + 4) === 1,
      fuelInTank: buf.readFloatLE(base + 5),
      fuelCapacity: buf.readFloatLE(base + 9),
      fuelRemainingLaps: buf.readFloatLE(base + 13),
      maxRPM: buf.readUInt16LE(base + 17),
      idleRPM: buf.readUInt16LE(base + 19),
      maxGears: buf.readUInt8(base + 21),
      drsAllowed: buf.readUInt8(base + 22) === 1,
      drsActivationDistance: buf.readUInt16LE(base + 23),
      actualTyreCompound: buf.readUInt8(base + 25),
      visualTyreCompound: buf.readUInt8(base + 26),
      tyresAgeLaps: buf.readUInt8(base + 27),
      vehicleFiaFlags: buf.readInt8(base + 28),
      enginePowerICE: buf.readFloatLE(base + 29),
      enginePowerMGUK: buf.readFloatLE(base + 33),
      ersStoreEnergy: buf.readFloatLE(base + 37),
      ersDeployMode: buf.readUInt8(base + 41),
      ersHarvestedThisLapMGUK: buf.readFloatLE(base + 42),
      ersHarvestedThisLapMGUH: buf.readFloatLE(base + 46),
      ersDeployedThisLap: buf.readFloatLE(base + 50),
      networkPaused: buf.readUInt8(base + 54) === 1,
    });
  }

  return { header, carStatusData };
}

export function parseCarDamagePacket(buf, header) {
  // F1 25 CarDamageData = 46 bytes (adds tyreBlisters[4] at offset +24 before frontLeftWingDamage)
  // Legacy F1 24 = 42 bytes (without tyreBlisters)
  const { count, stride } = inferCarLayout(buf.length, HEADER_SIZE, 0, [46, 42], header.packetFormat);
  if (stride < 42) return null;

  const hasBlisters = stride >= 46;
  const carDamageData = [];

  for (let i = 0; i < count; i++) {
    const base = HEADER_SIZE + i * stride;
    if (base + stride > buf.length) break;

    const tyresWear = [
      buf.readFloatLE(base + 0),
      buf.readFloatLE(base + 4),
      buf.readFloatLE(base + 8),
      buf.readFloatLE(base + 12),
    ];
    const tyresDamage = [
      buf.readUInt8(base + 16),
      buf.readUInt8(base + 17),
      buf.readUInt8(base + 18),
      buf.readUInt8(base + 19),
    ];
    const brakesDamage = [
      buf.readUInt8(base + 20),
      buf.readUInt8(base + 21),
      buf.readUInt8(base + 22),
      buf.readUInt8(base + 23),
    ];

    let tyreBlisters = [0, 0, 0, 0];
    let wOff = 24;
    if (hasBlisters) {
      tyreBlisters = [
        buf.readUInt8(base + 24),
        buf.readUInt8(base + 25),
        buf.readUInt8(base + 26),
        buf.readUInt8(base + 27),
      ];
      wOff = 28;
    }

    carDamageData.push({
      carIndex: i,
      tyresWear,
      tyresDamage,
      brakesDamage,
      tyreBlisters,
      frontLeftWingDamage: buf.readUInt8(base + wOff + 0),
      frontRightWingDamage: buf.readUInt8(base + wOff + 1),
      rearWingDamage: buf.readUInt8(base + wOff + 2),
      floorDamage: buf.readUInt8(base + wOff + 3),
      diffuserDamage: buf.readUInt8(base + wOff + 4),
      sidepodDamage: buf.readUInt8(base + wOff + 5),
      drsFault: buf.readUInt8(base + wOff + 6) === 1,
      ersFault: buf.readUInt8(base + wOff + 7) === 1,
      gearBoxDamage: buf.readUInt8(base + wOff + 8),
      engineDamage: buf.readUInt8(base + wOff + 9),
      engineMGUHWear: buf.readUInt8(base + wOff + 10),
      engineESWear: buf.readUInt8(base + wOff + 11),
      engineCEWear: buf.readUInt8(base + wOff + 12),
      engineICEWear: buf.readUInt8(base + wOff + 13),
      engineMGUKWear: buf.readUInt8(base + wOff + 14),
      engineTCWear: buf.readUInt8(base + wOff + 15),
      engineBlown: buf.readUInt8(base + wOff + 16) === 1,
      engineSeized: buf.readUInt8(base + wOff + 17) === 1,
    });
  }

  return { header, carDamageData };
}

export function parsePacket(buf) {
  const header = parseHeader(buf);
  if (!header) return null;

  switch (header.packetId) {
    case PACKET_IDS.SESSION:
      return { type: 'session', data: parseSessionPacket(buf, header) };
    case PACKET_IDS.LAP_DATA:
      return { type: 'lapData', data: parseLapDataPacket(buf, header) };
    case PACKET_IDS.EVENT:
      return { type: 'event', data: parseEventPacket(buf, header) };
    case PACKET_IDS.PARTICIPANTS:
      return { type: 'participants', data: parseParticipantsPacket(buf, header) };
    case PACKET_IDS.CAR_TELEMETRY:
      return { type: 'carTelemetry', data: parseCarTelemetryPacket(buf, header) };
    case PACKET_IDS.CAR_STATUS:
      return { type: 'carStatus', data: parseCarStatusPacket(buf, header) };
    case PACKET_IDS.CAR_DAMAGE:
      return { type: 'carDamage', data: parseCarDamagePacket(buf, header) };
    default:
      return { type: 'other', header };
  }
}
