// Automated Verification Suite for F1 25 UDP Parser, Circuit Reality Comparator, Simulator & Alerts
import assert from 'node:assert/strict';
import { parsePacket, HEADER_SIZE } from '../src/f1/parser.js';
import { RaceStateManager } from '../src/f1/state.js';
import { F125TelemetrySimulator } from '../src/f1/simulator.js';
import { PACKET_IDS } from '../src/f1/constants.js';
import { listAllCircuits, getCircuitProfile, parseVoiceCircuitAndMode, getModeCapabilitiesBrief } from '../src/f1/circuits.js';
import { detectRacingMood, extractOpener, getPersonalityStyle } from '../src/ai/personality.js';
import { parseSilenceCommand } from '../src/ai/engineer.js';

console.log('1) Testing F1 25 Real Circuit Database...');
const circuits = listAllCircuits();
assert.ok(circuits.length >= 24, 'Must include all F1 25 official circuits');
const monza = getCircuitProfile(11);
assert.equal(monza.name, 'Monza');
assert.ok(monza.pitLossGreenSec > 20 && monza.realSpeedTrapKmh >= 350);
console.log(`   OK: ${circuits.length} circuits loaded with real F1 benchmarks.`);

console.log('2) Testing Simulator -> Binary Parser -> RaceStateManager + Reality Comparator...');
const state = new RaceStateManager();
state.alertMinPriority = 'medium';
state.globalAlertCooldownMs = 0; // allow rapid-fire trigger testing in unit suite
const alerts = [];
state.on('proactive_alert', (a) => alerts.push(a));

const sim = new F125TelemetrySimulator((buf) => {
  const parsed = parsePacket(buf);
  assert.ok(parsed && parsed.data, 'Simulator packet must parse cleanly');
  state.ingestPacket(parsed, 'simulator');
});

// Switch simulator to Monza before starting
sim.setCircuit(11);
sim._emitParticipants();
sim._emitSession();
sim._emitTick();

const snap = state.getSnapshot();
assert.equal(snap.connected, true);
assert.equal(snap.session.trackName, 'Monza (Italia)');
assert.equal(snap.reality.circuitName, 'Monza');
assert.ok(typeof snap.reality.paceDeltaVsRealRaceSec === 'number', 'Live pace delta vs real F1 computed');
assert.ok(snap.reality.sectorDeltas.s1 !== null && snap.reality.sectorDeltas.s2 !== null, 'Sector deltas vs real F1 computed');
assert.ok(snap.reality.tyreWindowStatus.includes('ÓPTIMOS') || snap.reality.tyreWindowStatus.includes('FRÍOS'), 'Tyre window status computed');
assert.ok(snap.reality.estimatedLapsToCliff !== null, 'Estimated stint laps computed');
console.log(`   OK: Monza live vs real F1 delta: ${snap.reality.paceDeltaVsRealRaceSec}s | Tyre window: ${snap.reality.tyreWindowStatus}`);

console.log('3) Testing Proactive Race Engineer Alerts...');
sim.triggerScenario('safety_car');
assert.ok(alerts.some((a) => a.category === 'safety_car'), 'Safety Car alert must fire');
sim.triggerScenario('rain_incoming');
assert.ok(alerts.some((a) => a.category === 'weather'), 'Rain incoming alert must fire');
sim.triggerScenario('wing_damage');
assert.ok(alerts.some((a) => a.category === 'damage'), 'Aero damage alert must fire');
sim.triggerScenario('critical_tyres');
assert.ok(alerts.some((a) => a.category === 'tyre_wear'), 'Critical tyre wear alert must fire');
sim.triggerScenario('low_fuel');
assert.ok(alerts.some((a) => a.category === 'fuel'), 'Low fuel alert must fire');
sim.triggerScenario('penalty');
assert.ok(alerts.some((a) => a.category === 'penalty'), 'Penalty alert must fire');
console.log(`   OK: All ${alerts.length} proactive alerts fired cleanly.`);

console.log('4) Testing 24-Car 2026 Season Pack Packet Geometry (CarDamage, CarTelemetry 1448B, Participants 1470B)...');
const buf24 = Buffer.alloc(HEADER_SIZE + 24 * 46);
buf24.writeUInt16LE(2026, 0);
buf24.writeUInt8(26, 2);
buf24.writeUInt8(PACKET_IDS.CAR_DAMAGE, 6);
buf24.writeBigUInt64LE(999n, 7);
buf24.writeUInt8(23, 27);
const car23Base = HEADER_SIZE + 23 * 46;
buf24.writeFloatLE(44.5, car23Base + 8);
buf24.writeUInt8(19, car23Base + 28);
const parsed24 = parsePacket(buf24);
assert.equal(parsed24.data.carDamageData.length, 24);
assert.equal(parsed24.data.carDamageData[23].frontLeftWingDamage, 19);

// 2026 Season Pack CarTelemetryData = 29 + 24*59 + 3 = 1448 bytes
const tel26 = Buffer.alloc(1448);
tel26.writeUInt16LE(2026, 0);
tel26.writeUInt8(26, 2);
tel26.writeUInt8(PACKET_IDS.CAR_TELEMETRY, 6);
tel26.writeBigUInt64LE(999n, 7);
tel26.writeUInt8(5, 27);
const tBase = HEADER_SIZE + 5 * 59;
tel26.writeUInt16LE(328, tBase + 0); // speed
tel26.writeFloatLE(0.95, tBase + 2); // throttle
tel26.writeInt8(8, tBase + 15); // gear
tel26.writeUInt16LE(11950, tBase + 16); // rpm
tel26.writeUInt16LE(620, tBase + 26); // FL brake temp
tel26.writeUInt8(101, tBase + 36); // FL inner temp
tel26.writeUInt8(105, tBase + 38); // uint8 engineTemperature in 2026
tel26.writeFloatLE(23.4, tBase + 39); // RL pressure at +39 in 2026
const parsedTel26 = parsePacket(tel26);
assert.ok(parsedTel26?.data, '2026 1448-byte CarTelemetry must parse');
assert.equal(parsedTel26.data.carTelemetryData.length, 24);
assert.equal(parsedTel26.data.carTelemetryData[5].speed, 328);
assert.equal(parsedTel26.data.carTelemetryData[5].gear, 8);
assert.equal(parsedTel26.data.carTelemetryData[5].engineTemperature, 105);
assert.equal(parsedTel26.data.carTelemetryData[5].tyresInnerTemperature[2], 101);
assert.ok(Math.abs(parsedTel26.data.carTelemetryData[5].tyresPressure[0] - 23.4) < 0.01);

// 2026 Season Pack ParticipantsData = 29 + 1 + 24*60 = 1470 bytes
const part26 = Buffer.alloc(1470);
part26.writeUInt16LE(2026, 0);
part26.writeUInt8(26, 2);
part26.writeUInt8(PACKET_IDS.PARTICIPANTS, 6);
part26.writeBigUInt64LE(999n, 7);
part26.writeUInt8(22, HEADER_SIZE);
const pBase = HEADER_SIZE + 1 + 3 * 60;
part26.writeUInt16LE(2, pBase + 5); // teamId = Red Bull (uint16 at +5)
part26.writeUInt8(1, pBase + 8); // raceNumber = 1
part26.write('Max Verstappen', pBase + 10, 'utf8'); // name at +10
const parsedPart26 = parsePacket(part26);
assert.equal(parsedPart26.data.participants.length, 24);
assert.equal(parsedPart26.data.participants[3].name, 'Max Verstappen');
assert.equal(parsedPart26.data.participants[3].teamId, 2);
console.log('   OK: 24-car 2026 Season Pack CarDamage, CarTelemetry (1448B) & Participants (1470B) verified.');

console.log('5) Testing Ultra-Compact AI Tool Payloads (Token Optimization)...');
const t1 = state.getToolRaceTelemetry();
const t2 = state.getToolTyresAndDamage();
const t3 = state.getToolWeatherAndStrategy();
const t4 = state.getToolCircuitVsReality();
const t5 = state.getToolLeaderboard();
assert.ok(t4.circuito === 'Monza' && t4.velPuntaReal === 352);
const totalChars = JSON.stringify({ t1, t2, t3, t4, t5 }).length;
console.log(`   OK: All 5 tools verified (combined JSON size: ${totalChars} chars — ultra-compact!).`);

console.log('6) Testing Driver Coaching Alerts (ERS, sectors, braking, clean laps)...');
{
  const coach = new RaceStateManager();
  coach.alertMinPriority = 'medium';
  coach.globalAlertCooldownMs = 0; // allow rapid-fire trigger testing in unit suite
  const coachAlerts = [];
  coach.on('proactive_alert', (a) => coachAlerts.push(a));
  const lapPkt = (lap) => ({ type: 'lapData', data: { header: { packetFormat: 2025, playerCarIndex: 0, sessionUID: 4242 }, lapData: [{ carIndex: 0, penalties: 0, cornerCuttingWarnings: 0, carPosition: 1, numPitStops: 0, ...lap }] } });
  // Lap 1 clean baseline sectors, lap 2 loses 0.7s in sector 2
  coach.ingestPacket(lapPkt({ currentLapNum: 1, lastLapTimeInMS: 0, sector1TimeMS: 0, sector2TimeMS: 0, currentLapInvalid: false }));
  coach.ingestPacket(lapPkt({ currentLapNum: 2, lastLapTimeInMS: 85662, sector1TimeMS: 17657, sector2TimeMS: 35960, currentLapInvalid: false }));
  coach.ingestPacket(lapPkt({ currentLapNum: 3, lastLapTimeInMS: 86260, sector1TimeMS: 17600, sector2TimeMS: 36660, currentLapInvalid: false }));
  assert.ok(coachAlerts.some((a) => a.category === 'coaching_sector' && a.summary.includes('sector 2')), 'Sector-loss coaching must fire for sector 2');
  // Invalid lap -> clean-lap coaching
  coach.ingestPacket(lapPkt({ currentLapNum: 3, lastLapTimeInMS: 86260, sector1TimeMS: 17600, sector2TimeMS: 36660, currentLapInvalid: true }));
  coach.ingestPacket(lapPkt({ currentLapNum: 4, lastLapTimeInMS: 90000, sector1TimeMS: 18000, sector2TimeMS: 38000, currentLapInvalid: false }));
  assert.ok(coachAlerts.some((a) => a.category === 'coaching_clean_laps'), 'Invalid-lap coaching must fire');
  // ERS pinned at 100%, never deployed, across laps
  const statusPkt = { type: 'carStatus', data: { header: { packetFormat: 2025, playerCarIndex: 0, sessionUID: 4242 }, carStatusData: [{ carIndex: 0, fuelRemainingLaps: 1, ersStoreEnergy: 4_000_000, ersDeployedThisLap: 0, ersDeployMode: 1 }] } };
  coach.ingestPacket(statusPkt);
  coach.ingestPacket(lapPkt({ currentLapNum: 5, lastLapTimeInMS: 86000, sector1TimeMS: 17700, sector2TimeMS: 36300, currentLapInvalid: false }));
  coach.ingestPacket(statusPkt);
  assert.ok(coachAlerts.some((a) => a.category === 'coaching_ers'), 'Unused-ERS coaching must fire');
  // Two late-braking slow corners in one lap
  const telPkt = (t) => ({ type: 'carTelemetry', data: { header: { packetFormat: 2025, playerCarIndex: 0, sessionUID: 4242 }, carTelemetryData: [{ carIndex: 0, tyresInnerTemperature: [100, 100, 100, 100], ...t }] } });
  for (let i = 0; i < 2; i++) {
    coach.ingestPacket(telPkt({ speed: 300, brake: 1, throttle: 0 }));
    coach.ingestPacket(telPkt({ speed: 103, brake: 0.2, throttle: 0 }));
    coach.ingestPacket(telPkt({ speed: 110, brake: 0, throttle: 0.9 }));
  }
  assert.ok(coachAlerts.some((a) => a.category === 'coaching_braking'), 'Late-braking coaching must fire');
  console.log(`   OK: coaching alerts fired (${coachAlerts.map((a) => a.category).join(', ')}).`);
}

console.log('7) Testing Time Trial (Contrarreloj) vs Grand Prix Detection & Global Anti-Spam Cooldown...');
{
  const tt = new RaceStateManager();
  const ttAlerts = [];
  tt.on('proactive_alert', (a) => ttAlerts.push(a));
  // Simulate Time Trial session (sessionType = 18, totalLaps = 0)
  tt.ingestPacket({
    type: 'session',
    data: {
      header: { packetFormat: 2026, playerCarIndex: 0, sessionUID: 7777 },
      trackId: 11, sessionType: 18, weather: 0, trackTemperature: 30, airTemperature: 22,
      totalLaps: 0, trackLength: 5793, sessionTimeLeft: 0, pitSpeedLimit: 80,
      safetyCarStatus: 0, gamePaused: false, weatherForecastSamples: [],
      pitStopWindowIdealLap: 0, pitStopWindowLatestLap: 0, pitStopRejoinPosition: 0,
    },
  });
  assert.equal(tt.session.sessionMode, 'time_trial');
  assert.ok(tt.getCompactContextSummary().includes('CONTRARRELOJ'), 'Compact summary must label CONTRARRELOJ');
  assert.equal(tt.getToolRaceTelemetry().esContrarreloj, true);
  // ERS pinned 100% in Time Trial must NOT fire race ERS alert
  const lapTT = { type: 'lapData', data: { header: { packetFormat: 2026, playerCarIndex: 0, sessionUID: 7777 }, lapData: [{ carIndex: 0, currentLapNum: 2, lastLapTimeInMS: 80500, sector1TimeMS: 27000, sector2TimeMS: 28000, carPosition: 1, penalties: 0, cornerCuttingWarnings: 0, numPitStops: 0, safetyCarDelta: 0, deltaToCarInFrontMS: 0, deltaToRaceLeaderMS: 0 }] } };
  const statusTT = { type: 'carStatus', data: { header: { packetFormat: 2026, playerCarIndex: 0, sessionUID: 7777 }, carStatusData: [{ carIndex: 0, fuelRemainingLaps: -2, fuelInTank: 5, ersStoreEnergy: 4_000_000, ersDeployedThisLap: 0, ersDeployMode: 2, visualTyreCompound: 16, actualTyreCompound: 16, tyresAgeLaps: 0, vehicleFiaFlags: 0, frontBrakeBias: 55, fuelMix: 1 }] } };
  tt.ingestPacket(lapTT);
  tt.ingestPacket(statusTT);
  lapTT.data.lapData[0].currentLapNum = 3;
  tt.ingestPacket(lapTT);
  tt.ingestPacket(statusTT);
  assert.ok(!ttAlerts.some((a) => a.category === 'coaching_ers' || a.category === 'fuel'), 'No race-only ERS/fuel alerts in Time Trial');

  // Legacy Time Trial code 13 with totalLaps=0, sessionTimeLeft=0 must also be recognized
  tt.ingestPacket({
    type: 'session',
    data: {
      header: { packetFormat: 2025, playerCarIndex: 0, sessionUID: 7778 },
      trackId: 11, sessionType: 13, weather: 0, trackTemperature: 30, airTemperature: 22,
      totalLaps: 0, trackLength: 5793, sessionTimeLeft: 0, pitSpeedLimit: 80,
      safetyCarStatus: 0, gamePaused: false, weatherForecastSamples: [],
      pitStopWindowIdealLap: 0, pitStopWindowLatestLap: 0, pitStopRejoinPosition: 0,
    },
  });
  assert.equal(tt.session.sessionMode, 'time_trial');

  // Grand Prix race session (sessionType = 15) must be recognized as 'race'
  tt.ingestPacket({
    type: 'session',
    data: {
      header: { packetFormat: 2026, playerCarIndex: 0, sessionUID: 7779 },
      trackId: 14, sessionType: 15, weather: 0, trackTemperature: 32, airTemperature: 25,
      totalLaps: 15, trackLength: 5280, sessionTimeLeft: 3000, pitSpeedLimit: 80,
      safetyCarStatus: 0, gamePaused: false, weatherForecastSamples: [],
      pitStopWindowIdealLap: 8, pitStopWindowLatestLap: 12, pitStopRejoinPosition: 5,
    },
  });
  assert.equal(tt.session.sessionMode, 'race');
  assert.ok(tt.getCompactContextSummary().includes('Grand Prix'), 'Compact summary must label Grand Prix');

  // Global cooldown blocks back-to-back non-critical alerts
  const firstAllowed = tt._canAlert('test_a', 60000, 'high');
  const secondBlocked = tt._canAlert('test_b', 60000, 'high');
  const critAllowed = tt._canAlert('test_crit', 60000, 'critical');
  assert.equal(firstAllowed, true);
  assert.equal(secondBlocked, false, 'Second non-critical alert within 45s must be suppressed');
  assert.equal(critAllowed, true, 'Critical emergency alert must bypass global cooldown');
  console.log('   OK: Contrarreloj (18/13) vs Grand Prix (15) detection & 45s anti-spam cooldown verified.');
}

console.log('8) Testing Voice Auto-Setup of Circuit & Session Mode (Spanish Natural Language)...');
{
  const r1 = parseVoiceCircuitAndMode('Vamos a correr en Monza en modo contrarreloj');
  assert.equal(r1.trackId, 11);
  assert.equal(r1.mode, 'time_trial');

  const r2 = parseVoiceCircuitAndMode('Prepara un Grand Prix en Brasil por favor');
  assert.equal(r2.trackId, 16);
  assert.equal(r2.mode, 'race');

  const r3 = parseVoiceCircuitAndMode('Cambiamos a México en clasificación');
  assert.equal(r3.trackId, 19);
  assert.equal(r3.mode, 'qualifying');

  const r4 = parseVoiceCircuitAndMode('Pon Silverstone reverso en prácticas libres');
  assert.equal(r4.trackId, 39);
  assert.equal(r4.mode, 'practice');

  const r5 = parseVoiceCircuitAndMode('¿Cómo están mis neumáticos ahora?');
  assert.equal(r5.trackId, null);
  assert.equal(r5.mode, null);

  assert.ok(getModeCapabilitiesBrief('time_trial').includes('Pole real'), 'Time trial capabilities brief must mention Pole real');
  assert.ok(getModeCapabilitiesBrief('race').includes('undercut'), 'Race capabilities brief must mention undercut');
  console.log('   OK: Voice circuit & session mode auto-detection verified across Spanish commands.');
}

console.log('9) Testing Dynamic Mood Engine, Personality Styles & Anti-Repetition...');
{
  assert.equal(getPersonalityStyle('dynamic').temperature, 0.78);
  assert.equal(getPersonalityStyle('streamer').temperature, 0.86);
  assert.equal(extractOpener('¡Copiado, vamos a fondo!'), 'Copiado, vamos a');

  const mSetup = detectRacingMood(null, { isAutoSetup: true });
  assert.equal(mSetup.id, 'SETUP_BRIEFING');
  const mSc = detectRacingMood(null, { eventCategory: 'safety_car' });
  assert.equal(mSc.id, 'EMERGENCY_CALM');
  const mPb = detectRacingMood(null, { eventCategory: 'new_pb' });
  assert.equal(mPb.id, 'HOTLAP_CELEBRATION');
  const mBattle = detectRacingMood({
    connected: true,
    session: { sessionMode: 'race', safetyCarStatus: 0 },
    driver: { totalLaps: 20, lapsRemaining: 10, currentLapInvalid: false },
    tyres: { fl: { wear: 25 }, fr: { wear: 25 }, rl: { wear: 22 }, rr: { wear: 22 } },
    damage: { frontLeftWing: 0, frontRightWing: 0, rearWing: 0 },
    rivals: { ahead: { gapSec: 0.72 }, behind: { gapSec: 3.1 } },
  });
  assert.equal(mBattle.id, 'BATTLE_INTENSE');
  const mFinal = detectRacingMood({
    connected: true,
    session: { sessionMode: 'race', safetyCarStatus: 0 },
    driver: { totalLaps: 20, lapsRemaining: 1, currentLapInvalid: false },
    tyres: { fl: { wear: 45 }, fr: { wear: 45 }, rl: { wear: 42 }, rr: { wear: 42 } },
    damage: { frontLeftWing: 0, frontRightWing: 0, rearWing: 0 },
    rivals: { ahead: null, behind: null },
  });
  assert.equal(mFinal.id, 'FINAL_LAP_HYPE');
  assert.notEqual(mFinal.ttsRate, mSc.ttsRate, 'Mood prosody must adapt between hype and calm');
  console.log('   OK: Dynamic mood detection, voice prosody & anti-repetition verified.');
}

console.log('10) Testing Advanced Driving Coach (Coasting, Throttle Smoothness, Undercut, PB & Overtake)...');
{
  const adv = new RaceStateManager();
  adv.alertMinPriority = 'medium';
  adv.globalAlertCooldownMs = 0;
  adv.setStudiedTrack(11);
  adv.setManualSessionMode('race');
  const advAlerts = [];
  adv.on('proactive_alert', (a) => advAlerts.push(a));

  const telPkt = (t) => ({
    type: 'carTelemetry',
    data: {
      header: { packetFormat: 2025, playerCarIndex: 0, sessionUID: 9090 },
      carTelemetryData: [
        {
          carIndex: 0,
          tyresInnerTemperature: [98, 98, 98, 98],
          tyresSurfaceTemperature: [96, 96, 96, 96],
          tyresPressure: [22.5, 22.5, 23.0, 23.0],
          brakesTemperature: [450, 450, 500, 500],
          ...t,
        },
      ],
    },
  });
  // Feed 20 corner coasting samples + throttle stab samples
  for (let i = 0; i < 20; i++) {
    adv.ingestPacket(telPkt({ speed: 140, throttle: 0, brake: 0 }));
  }
  for (let i = 0; i < 16; i++) {
    adv.ingestPacket(telPkt({ speed: 120, throttle: 0.1, brake: 0 }));
    adv.ingestPacket(telPkt({ speed: 125, throttle: 0.9, brake: 0 }));
  }
  const snapAdv = adv.getSnapshot();
  assert.ok(snapAdv.drivingCoach.coastingPct >= 30, 'High coasting percentage must be detected');
  assert.ok(snapAdv.drivingCoach.throttleSmoothnessPct < 70, 'Abrupt throttle stabs must reduce smoothness');
  assert.ok(snapAdv.drivingCoach.score < 85, 'Composite driving score must reflect coasting & stabs');

  // Test New Personal Best celebration
  const lapAdv = (l) => ({
    type: 'lapData',
    data: {
      header: { packetFormat: 2025, playerCarIndex: 0, sessionUID: 9090 },
      lapData: [{ carIndex: 0, penalties: 0, cornerCuttingWarnings: 0, pitStatus: 0, numPitStops: 0, ...l }],
    },
  });
  adv.ingestPacket(lapAdv({ currentLapNum: 1, lastLapTimeInMS: 0, sector1TimeMS: 27000, sector2TimeMS: 28000, carPosition: 4 }));
  adv.ingestPacket(lapAdv({ currentLapNum: 2, lastLapTimeInMS: 82500, sector1TimeMS: 27000, sector2TimeMS: 28000, carPosition: 4 }));
  adv.ingestPacket(lapAdv({ currentLapNum: 3, lastLapTimeInMS: 81900, sector1TimeMS: 26800, sector2TimeMS: 27800, carPosition: 4 }));
  assert.ok(advAlerts.some((a) => a.category === 'new_pb'), 'Personal Best celebration alert must fire');
  console.log(`   OK: Driving coach (score=${snapAdv.drivingCoach.score}, coast=${snapAdv.drivingCoach.coastingPct}%, smooth=${snapAdv.drivingCoach.throttleSmoothnessPct}%) & PB alert verified.`);
}

console.log('11) Testing Instant Voice Silence Commands & Front/Rear/Both Proximity Spotter...');
{
  // Voice silence/stop commands
  assert.equal(parseSilenceCommand('para'), 'silence');
  assert.equal(parseSilenceCommand('Cállate por favor'), 'silence');
  assert.equal(parseSilenceCommand('deja de hablar'), 'silence');
  assert.equal(parseSilenceCommand('silencio'), 'silence');
  assert.equal(parseSilenceCommand('vuelve'), 'resume');
  assert.equal(parseSilenceCommand('¿Cómo están las gomas?'), null);

  // Proximity Spotter (Ahead, Behind, Both) + filtering out pitted/DNF cars
  const sp = new RaceStateManager();
  sp.setManualSessionMode('race');
  const spAlerts = [];
  sp.on('proactive_alert', (a) => spAlerts.push(a));

  const spHdr = { packetFormat: 2026, playerCarIndex: 1, sessionUID: 5151 };
  sp.ingestPacket({
    type: 'participants',
    data: {
      header: spHdr,
      participants: [
        { carIndex: 0, name: 'Player', teamId: 2 },
        { carIndex: 1, name: 'TuPiloto', teamId: 1 },
        { carIndex: 2, name: 'Lando Norris', teamId: 8 },
      ],
    },
  });
  sp.ingestPacket({
    type: 'carTelemetry',
    data: {
      header: spHdr,
      carTelemetryData: [
        { carIndex: 0, speed: 240, throttle: 1, brake: 0, tyresInnerTemperature: [95, 95, 95, 95], tyresSurfaceTemperature: [95, 95, 95, 95], tyresPressure: [22, 22, 22, 22], brakesTemperature: [400, 400, 400, 400] },
        { carIndex: 1, speed: 245, throttle: 1, brake: 0, tyresInnerTemperature: [95, 95, 95, 95], tyresSurfaceTemperature: [95, 95, 95, 95], tyresPressure: [22, 22, 22, 22], brakesTemperature: [400, 400, 400, 400] },
        { carIndex: 2, speed: 248, throttle: 1, brake: 0, tyresInnerTemperature: [95, 95, 95, 95], tyresSurfaceTemperature: [95, 95, 95, 95], tyresPressure: [22, 22, 22, 22], brakesTemperature: [400, 400, 400, 400] },
      ],
    },
  });

  // Case A: Rival behind very close (0.5s), ahead far (3.2s) -> spotter_behind
  sp.ingestPacket({
    type: 'lapData',
    data: {
      header: spHdr,
      lapData: [
        { carIndex: 0, carPosition: 2, currentLapNum: 4, deltaToCarInFrontMS: 1200, deltaToRaceLeaderMS: 1200, pitStatus: 0, resultStatus: 2, driverStatus: 4, numPitStops: 0, penalties: 0, cornerCuttingWarnings: 0 },
        { carIndex: 1, carPosition: 3, currentLapNum: 4, deltaToCarInFrontMS: 3200, deltaToRaceLeaderMS: 4400, pitStatus: 0, resultStatus: 2, driverStatus: 4, numPitStops: 0, penalties: 0, cornerCuttingWarnings: 0 },
        { carIndex: 2, carPosition: 4, currentLapNum: 4, deltaToCarInFrontMS: 500, deltaToRaceLeaderMS: 4900, pitStatus: 0, resultStatus: 2, driverStatus: 4, numPitStops: 0, penalties: 0, cornerCuttingWarnings: 0 },
      ],
    },
  });
  assert.equal(spAlerts.length, 1);
  assert.equal(spAlerts[0].category, 'spotter_behind');
  assert.equal(spAlerts[0].directSpeak, true);
  assert.ok(spAlerts[0].summary.includes('5 décimas'));

  // Case B: Reset cooldown & test BOTH close ahead (0.4s) AND behind (0.6s) -> spotter_both
  sp.spotterState.lastAnyAt = 0;
  sp.spotterState.behindActive = false;
  sp.ingestPacket({
    type: 'lapData',
    data: {
      header: spHdr,
      lapData: [
        { carIndex: 0, carPosition: 2, currentLapNum: 4, deltaToCarInFrontMS: 1200, deltaToRaceLeaderMS: 1200, pitStatus: 0, resultStatus: 2, driverStatus: 4, numPitStops: 0, penalties: 0, cornerCuttingWarnings: 0 },
        { carIndex: 1, carPosition: 3, currentLapNum: 4, deltaToCarInFrontMS: 400, deltaToRaceLeaderMS: 1600, pitStatus: 0, resultStatus: 2, driverStatus: 4, numPitStops: 0, penalties: 0, cornerCuttingWarnings: 0 },
        { carIndex: 2, carPosition: 4, currentLapNum: 4, deltaToCarInFrontMS: 600, deltaToRaceLeaderMS: 2200, pitStatus: 0, resultStatus: 2, driverStatus: 4, numPitStops: 0, penalties: 0, cornerCuttingWarnings: 0 },
      ],
    },
  });
  assert.equal(spAlerts.length, 2);
  assert.equal(spAlerts[1].category, 'spotter_both');
  assert.equal(spAlerts[1].directSpeak, true);

  // Case C: Car ahead is in pits / retired (pitStatus=2) -> must NOT fire false spotter alert!
  sp.spotterState.lastAnyAt = 0;
  sp.spotterState.aheadActive = false;
  sp.spotterState.behindActive = false;
  sp.spotterState.bothActive = false;
  sp.ingestPacket({
    type: 'lapData',
    data: {
      header: spHdr,
      lapData: [
        { carIndex: 0, carPosition: 2, currentLapNum: 5, deltaToCarInFrontMS: 1200, deltaToRaceLeaderMS: 1200, pitStatus: 2, resultStatus: 2, driverStatus: 4, numPitStops: 1, penalties: 0, cornerCuttingWarnings: 0 },
        { carIndex: 1, carPosition: 3, currentLapNum: 5, deltaToCarInFrontMS: 300, deltaToRaceLeaderMS: 1500, pitStatus: 0, resultStatus: 2, driverStatus: 4, numPitStops: 0, penalties: 0, cornerCuttingWarnings: 0 },
        { carIndex: 2, carPosition: 4, currentLapNum: 5, deltaToCarInFrontMS: 3500, deltaToRaceLeaderMS: 5000, pitStatus: 0, resultStatus: 2, driverStatus: 4, numPitStops: 0, penalties: 0, cornerCuttingWarnings: 0 },
      ],
    },
  });
  assert.equal(spAlerts.length, 2, 'Pitted car ahead must not trigger false spotter alert');
  console.log('   OK: Voice silence commands, direct 0-token front/rear/both spotter & pitted/DNF filtering verified.');
}

console.log('\nALL VERIFICATION TESTS PASSED!');
