// Realistic EA Sports F1 25 Binary UDP Telemetry Simulator
// Generates authentic packed F1 25 (format 2025, 22-car) binary buffers and feeds them through the exact same parser!
import { PACKET_IDS, MAX_ERS_JOULES } from './constants.js';
import { HEADER_SIZE } from './parser.js';
import { getCircuitProfile } from './circuits.js';

const SIM_DRIVERS = [
  { name: 'Max Verstappen', teamId: 2, num: 1, tyre: 17, age: 12 },
  { name: 'Lando Norris', teamId: 8, num: 4, tyre: 17, age: 12 },
  { name: 'Charles Leclerc', teamId: 1, num: 16, tyre: 17, age: 12 },
  { name: 'TÚ (Piloto)', teamId: 1, num: 55, tyre: 17, age: 12, isPlayer: true },
  { name: 'Lewis Hamilton', teamId: 1, num: 44, tyre: 18, age: 12 },
  { name: 'Oscar Piastri', teamId: 8, num: 81, tyre: 17, age: 12 },
  { name: 'George Russell', teamId: 0, num: 63, tyre: 18, age: 12 },
  { name: 'Fernando Alonso', teamId: 4, num: 14, tyre: 16, age: 11 },
  { name: 'Carlos Sainz', teamId: 3, num: 55, tyre: 17, age: 12 },
  { name: 'Kimi Antonelli', teamId: 0, num: 12, tyre: 17, age: 12 },
];

export class F125TelemetrySimulator {
  constructor(onPacketBuffer) {
    this.onPacketBuffer = onPacketBuffer;
    this.timer = null;
    this.running = false;
    this.sessionUID = BigInt(Date.now());
    this.resetScenario();
  }

  setCircuit(trackId) {
    const profile = getCircuitProfile(Number(trackId));
    if (!profile) return;
    this.trackId = profile.id;
    this.trackLength = profile.lengthM;
    this.baseLapMs = this.sessionType === 18 ? profile.realPoleMs : profile.realRacePaceMs;
    this.lastLapMs = Math.round(this.baseLapMs + 380);
    if (this.running) {
      this._emitSession();
      this._emitLapData();
    }
  }

  setSessionMode(mode) {
    const map = {
      time_trial: 18,
      qualifying: 10,
      practice: 1,
      race: 15,
    };
    if (!map[mode]) return;
    this.sessionType = map[mode];
    const profile = getCircuitProfile(this.trackId ?? 16) || getCircuitProfile(16);
    if (mode === 'time_trial') {
      this.totalLaps = 0;
      this.baseLapMs = profile.realPoleMs;
    } else if (mode === 'qualifying') {
      this.totalLaps = 0;
      this.baseLapMs = profile.realPoleMs + 250;
    } else if (mode === 'practice') {
      this.totalLaps = 0;
      this.baseLapMs = profile.realRacePaceMs;
    } else {
      this.totalLaps = 36;
      this.baseLapMs = profile.realRacePaceMs;
    }
    this.lastLapMs = Math.round(this.baseLapMs + 380);
    if (this.running) {
      this._emitSession();
      this._emitLapData();
    }
  }

  resetScenario() {
    this.frame = 0;
    this.sessionTime = 980.0;
    const profile = getCircuitProfile(this.trackId ?? 16) || getCircuitProfile(16);
    this.trackId = profile.id;
    this.sessionType = this.sessionType || 15;
    this.totalLaps = this.sessionType === 15 ? 36 : 0;
    this.currentLap = 13;
    this.lapProgress = 0.25; // 0..1 around lap
    this.trackLength = profile.lengthM;
    this.baseLapMs = profile.realRacePaceMs;
    this.weather = 1; // Nubes ligeras
    this.trackTemp = 34;
    this.airTemp = 23;
    this.safetyCarStatus = 0;
    this.rainChance5m = 15;
    this.rainChance10m = 25;
    this.rainChance15m = 35;

    this.playerIndex = 3;
    this.tyreAge = 12;
    this.tyreCompound = 17; // Medium
    this.tyreWear = [32, 34, 38, 36]; // [RL, RR, FL, FR]
    this.tyreTempSurface = [96, 97, 99, 98];
    this.tyreTempInner = [94, 95, 97, 96];
    this.frontLeftWing = 0;
    this.frontRightWing = 0;
    this.rearWing = 0;
    this.floorDamage = 0;
    this.fuelInTank = 38.5;
    this.fuelRemainingLaps = 0.85; // MFD fuel delta (+0.85 laps surplus)
    this.ersJoules = MAX_ERS_JOULES * 0.72;
    this.ersMode = 1;
    this.penalties = 0;
    this.warnings = 1;
    this.pitStops = 0;
    this.gapAheadMs = 1420;
    this.gapBehindMs = 1850;
    this.lastLapMs = Math.round((this.baseLapMs || 72600) + 380);
    this.currentLapMs = 18200;
    this.pitIdealLap = 15;
    this.pitLatestLap = 18;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.sessionUID = BigInt(Date.now());
    // Immediately emit initial packets so UI & AI populate right away
    this._emitParticipants();
    this._emitSession();
    this._emitTick();
    this.timer = setInterval(() => this._emitTick(), 200); // 5Hz smooth simulation
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  triggerScenario(action) {
    switch (action) {
      case 'safety_car':
        this.safetyCarStatus = this.safetyCarStatus === 1 ? 0 : 1;
        this._emitSession();
        break;
      case 'vsc':
        this.safetyCarStatus = this.safetyCarStatus === 2 ? 0 : 2;
        this._emitSession();
        break;
      case 'rain_incoming':
        this.weather = 2; // Nublado
        this.rainChance5m = 68;
        this.rainChance10m = 85;
        this.rainChance15m = 90;
        this._emitSession();
        break;
      case 'wing_damage':
        this.frontLeftWing = Math.min(100, this.frontLeftWing + 28);
        this.floorDamage = Math.min(100, this.floorDamage + 10);
        this._emitCarDamage();
        break;
      case 'pit_window':
        this.currentLap = Math.max(this.currentLap, this.pitIdealLap);
        this.lapProgress = 0.02;
        this.tyreWear = [56, 58, 64, 62];
        this.tyreAge = 15;
        this._emitLapData();
        this._emitCarDamage();
        break;
      case 'critical_tyres':
        this.tyreWear = [72, 74, 81, 79];
        this.tyreTempInner = [108, 109, 113, 111];
        this._emitCarDamage();
        this._emitCarTelemetry();
        break;
      case 'low_fuel':
        this.fuelRemainingLaps = -1.1;
        this._emitCarStatus();
        break;
      case 'penalty':
        this.penalties += 5;
        this.warnings = 3;
        this._emitLapData();
        break;
      case 'rival_ahead':
        this.gapAheadMs = 450;
        this.gapBehindMs = 2400;
        this._emitCarTelemetry();
        this._emitLapData();
        break;
      case 'rival_behind':
        this.gapAheadMs = 2400;
        this.gapBehindMs = 520;
        this._emitCarTelemetry();
        this._emitLapData();
        break;
      case 'rival_both':
        this.gapAheadMs = 480;
        this.gapBehindMs = 550;
        this._emitCarTelemetry();
        this._emitLapData();
        break;
      case 'pit_fresh_tyres':
        this.pitStops += 1;
        this.tyreCompound = this.rainChance5m >= 60 ? 7 : 18; // Inters if rain else Hard
        this.tyreAge = 0;
        this.tyreWear = [1, 1, 1, 1];
        this.tyreTempInner = [86, 86, 88, 88];
        this.frontLeftWing = 0;
        this.frontRightWing = 0;
        this.floorDamage = 0;
        this._emitCarStatus();
        this._emitCarDamage();
        break;
      case 'reset':
        this.resetScenario();
        this._emitParticipants();
        this._emitSession();
        this._emitTick();
        break;
      default:
        break;
    }
  }

  _writeHeader(buf, packetId) {
    buf.writeUInt16LE(2025, 0);
    buf.writeUInt8(25, 2);
    buf.writeUInt8(1, 3);
    buf.writeUInt8(10, 4);
    buf.writeUInt8(1, 5);
    buf.writeUInt8(packetId, 6);
    buf.writeBigUInt64LE(this.sessionUID, 7);
    buf.writeFloatLE(this.sessionTime, 15);
    buf.writeUInt32LE(this.frame, 19);
    buf.writeUInt32LE(this.frame, 23);
    buf.writeUInt8(this.playerIndex, 27);
    buf.writeUInt8(255, 28);
  }

  _emitTick() {
    this.frame += 1;
    this.sessionTime += 0.2;

    // Advance lap progress smoothly (~72s lap)
    const speedFactor = this.safetyCarStatus > 0 ? 0.55 : 1.0;
    this.lapProgress += (0.2 / 72.0) * speedFactor;
    this.currentLapMs += Math.round(200 * speedFactor);

    if (this.lapProgress >= 1.0) {
      this.lapProgress -= 1.0;
      this.lastLapMs = Math.round((this.baseLapMs || 72600) + (Math.random() - 0.35) * 1100);
      this.currentLapMs = 0;
      if (this.currentLap < this.totalLaps) {
        this.currentLap += 1;
        this.tyreAge += 1;
        this.fuelInTank = Math.max(0.5, this.fuelInTank - 1.55);
        this.fuelRemainingLaps = Number((this.fuelRemainingLaps - 0.02).toFixed(2));
      }
    }

    // Gentle telemetry variations
    const wearStep = this.safetyCarStatus > 0 ? 0.005 : 0.025;
    this.tyreWear = this.tyreWear.map((w, i) => Math.min(99, w + wearStep * (i >= 2 ? 1.15 : 1.0)));

    this.gapAheadMs = Math.max(250, Math.min(5500, this.gapAheadMs + (Math.random() - 0.52) * 35));
    this.gapBehindMs = Math.max(300, Math.min(6000, this.gapBehindMs + (Math.random() - 0.48) * 35));

    const phase = this.lapProgress * Math.PI * 10;
    const deploying = Math.sin(phase) > 0.6 && this.safetyCarStatus === 0;
    this.ersJoules = Math.max(
      0,
      Math.min(MAX_ERS_JOULES, this.ersJoules + (deploying ? -18000 : 12000))
    );

    this._emitCarTelemetry();
    this._emitLapData();
    this._emitCarStatus();
    this._emitCarDamage();
    if (this.frame % 5 === 0) {
      this._emitSession();
    }
    if (this.frame % 25 === 0) {
      this._emitParticipants();
    }
  }

  _emitSession() {
    const buf = Buffer.alloc(690);
    this._writeHeader(buf, PACKET_IDS.SESSION);
    buf.writeUInt8(this.weather, 29);
    buf.writeInt8(this.trackTemp, 30);
    buf.writeInt8(this.airTemp, 31);
    buf.writeUInt8(this.totalLaps, 32);
    buf.writeUInt16LE(this.trackLength, 33);
    buf.writeUInt8(this.sessionType || 15, 35); // Session type (15=Race, 18=Time Trial, 10=Qualy, 1=Practice)
    buf.writeInt8(this.trackId, 36);
    buf.writeUInt8(0, 37); // F1 Modern
    buf.writeUInt16LE(this.sessionType === 18 ? 0 : 3200, 38);
    buf.writeUInt16LE(5400, 40);
    buf.writeUInt8(80, 42); // pit speed limit
    buf.writeUInt8(0, 43); // not paused
    buf.writeUInt8(this.safetyCarStatus, 153);
    buf.writeUInt8(0, 154);

    // 3 weather forecast samples (+5, +10, +15 min)
    const forecasts = [
      { min: 5, w: this.rainChance5m >= 50 ? 3 : this.weather, rain: this.rainChance5m },
      { min: 10, w: this.rainChance10m >= 50 ? 3 : 2, rain: this.rainChance10m },
      { min: 15, w: this.rainChance15m >= 70 ? 4 : 2, rain: this.rainChance15m },
    ];
    buf.writeUInt8(forecasts.length, 155);
    forecasts.forEach((f, idx) => {
      const off = 156 + idx * 8;
      buf.writeUInt8(15, off);
      buf.writeUInt8(f.min, off + 1);
      buf.writeUInt8(f.w, off + 2);
      buf.writeInt8(this.trackTemp - idx, off + 3);
      buf.writeInt8(1, off + 4);
      buf.writeInt8(this.airTemp, off + 5);
      buf.writeInt8(2, off + 6);
      buf.writeUInt8(f.rain, off + 7);
    });

    buf.writeUInt8(0, 668);
    buf.writeUInt8(95, 669);
    buf.writeUInt8(this.pitIdealLap, 682);
    buf.writeUInt8(this.pitLatestLap, 683);
    buf.writeUInt8(7, 684); // predicted rejoin P7

    this.onPacketBuffer(buf);
  }

  _emitParticipants() {
    const count = 22;
    const stride = 57;
    const buf = Buffer.alloc(HEADER_SIZE + 1 + count * stride);
    this._writeHeader(buf, PACKET_IDS.PARTICIPANTS);
    buf.writeUInt8(SIM_DRIVERS.length, HEADER_SIZE);

    SIM_DRIVERS.forEach((drv, i) => {
      const base = HEADER_SIZE + 1 + i * stride;
      buf.writeUInt8(drv.isPlayer ? 0 : 1, base + 0);
      buf.writeUInt8(i + 1, base + 1);
      buf.writeUInt8(255, base + 2);
      buf.writeUInt8(drv.teamId, base + 3);
      buf.writeUInt8(0, base + 4);
      buf.writeUInt8(drv.num, base + 5);
      buf.writeUInt8(1, base + 6);
      buf.write(drv.name.slice(0, 31), base + 7, 'utf8');
    });

    this.onPacketBuffer(buf);
  }

  _emitLapData() {
    const count = 22;
    const stride = 57;
    const buf = Buffer.alloc(HEADER_SIZE + count * stride + 2);
    this._writeHeader(buf, PACKET_IDS.LAP_DATA);

    let cumulativeLeaderMs = 0;
    for (let i = 0; i < SIM_DRIVERS.length; i++) {
      const base = HEADER_SIZE + i * stride;
      const isPlayer = i === this.playerIndex;
      const frontMs =
        i === 0
          ? 0
          : isPlayer
          ? Math.round(this.gapAheadMs)
          : i === this.playerIndex + 1
          ? Math.round(this.gapBehindMs)
          : 1500 + i * 220;
      cumulativeLeaderMs += frontMs;

      const lastLap = isPlayer ? this.lastLapMs : Math.round((this.baseLapMs || 72600) + (i - 3) * 140);
      const profile = getCircuitProfile(this.trackId);
      const s1 = profile ? Math.round(profile.realSectorSplitsMs[0] + (isPlayer ? 120 : 0)) : 21450;
      const s2 = profile ? Math.round(profile.realSectorSplitsMs[1] + (isPlayer ? 240 : 0)) : 31200;
      buf.writeUInt32LE(lastLap, base + 0);
      buf.writeUInt32LE(this.currentLapMs, base + 4);
      buf.writeUInt16LE(s1 % 60000, base + 8);
      buf.writeUInt8(Math.floor(s1 / 60000), base + 10);
      buf.writeUInt16LE(s2 % 60000, base + 11);
      buf.writeUInt8(Math.floor(s2 / 60000), base + 13);

      buf.writeUInt16LE(frontMs % 60000, base + 14);
      buf.writeUInt8(Math.floor(frontMs / 60000), base + 16);
      buf.writeUInt16LE(cumulativeLeaderMs % 60000, base + 17);
      buf.writeUInt8(Math.floor(cumulativeLeaderMs / 60000), base + 19);

      buf.writeFloatLE(this.lapProgress * this.trackLength, base + 20);
      buf.writeFloatLE((this.currentLap - 1 + this.lapProgress) * this.trackLength, base + 24);
      buf.writeFloatLE(this.safetyCarStatus > 0 ? 0.65 : 0.0, base + 28);

      buf.writeUInt8(i + 1, base + 32); // carPosition
      buf.writeUInt8(this.currentLap, base + 33);
      buf.writeUInt8(0, base + 34); // pitStatus
      buf.writeUInt8(isPlayer ? this.pitStops : 0, base + 35);
      buf.writeUInt8(Math.min(2, Math.floor(this.lapProgress * 3)), base + 36); // sector
      buf.writeUInt8(0, base + 37); // valid lap
      buf.writeUInt8(isPlayer ? this.penalties : 0, base + 38);
      buf.writeUInt8(isPlayer ? this.warnings : 0, base + 39);
      buf.writeUInt8(isPlayer ? this.warnings : 0, base + 40);
      buf.writeUInt8(i + 1, base + 43); // gridPosition
      buf.writeUInt8(4, base + 44); // on track
      buf.writeUInt8(2, base + 45); // active
    }

    this.onPacketBuffer(buf);
  }

  _emitCarTelemetry() {
    const count = 22;
    const stride = 60;
    const buf = Buffer.alloc(HEADER_SIZE + count * stride + 3);
    this._writeHeader(buf, PACKET_IDS.CAR_TELEMETRY);

    // Smooth cornering / straight speed waveform
    const wave = Math.sin(this.lapProgress * Math.PI * 10);
    const maxSpeed = this.safetyCarStatus > 0 ? 185 : 324;
    const speed = Math.round(Math.max(88, 215 + wave * (maxSpeed - 215)));
    const throttle = wave > -0.15 ? Math.min(1, 0.55 + wave * 0.45) : 0.05;
    const brake = wave < -0.35 ? Math.min(1, (-wave - 0.35) * 1.4) : 0;
    const gear = Math.min(8, Math.max(2, Math.round(speed / 40)));
    const rpm = Math.round(9200 + ((speed % 42) / 42) * 2800);
    const drs = this.safetyCarStatus === 0 && speed > 295 && this.gapAheadMs < 1000 ? 1 : 0;

    const base = HEADER_SIZE + this.playerIndex * stride;
    buf.writeUInt16LE(speed, base + 0);
    buf.writeFloatLE(throttle, base + 2);
    buf.writeFloatLE(wave * 0.2, base + 6);
    buf.writeFloatLE(brake, base + 10);
    buf.writeUInt8(0, base + 14);
    buf.writeInt8(gear, base + 15);
    buf.writeUInt16LE(rpm, base + 16);
    buf.writeUInt8(drs, base + 18);
    buf.writeUInt8(Math.min(100, Math.round(((rpm - 9000) / 3000) * 100)), base + 19);

    const brakeTemp = Math.round(480 + brake * 360);
    for (let w = 0; w < 4; w++) {
      buf.writeUInt16LE(brakeTemp + (w >= 2 ? 40 : 0), base + 22 + w * 2);
      buf.writeUInt8(Math.round(this.tyreTempSurface[w] + wave * 3), base + 30 + w);
      buf.writeUInt8(Math.round(this.tyreTempInner[w]), base + 34 + w);
      buf.writeFloatLE(w >= 2 ? 23.2 : 21.1, base + 40 + w * 4);
    }
    buf.writeUInt16LE(104, base + 38);

    this.onPacketBuffer(buf);
  }

  _emitCarStatus() {
    const count = 22;
    const stride = 55;
    const buf = Buffer.alloc(HEADER_SIZE + count * stride);
    this._writeHeader(buf, PACKET_IDS.CAR_STATUS);

    SIM_DRIVERS.forEach((drv, i) => {
      const base = HEADER_SIZE + i * stride;
      const isPlayer = i === this.playerIndex;
      buf.writeUInt8(1, base + 2); // standard fuel mix
      buf.writeUInt8(55, base + 3); // brake bias
      buf.writeFloatLE(this.fuelInTank, base + 5);
      buf.writeFloatLE(110, base + 9);
      buf.writeFloatLE(this.fuelRemainingLaps, base + 13);
      buf.writeUInt16LE(13000, base + 17);
      buf.writeUInt8(8, base + 21);
      buf.writeUInt8(this.gapAheadMs < 1000 && this.safetyCarStatus === 0 ? 1 : 0, base + 22);
      buf.writeUInt8(isPlayer ? this.tyreCompound : drv.tyre, base + 25);
      buf.writeUInt8(isPlayer ? this.tyreCompound : drv.tyre, base + 26);
      buf.writeUInt8(isPlayer ? this.tyreAge : drv.age, base + 27);
      buf.writeInt8(this.safetyCarStatus > 0 ? 3 : 1, base + 28); // yellow if SC else green
      buf.writeFloatLE(this.ersJoules, base + 37);
      buf.writeUInt8(this.ersMode, base + 41);
    });

    this.onPacketBuffer(buf);
  }

  _emitCarDamage() {
    const count = 22;
    const stride = 46;
    const buf = Buffer.alloc(HEADER_SIZE + count * stride);
    this._writeHeader(buf, PACKET_IDS.CAR_DAMAGE);

    const base = HEADER_SIZE + this.playerIndex * stride;
    for (let w = 0; w < 4; w++) {
      buf.writeFloatLE(this.tyreWear[w], base + w * 4);
      buf.writeUInt8(Math.round(this.tyreWear[w] * 0.25), base + 16 + w);
      buf.writeUInt8(4, base + 20 + w);
      buf.writeUInt8(this.tyreTempInner[w] > 107 ? 18 : 0, base + 24 + w);
    }
    buf.writeUInt8(this.frontLeftWing, base + 28);
    buf.writeUInt8(this.frontRightWing, base + 29);
    buf.writeUInt8(this.rearWing, base + 30);
    buf.writeUInt8(this.floorDamage, base + 31);
    buf.writeUInt8(0, base + 32);
    buf.writeUInt8(0, base + 33);
    buf.writeUInt8(0, base + 34); // drsFault
    buf.writeUInt8(0, base + 35); // ersFault
    buf.writeUInt8(6, base + 36); // gearbox
    buf.writeUInt8(8, base + 37); // engine

    this.onPacketBuffer(buf);
  }
}
