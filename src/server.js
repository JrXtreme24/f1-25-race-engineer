// Unified HTTP + WebSocket + F1 25 UDP Telemetry Server
import dotenv from 'dotenv';
import dgram from 'dgram';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { parsePacket } from './f1/parser.js';
import { RaceStateManager } from './f1/state.js';
import { F125TelemetrySimulator } from './f1/simulator.js';
import { listAllCircuits } from './f1/circuits.js';
import { RaceEngineerAI } from './ai/engineer.js';
import { synthesizeNeuralMp3, NEURAL_FEMALE_VOICES, DEFAULT_ECO_VOICE } from './ai/tts.js';
import { PERSONALITY_STYLES } from './ai/personality.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const ENV_PATH = path.join(ROOT_DIR, '.env');

dotenv.config({ path: ENV_PATH });

const HTTP_PORT = Number(process.env.PORT || 3000);
const UDP_PORT = Number(process.env.UDP_PORT || 20779);

let runtimeConfig = {
  apiKey: process.env.GEMINI_API_KEY || '',
  radioEngine: process.env.RADIO_ENGINE || 'eco', // 'eco' (15x+ duration) | 'live' (Gemini 3.8 Live)
  model: process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live',
  ecoModel: process.env.GEMINI_ECO_MODEL || 'gemini-3.5-flash-lite',
  voiceName: process.env.ENGINEER_VOICE || 'Aoede',
  ecoVoice: process.env.ECO_VOICE || DEFAULT_ECO_VOICE,
  personality: process.env.ENGINEER_PERSONALITY || 'dynamic',
  engineerName: process.env.ENGINEER_NAME || 'Marco',
  udpPort: UDP_PORT,
  proactiveEnabled: true,
  spotterEnabled: true,
  multiplayerQuietMode: false,
  alertMinPriority: 'high',
};

const raceState = new RaceStateManager();
raceState.alertMinPriority = runtimeConfig.alertMinPriority;
const engineer = new RaceEngineerAI(raceState);
engineer.config.apiKey = runtimeConfig.apiKey;
engineer.config.radioEngine = runtimeConfig.radioEngine;
engineer.config.model = runtimeConfig.model;
engineer.config.ecoModel = runtimeConfig.ecoModel;
engineer.config.voiceName = runtimeConfig.voiceName;
engineer.config.ecoVoice = runtimeConfig.ecoVoice;
engineer.config.personality = runtimeConfig.personality;
engineer.config.engineerName = runtimeConfig.engineerName;

const simulator = new F125TelemetrySimulator((buf) => {
  const parsed = parsePacket(buf);
  if (parsed) {
    raceState.ingestPacket(parsed, 'simulator');
  }
});

// ---- Helper: persist config updates cleanly to .env ----
function saveEnvConfig(cfg) {
  const lines = [
    `GEMINI_API_KEY=${cfg.apiKey || ''}`,
    `UDP_PORT=${cfg.udpPort || 20779}`,
    `PORT=${HTTP_PORT}`,
    `RADIO_ENGINE=${cfg.radioEngine || 'eco'}`,
    `GEMINI_LIVE_MODEL=${cfg.model || 'gemini-3.8-live'}`,
    `GEMINI_ECO_MODEL=${cfg.ecoModel || 'gemini-3.5-flash-lite'}`,
    `ENGINEER_VOICE=${cfg.voiceName || 'Aoede'}`,
    `ECO_VOICE=${cfg.ecoVoice || DEFAULT_ECO_VOICE}`,
    `ENGINEER_PERSONALITY=${cfg.personality || 'dynamic'}`,
    `ENGINEER_NAME=${cfg.engineerName || 'Marco'}`,
  ];
  fs.writeFileSync(ENV_PATH, lines.join('\n') + '\n', 'utf8');
}

// ---- UDP Listener for EA Sports F1 25 (primary port only — e.g. 20779 forwarded from SimHub) ----
let udpListening = false;
const udpSocket = dgram.createSocket('udp4');

udpSocket.on('message', (msg) => {
  if (simulator.running) {
    simulator.stop();
    broadcast({ type: 'log', level: 'info', message: `Telemetría real de F1 25 detectada en UDP :${UDP_PORT}; modo simulador desactivado.` });
  }
  try {
    const parsed = parsePacket(msg);
    if (parsed) {
      raceState.ingestPacket(parsed, 'udp');
    }
  } catch {
    // Ignore malformed non-F1 packets
  }
});

udpSocket.on('listening', () => {
  udpListening = true;
  const addr = udpSocket.address();
  console.log(`[UDP] Escuchando telemetría de F1 25 en ${addr.address}:${addr.port}`);
});

udpSocket.on('error', (err) => {
  console.error(`[UDP] Error en puerto ${UDP_PORT}: ${err.message}`);
});

udpSocket.bind(UDP_PORT);

// ---- HTTP Static + Config API Server ----
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://localhost:${HTTP_PORT}`);
  const pathname = urlObj.pathname;

  if (pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        udpListening,
        udpPort: UDP_PORT,
        simulatorRunning: simulator.running,
        ai: engineer.getStatus(),
      })
    );
    return;
  }

  if (pathname === '/api/circuits' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ circuits: listAllCircuits(), activeTrackId: raceState.getActiveTrackId() }));
    return;
  }

  if (pathname === '/api/config' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        hasApiKey: Boolean(runtimeConfig.apiKey),
        apiKeyMasked: runtimeConfig.apiKey
          ? `${runtimeConfig.apiKey.slice(0, 6)}...${runtimeConfig.apiKey.slice(-4)}`
          : '',
        radioEngine: runtimeConfig.radioEngine,
        model: runtimeConfig.model,
        ecoModel: runtimeConfig.ecoModel,
        voiceName: runtimeConfig.voiceName,
        ecoVoice: runtimeConfig.ecoVoice,
        ecoVoices: NEURAL_FEMALE_VOICES,
        personality: runtimeConfig.personality,
        personalities: Object.values(PERSONALITY_STYLES).map((p) => ({ id: p.id, label: p.label })),
        engineerName: runtimeConfig.engineerName,
        udpPort: runtimeConfig.udpPort,
        proactiveEnabled: runtimeConfig.proactiveEnabled,
        spotterEnabled: runtimeConfig.spotterEnabled,
        multiplayerQuietMode: runtimeConfig.multiplayerQuietMode,
        alertMinPriority: runtimeConfig.alertMinPriority,
      })
    );
    return;
  }

  if (pathname === '/api/config' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
        runtimeConfig.apiKey = body.apiKey.trim();
      }
      if (body.radioEngine === 'eco' || body.radioEngine === 'live') {
        runtimeConfig.radioEngine = body.radioEngine;
      }
      if (typeof body.model === 'string' && body.model.trim()) {
        runtimeConfig.model = body.model.trim();
      }
      if (typeof body.voiceName === 'string' && body.voiceName.trim()) {
        runtimeConfig.voiceName = body.voiceName.trim();
      }
      if (typeof body.ecoVoice === 'string' && body.ecoVoice.trim()) {
        runtimeConfig.ecoVoice = body.ecoVoice.trim();
      }
      if (body.personality && PERSONALITY_STYLES[body.personality]) {
        runtimeConfig.personality = body.personality;
      }
      if (typeof body.engineerName === 'string' && body.engineerName.trim()) {
        runtimeConfig.engineerName = body.engineerName.trim();
      }
      if (typeof body.proactiveEnabled === 'boolean') {
        runtimeConfig.proactiveEnabled = body.proactiveEnabled;
        raceState.proactiveEnabled = body.proactiveEnabled;
      }
      if (typeof body.spotterEnabled === 'boolean') {
        runtimeConfig.spotterEnabled = body.spotterEnabled;
        raceState.spotterEnabled = body.spotterEnabled;
      }
      if (typeof body.multiplayerQuietMode === 'boolean') {
        runtimeConfig.multiplayerQuietMode = body.multiplayerQuietMode;
        raceState.multiplayerQuietMode = body.multiplayerQuietMode;
      }
      if (body.alertMinPriority === 'medium' || body.alertMinPriority === 'high' || body.alertMinPriority === 'critical') {
        runtimeConfig.alertMinPriority = body.alertMinPriority;
        raceState.alertMinPriority = body.alertMinPriority;
      }

      engineer.config.apiKey = runtimeConfig.apiKey;
      engineer.config.radioEngine = runtimeConfig.radioEngine;
      engineer.config.model = runtimeConfig.model;
      engineer.config.voiceName = runtimeConfig.voiceName;
      engineer.config.ecoVoice = runtimeConfig.ecoVoice;
      engineer.config.personality = runtimeConfig.personality;
      engineer.config.engineerName = runtimeConfig.engineerName;

      if (body.saveToEnv !== false) {
        saveEnvConfig(runtimeConfig);
      }

      broadcast({ type: 'ai_status', status: engineer.getStatus() });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, hasApiKey: Boolean(runtimeConfig.apiKey) }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  if (pathname === '/api/tts' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      const voice = typeof body.voice === 'string' && body.voice.trim() ? body.voice.trim() : runtimeConfig.ecoVoice;
      if (!text) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Texto vacío.' }));
        return;
      }
      const mp3 = await synthesizeNeuralMp3(text, voice);
      if (!mp3) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'TTS neural temporalmente no disponible.' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' });
      res.end(mp3);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  if (pathname === '/api/launch-overlay' && req.method === 'POST') {
    try {
      const psScript = path.join(ROOT_DIR, 'overlay-window.ps1');
      if (process.platform !== 'win32' || !fs.existsSync(psScript)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Ventana flotante TopMost solo disponible en Windows.' }));
        return;
      }
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScript],
        { detached: true, stdio: 'ignore' }
      );
      child.unref();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
    return;
  }

  // Static files from public/
  const relPath = pathname === '/' ? '/index.html' : pathname;
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

// ---- WebSocket Server (Browser Pit-Wall <-> Node Backend) ----
const wss = new WebSocketServer({ server });

function broadcast(payload) {
  const raw = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(raw);
    }
  }
}

// Forward AI Race Engineer events to all connected dashboard clients
engineer.on('status', (status) => broadcast({ type: 'ai_status', status }));
engineer.on('audio_out', (chunk) => broadcast({ type: 'audio_out', data: chunk.data }));
engineer.on('tts_speak', async (payload) => {
  const mp3 = await synthesizeNeuralMp3(payload.text, runtimeConfig.ecoVoice, {
    rate: payload.rate || '+5%',
    pitch: payload.pitch || '+0Hz',
  });
  if (mp3) {
    broadcast({ type: 'tts_audio', data: mp3.toString('base64'), text: payload.text });
  } else {
    broadcast({ type: 'tts_speak', text: payload.text });
  }
});
engineer.on('session_configured', ({ trackId, trackName, mode, modeLabel }) => {
  if (trackId !== null && trackId !== undefined) {
    simulator.setCircuit(trackId);
  }
  if (mode) {
    simulator.setSessionMode(mode);
  }
  broadcast({
    type: 'telemetry',
    state: raceState.getSnapshot(),
    simulatorRunning: simulator.running,
  });
  const parts = [];
  if (trackName) parts.push(`Circuito: ${trackName}`);
  if (modeLabel && modeLabel !== 'Sin sesión') parts.push(`Modo: ${modeLabel}`);
  if (parts.length) {
    broadcast({
      type: 'log',
      level: 'info',
      message: `Configuración automática por voz → ${parts.join(' · ')}.`,
    });
  }
});
engineer.on('interrupted', () => broadcast({ type: 'audio_interrupt' }));
engineer.on('turn_complete', () => broadcast({ type: 'turn_complete' }));
engineer.on('transcript_delta', (t) => broadcast({ type: 'transcript_delta', ...t }));
engineer.on('transcript_final', (t) => broadcast({ type: 'transcript_final', ...t }));
engineer.on('log', (l) => broadcast({ type: 'log', ...l }));
engineer.on('error_event', (msg) => broadcast({ type: 'error', message: msg }));

// Notify dashboard when F1 25 loads a new circuit
raceState.on('circuit_changed', ({ trackId, profile }) => {
  if (profile) {
    broadcast({
      type: 'log',
      level: 'info',
      message: `Circuito detectado: ${profile.name} · Ref real F1: Ritmo ${Math.floor(profile.realRacePaceMs / 60000)}:${((profile.realRacePaceMs % 60000) / 1000).toFixed(1)} · Boxes ~${profile.pitLossGreenSec}s.`,
    });
  }
});

// Forward Proactive Alerts from F1 telemetry to AI Race Engineer & Dashboard
raceState.on('proactive_alert', (alert) => {
  broadcast({ type: 'proactive_alert', alert });
  if (engineer.connected) {
    engineer.sendProactiveAlert(alert);
  }
});

// Broadcast telemetry snapshot to dashboard at 10Hz
setInterval(() => {
  if (wss.clients.size === 0) return;
  broadcast({
    type: 'telemetry',
    state: raceState.getSnapshot(),
    simulatorRunning: simulator.running,
  });
}, 100);

wss.on('connection', (ws) => {
  // Send initial snapshot + AI status immediately
  ws.send(
    JSON.stringify({
      type: 'init',
      state: raceState.getSnapshot(),
      aiStatus: engineer.getStatus(),
      simulatorRunning: simulator.running,
      udpPort: UDP_PORT,
    })
  );

  ws.on('message', async (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      switch (msg.type) {
        case 'ai_connect':
          try {
            await engineer.connect({
              apiKey: msg.apiKey || runtimeConfig.apiKey,
              radioEngine: msg.radioEngine || runtimeConfig.radioEngine,
              model: msg.model || runtimeConfig.model,
              voiceName: msg.voiceName || runtimeConfig.voiceName,
              ecoVoice: msg.ecoVoice || runtimeConfig.ecoVoice,
              personality: msg.personality || runtimeConfig.personality,
              engineerName: msg.engineerName || runtimeConfig.engineerName,
            });
          } catch (err) {
            ws.send(JSON.stringify({ type: 'error', message: err.message }));
          }
          break;

        case 'set_radio_engine':
          if (msg.engine === 'eco' || msg.engine === 'live') {
            const wasConn = engineer.connected;
            if (wasConn) await engineer.disconnect(true);
            runtimeConfig.radioEngine = msg.engine;
            engineer.config.radioEngine = msg.engine;
            saveEnvConfig(runtimeConfig);
            broadcast({ type: 'ai_status', status: engineer.getStatus() });
            broadcast({
              type: 'log',
              level: 'info',
              message:
                msg.engine === 'eco'
                  ? 'Motor cambiado a ECO (gemini-3.5-flash-lite · ahorro extremo de tokens). Pulsa Conectar Radio IA.'
                  : 'Motor cambiado a LIVE (gemini-3.8-live · voz nativa). Pulsa Conectar Radio IA.',
            });
          }
          break;

        case 'set_session_mode':
          if (msg.mode) {
            const info = raceState.setManualSessionMode(msg.mode);
            if (info) {
              simulator.setSessionMode(info.mode);
              broadcast({
                type: 'telemetry',
                state: raceState.getSnapshot(),
                simulatorRunning: simulator.running,
              });
              broadcast({
                type: 'log',
                level: 'info',
                message: `Modo pre-configurado: ${info.label}.`,
              });
            }
          }
          break;

        case 'study_circuit':
          if (msg.trackId !== undefined) {
            const profile = raceState.setStudiedTrack(msg.trackId);
            if (profile) {
              simulator.setCircuit(profile.id);
              broadcast({
                type: 'telemetry',
                state: raceState.getSnapshot(),
                simulatorRunning: simulator.running,
              });
              if (msg.briefing) {
                engineer.requestCircuitBriefing(profile.id).catch((err) => {
                  ws.send(JSON.stringify({ type: 'error', message: err.message }));
                });
              }
            }
          }
          break;

        case 'ai_disconnect':
          await engineer.disconnect(true);
          break;

        case 'audio_in':
          if (msg.data) {
            engineer.sendAudioChunk(msg.data);
          }
          break;

        case 'audio_stream_end':
          engineer.sendAudioStreamEnd();
          break;

        case 'driver_text':
          if (msg.text) {
            engineer.sendDriverText(msg.text);
          }
          break;

        case 'sim_toggle':
          if (msg.enabled) {
            simulator.start();
            broadcast({ type: 'log', level: 'info', message: 'Simulador de telemetría F1 25 activado (Interlagos).' });
          } else {
            simulator.stop();
            raceState.reset();
            broadcast({ type: 'log', level: 'info', message: 'Simulador detenido. Esperando UDP real de F1 25.' });
          }
          broadcast({
            type: 'telemetry',
            state: raceState.getSnapshot(),
            simulatorRunning: simulator.running,
          });
          break;

        case 'sim_trigger':
          if (!simulator.running) {
            simulator.start();
          }
          simulator.triggerScenario(msg.action);
          break;

        case 'set_proactive':
          runtimeConfig.proactiveEnabled = Boolean(msg.enabled);
          raceState.proactiveEnabled = runtimeConfig.proactiveEnabled;
          break;

        case 'set_spotter':
          runtimeConfig.spotterEnabled = Boolean(msg.enabled);
          raceState.spotterEnabled = runtimeConfig.spotterEnabled;
          broadcast({
            type: 'log',
            level: 'info',
            message: runtimeConfig.spotterEnabled
              ? 'Spotter de cercanía (delante/atrás) activado.'
              : 'Spotter de cercanía desactivado.',
          });
          break;

        case 'set_multiplayer_quiet':
          runtimeConfig.multiplayerQuietMode = Boolean(msg.enabled);
          raceState.multiplayerQuietMode = runtimeConfig.multiplayerQuietMode;
          broadcast({
            type: 'log',
            level: 'info',
            message: runtimeConfig.multiplayerQuietMode
              ? 'Modo Multijugador Anti-Fatiga ACTIVADO: solo Spotter delante/atrás + emergencias críticas y respuestas ultra-cortas.'
              : 'Modo Multijugador Anti-Fatiga desactivado: alertas completas restauradas.',
          });
          break;

        case 'silence_radio':
          engineer.silenceNow('botón Callar / volante');
          break;

        case 'resume_radio':
          engineer.resumeRadio();
          break;

        case 'speaking_state':
          // Relay real-time audio playback / mic speaking state to OBS & in-game overlays
          broadcast({
            type: 'speaking_state',
            role: msg.role === 'driver' ? 'driver' : 'engineer',
            active: Boolean(msg.active),
            level: Number(msg.level || 0),
          });
          break;

        case 'overlay_test':
          broadcast({ type: 'overlay_test' });
          break;

        default:
          break;
      }
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', message: `Mensaje inválido: ${err.message}` }));
    }
  });
});

server.listen(HTTP_PORT, () => {
  console.log('==============================================================');
  console.log(`  F1 25 AI RACE ENGINEER (${runtimeConfig.engineerName})`);
  console.log(`  Pit-Wall Dashboard: http://localhost:${HTTP_PORT}`);
  console.log(`  Telemetría UDP F1 25: Puerto ${UDP_PORT}`);
  console.log(`  Gemini API Key: ${runtimeConfig.apiKey ? 'Configurada' : 'Pendiente (configúrala en el dashboard o en .env)'}`);
  console.log('==============================================================');
});
