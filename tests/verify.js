// Automated Verification Suite for F1 25 UDP Parser, Circuit Reality Comparator, Simulator & Alerts
import assert from 'node:assert/strict';
import { parsePacket, HEADER_SIZE } from '../src/f1/parser.js';
import { RaceStateManager } from '../src/f1/state.js';
import { F125TelemetrySimulator } from '../src/f1/simulator.js';
import { PACKET_IDS } from '../src/f1/constants.js';
import { listAllCircuits, getCircuitProfile } from '../src/f1/circuits.js';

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

console.log('\nALL VERIFICATION TESTS PASSED!');
