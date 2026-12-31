// Pit-Wall Dashboard Frontend Controller (Dual Radio Engine: ECO + LIVE + Pre-Race Circuit Study vs Real F1)
import { TeamRadioAudioEngine } from '/audio.js';

const $ = (id) => document.getElementById(id);

let ws = null;
let aiStatus = {
  connected: false,
  connecting: false,
  isSpeaking: false,
  hasApiKey: false,
  radioEngine: 'eco',
  engineerName: 'Marco',
  tokenStats: { sessionTotalTokens: 0, lastTurnTokens: 0, turnsCount: 0 },
};
let simRunning = false;
let currentUdpPort = 20779;
let mpLobbyNotified = false;
let driverLevel = 0;
let engineerLevel = 0;
let liveDeltaEl = { driver: null, engineer: null };
let circuitsLoaded = false;

const audioEngine = new TeamRadioAudioEngine({
  onMicChunk: (base64Pcm) => {
    if (ws?.readyState === 1 && aiStatus.connected && aiStatus.radioEngine === 'live') {
      ws.send(JSON.stringify({ type: 'audio_in', data: base64Pcm }));
    }
  },
  onSpeechEnd: () => {
    if (ws?.readyState === 1 && aiStatus.connected && aiStatus.radioEngine === 'live') {
      ws.send(JSON.stringify({ type: 'audio_stream_end' }));
    }
  },
  onEcoTranscript: (spokenText) => {
    if (ws?.readyState === 1 && aiStatus.connected && aiStatus.radioEngine === 'eco') {
      ws.send(JSON.stringify({ type: 'driver_text', text: spokenText }));
    }
  },
  onInstantStop: (phrase) => {
    audioEngine.interruptPlayback();
    if (ws?.readyState === 1) {
      ws.send(JSON.stringify({ type: 'driver_text', text: phrase || 'para' }));
    }
  },
  onSpeakingState: (role, active, level) => {
    if (ws?.readyState === 1) {
      ws.send(JSON.stringify({ type: 'speaking_state', role, active, level }));
    }
  },
  onLevel: (who, level) => {
    if (who === 'driver') driverLevel = level;
    else engineerLevel = level;
  },
});

// ---- WebSocket Connection ----
function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);

  ws.onopen = () => {
    loadConfig();
    loadCircuits();
  };

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    switch (msg.type) {
      case 'init':
        currentUdpPort = msg.udpPort || 20779;
        $('guideUdpPort').textContent = currentUdpPort;
        updateSimButton(msg.simulatorRunning);
        updateAiStatus(msg.aiStatus);
        renderTelemetry(msg.state);
        break;

      case 'telemetry':
        updateSimButton(msg.simulatorRunning);
        renderTelemetry(msg.state);
        break;

      case 'ai_status':
        updateAiStatus(msg.status);
        break;

      case 'audio_out':
        audioEngine.enqueuePcm24k(msg.data);
        break;

      case 'tts_audio':
        audioEngine.playNeuralMp3(msg.data, msg.text);
        break;

      case 'tts_speak':
        audioEngine.speakEcoTts(msg.text);
        break;

      case 'audio_interrupt':
        audioEngine.interruptPlayback();
        break;

      case 'turn_complete':
        audioEngine.finishTurn();
        break;

      case 'transcript_delta':
        updateLiveTranscript(msg.role, msg.text);
        break;

      case 'transcript_final':
        finalizeLiveTranscript(msg.role, msg.text, msg.lap, msg.mood);
        break;

      case 'proactive_alert':
        addMessage('alert', `ALERTA TELEMETRÍA · ${msg.alert.category.toUpperCase()}`, msg.alert.summary);
        break;

      case 'log':
        addMessage('system', 'SISTEMA', msg.message);
        break;

      case 'error':
        addMessage('alert', 'ERROR RADIO IA', msg.message);
        break;

      default:
        break;
    }
  };

  ws.onclose = () => {
    setTimeout(connectWS, 1500);
  };
}

// ---- Load Circuits Catalog ----
async function loadCircuits() {
  if (circuitsLoaded) return;
  try {
    const res = await fetch('/api/circuits');
    const data = await res.json();
    const sel = $('circuitSelect');
    sel.innerHTML = data.circuits
      .map((c) => `<option value="${c.id}">${c.name} (${c.country})</option>`)
      .join('');
    if (data.activeTrackId !== undefined) {
      sel.value = String(data.activeTrackId);
    }
    circuitsLoaded = true;
  } catch {
    // Ignore transient fetch errors
  }
}

$('circuitSelect').addEventListener('change', (e) => {
  const trackId = Number(e.target.value);
  if (ws?.readyState === 1) {
    ws.send(JSON.stringify({ type: 'study_circuit', trackId, briefing: false }));
  }
});

$('briefingBtn').addEventListener('click', () => {
  const trackId = Number($('circuitSelect').value);
  if (ws?.readyState === 1) {
    ws.send(JSON.stringify({ type: 'study_circuit', trackId, briefing: true }));
  }
});

// ---- Load & Save Settings ----
async function loadConfig() {
  try {
    const res = await fetch('/api/config');
    const cfg = await res.json();
    $('engineerNameInput').value = cfg.engineerName || 'Marco';
    $('voiceSelect').value = cfg.voiceName || 'Aoede';
    if ($('ecoVoiceSelect')) $('ecoVoiceSelect').value = cfg.ecoVoice || 'es-MX-DaliaNeural';
    if ($('personalitySelect')) $('personalitySelect').value = cfg.personality || 'dynamic';
    $('radioEngineSelect').value = cfg.radioEngine || 'eco';
    $('alertPrioritySelect').value = cfg.alertMinPriority || 'high';
    $('modelSelect').value = cfg.model || 'gemini-3.8-live';
    $('proactiveToggle').checked = cfg.proactiveEnabled !== false;
    if ($('spotterToggle')) $('spotterToggle').checked = cfg.spotterEnabled !== false;
    updateLobbyModeUi(Boolean(cfg.multiplayerQuietMode));
    audioEngine.setWakeWord($('wakeWordToggle')?.checked || false, cfg.engineerName || 'Marco');
    $('engineerTitle').textContent = `${cfg.engineerName || 'Marco'} · Ingeniero de Carrera`;
    $('engineerAvatar').textContent = (cfg.engineerName || 'M')[0].toUpperCase();

    if (cfg.hasApiKey) {
      $('apiKeyStatus').innerHTML = `API Key guardada: <code>${cfg.apiKeyMasked}</code> (deja el campo vacío si no quieres cambiarla).`;
    } else {
      $('apiKeyStatus').innerHTML =
        'Sin API Key todavía. Consíguela gratis en <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>.';
    }
  } catch {
    // Ignore transient fetch errors
  }
}

$('settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    apiKey: $('apiKeyInput').value.trim(),
    engineerName: $('engineerNameInput').value.trim() || 'Marco',
    voiceName: $('voiceSelect').value,
    ecoVoice: $('ecoVoiceSelect') ? $('ecoVoiceSelect').value : 'es-MX-DaliaNeural',
    personality: $('personalitySelect') ? $('personalitySelect').value : 'dynamic',
    radioEngine: $('radioEngineSelect').value,
    alertMinPriority: $('alertPrioritySelect').value,
    model: $('modelSelect').value,
    proactiveEnabled: $('proactiveToggle').checked,
  };
  const res = await fetch('/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (data.ok) {
    $('apiKeyInput').value = '';
    await loadConfig();
    closeModal('settingsModal');
    addMessage(
      'system',
      'AJUSTES',
      `Guardado: ${payload.engineerName} · Motor ${payload.radioEngine.toUpperCase()} · Alertas ${payload.alertMinPriority}.`
    );
  }
});

// ---- Radio Engine Quick Switch (ECO vs LIVE) ----
$('engineEcoBtn').addEventListener('click', () => {
  if (aiStatus.radioEngine === 'eco') return;
  audioEngine.stopMicrophone();
  audioEngine.interruptPlayback();
  ws.send(JSON.stringify({ type: 'set_radio_engine', engine: 'eco' }));
});

$('engineLiveBtn').addEventListener('click', () => {
  if (aiStatus.radioEngine === 'live') return;
  audioEngine.stopMicrophone();
  audioEngine.interruptPlayback();
  ws.send(JSON.stringify({ type: 'set_radio_engine', engine: 'live' }));
});

// ---- AI Radio Connect / Disconnect ----
$('connectRadioBtn').addEventListener('click', async () => {
  if (aiStatus.connected) {
    ws.send(JSON.stringify({ type: 'ai_disconnect' }));
    audioEngine.stopMicrophone();
    audioEngine.interruptPlayback();
    return;
  }

  if (!aiStatus.hasApiKey) {
    openModal('settingsModal');
    addMessage('alert', 'FALTA API KEY', 'Ingresa tu Google Gemini API Key en Ajustes antes de conectar la radio.');
    return;
  }

  const isEco = (aiStatus.radioEngine || 'eco') === 'eco';
  audioEngine.ecoMode = isEco;

  try {
    await audioEngine.startMicrophone();
    if (isEco) {
      audioEngine.startEcoVoiceRecognition();
    }
  } catch (err) {
    addMessage('alert', 'MICRÓFONO', `Voz por micrófono limitada (${err.message}). Puedes usar los botones rápidos y texto.`);
  }

  $('connectRadioBtn').disabled = true;
  $('connectRadioBtn').textContent = 'Conectando...';
  ws.send(JSON.stringify({ type: 'ai_connect', radioEngine: aiStatus.radioEngine || 'eco' }));
});

function updateAiStatus(status) {
  aiStatus = status;
  const isEco = (status.radioEngine || 'eco') === 'eco';
  audioEngine.ecoMode = isEco;

  $('engineEcoBtn').classList.toggle('active', isEco);
  $('engineLiveBtn').classList.toggle('active', !isEco);

  const ts = status.tokenStats || { sessionTotalTokens: 0, lastTurnTokens: 0, turnsCount: 0 };
  $('tokenMeter').textContent = `Motor: ${isEco ? 'ECO (Flash-Lite)' : 'LIVE (3.8)'} · Tokens sesión: ${ts.sessionTotalTokens.toLocaleString()} (último: ${ts.lastTurnTokens})`;

  const pill = $('aiPill');
  const btn = $('connectRadioBtn');
  const avatar = $('engineerAvatar');

  btn.disabled = status.connecting;
  const engName = status.engineerName || 'Marco';
  audioEngine.setWakeWord($('wakeWordToggle')?.checked || false, engName);
  $('engineerTitle').textContent = `${engName} · Ingeniero de Carrera`;
  avatar.textContent = engName[0].toUpperCase();
  const stopBtn = $('stopVoiceBtn');
  if (stopBtn) {
    stopBtn.textContent = status.silenced ? 'Reactivar Voz' : 'Callar [ESC]';
    stopBtn.classList.toggle('active', Boolean(status.silenced));
  }
  const textInput = $('textRadioInput');
  if (textInput) {
    textInput.placeholder = `Escribe por radio a ${engName} (Enter para enviar)...`;
  }

  pill.classList.remove('live', 'speaking');
  avatar.classList.remove('speaking');

  if (status.connecting) {
    $('aiPillText').textContent = 'Conectando Radio IA...';
    btn.textContent = 'Conectando...';
    btn.classList.remove('connected');
    $('radioStateText').textContent = `Estableciendo canal ${isEco ? 'ECO' : 'Gemini 3.8 Live'}...`;
    $('waveBadge').textContent = 'CONECTANDO...';
  } else if (status.connected) {
    btn.textContent = 'Desconectar Radio';
    btn.classList.add('connected');
    if (status.silenced) {
      $('aiPillText').textContent = 'Radio Silenciada (di "vuelve")';
      $('radioStateText').textContent = 'SILENCIADA · Di "vuelve", haz una pregunta o pulsa Reactivar Voz';
      $('waveBadge').textContent = 'SILENCIADA';
    } else if (status.isSpeaking) {
      pill.classList.add('speaking');
      avatar.classList.add('speaking');
      $('aiPillText').textContent = `${status.engineerName} transmitiendo...`;
      $('radioStateText').textContent = `${status.engineerName} está hablando por radio...`;
      $('waveBadge').textContent = 'TRANSMITIENDO';
    } else {
      pill.classList.add('live');
      const wakeInfo = audioEngine.wakeWordEnabled ? ` · Di "${engName}" o "Radio"` : '';
      $('aiPillText').textContent = isEco ? 'Radio ECO Activa (Ahorro)' : `Radio LIVE Activa (${status.voiceName})`;
      $('radioStateText').textContent = audioEngine.pttMode
        ? 'Canal listo · Mantén ESPACIO o botón MOZA para hablar'
        : isEco
        ? `Canal ECO abierto${wakeInfo} (di "para" para callar)`
        : 'Canal LIVE abierto · VAD con puerta de ruido activa';
      $('waveBadge').textContent = audioEngine.pttMode ? 'PTT LISTO' : audioEngine.wakeWordEnabled ? 'PALABRA CLAVE' : isEco ? 'ECO LISTO' : 'ESCUCHANDO';
    }
  } else {
    $('aiPillText').textContent = 'Radio IA Desconectada';
    btn.textContent = 'Conectar Radio IA';
    btn.classList.remove('connected');
    $('radioStateText').textContent = 'Presiona "Conectar Radio IA" para hablar por voz en vivo';
    $('waveBadge').textContent = 'RADIO EN ESPERA';
  }
}

// ---- Radio Mode (Open Mic vs Push-to-Talk) & Switches ----
function setPttMode(isPtt) {
  audioEngine.pttMode = isPtt;
  $('modeOpenBtn').classList.toggle('active', !isPtt);
  $('modePttBtn').classList.toggle('active', isPtt);
  $('pttHoldBtn').classList.toggle('hidden', !isPtt);
  updateAiStatus(aiStatus);
}

$('modeOpenBtn').addEventListener('click', () => setPttMode(false));
$('modePttBtn').addEventListener('click', () => setPttMode(true));

function startPtt() {
  if (!audioEngine.pttMode || audioEngine.pttActive || !aiStatus.connected) return;
  audioEngine.pttActive = true;
  $('pttHoldBtn').classList.add('transmitting');
  $('pttHoldBtn').textContent = 'TRANSMITIENDO AL MURO...';
  audioEngine.playRadioBeep('start');
}

function stopPtt() {
  if (!audioEngine.pttActive) return;
  audioEngine.pttActive = false;
  $('pttHoldBtn').classList.remove('transmitting');
  $('pttHoldBtn').textContent = 'MANTÉN PARA HABLAR (ESPACIO)';
  if (ws?.readyState === 1 && aiStatus.radioEngine === 'live') {
    ws.send(JSON.stringify({ type: 'audio_stream_end' }));
  }
}

$('pttHoldBtn').addEventListener('mousedown', startPtt);
$('pttHoldBtn').addEventListener('mouseup', stopPtt);
$('pttHoldBtn').addEventListener('mouseleave', stopPtt);
$('pttHoldBtn').addEventListener('touchstart', (e) => { e.preventDefault(); startPtt(); });
$('pttHoldBtn').addEventListener('touchend', stopPtt);

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    triggerInstantSilence();
    return;
  }
  if (e.code === 'Space' && audioEngine.pttMode && document.activeElement.tagName !== 'INPUT') {
    e.preventDefault();
    startPtt();
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && audioEngine.pttMode && document.activeElement.tagName !== 'INPUT') {
    e.preventDefault();
    stopPtt();
  }
});

function triggerInstantSilence() {
  audioEngine.interruptPlayback();
  if (ws?.readyState === 1) {
    ws.send(JSON.stringify({ type: 'speaking_state', role: 'engineer', active: false, level: 0 }));
    ws.send(JSON.stringify({ type: 'silence_radio' }));
  }
}

$('muteBtn').addEventListener('click', () => {
  audioEngine.micMuted = !audioEngine.micMuted;
  $('muteBtn').textContent = audioEngine.micMuted ? 'Mic: MUTE' : 'Mic: ON';
  $('muteBtn').classList.toggle('active', audioEngine.micMuted);
  if (audioEngine.micMuted && ws?.readyState === 1 && aiStatus.radioEngine === 'live') {
    ws.send(JSON.stringify({ type: 'audio_stream_end' }));
  }
});

$('stopVoiceBtn')?.addEventListener('click', () => {
  if (aiStatus.silenced) {
    if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'resume_radio' }));
  } else {
    triggerInstantSilence();
  }
});

let lobbyModeActive = false;
function updateLobbyModeUi(enabled) {
  lobbyModeActive = Boolean(enabled);
  const btn = $('lobbyModeBtn');
  if (btn) {
    btn.textContent = lobbyModeActive ? 'Modo Lobby: ON' : 'Modo Lobby: OFF';
    btn.classList.toggle('active', lobbyModeActive);
  }
}

$('lobbyModeBtn')?.addEventListener('click', () => {
  const next = !lobbyModeActive;
  updateLobbyModeUi(next);
  // In Multiplayer Lobby Mode: enable Wake-Word (ignores lobby chat & in-game engineer), keep Spotter ON, lower volume gently
  if ($('wakeWordToggle')) {
    $('wakeWordToggle').checked = next;
    audioEngine.setWakeWord(next, aiStatus.engineerName || 'Marco');
  }
  if (next && $('spotterToggle')) {
    $('spotterToggle').checked = true;
    if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'set_spotter', enabled: true }));
  }
  if (next && $('volSlider')) {
    $('volSlider').value = '0.72';
    audioEngine.setVolume(0.72);
  }
  if (ws?.readyState === 1) {
    ws.send(JSON.stringify({ type: 'set_multiplayer_quiet', enabled: next }));
  }
  updateAiStatus(aiStatus);
});

$('spotterToggle')?.addEventListener('change', (e) => {
  if (ws?.readyState === 1) {
    ws.send(JSON.stringify({ type: 'set_spotter', enabled: e.target.checked }));
  }
});

$('wakeWordToggle')?.addEventListener('change', (e) => {
  audioEngine.setWakeWord(e.target.checked, aiStatus.engineerName || 'Marco');
  updateAiStatus(aiStatus);
  addMessage(
    'system',
    'FILTRO DE VOZ',
    e.target.checked
      ? `Palabra Clave ACTIVADA: solo responderá si dices "${aiStatus.engineerName || 'Marco'}", "Radio" o "Ingeniera" (o si dices "para"/"cállate").`
      : 'Palabra Clave desactivada: escucha abierta normal.'
  );
});

// ---- MOZA Steering Wheel / Gamepad API Support (PTT + Instant Stop buttons!) ----
const wheelBindings = {
  ptt: JSON.parse(localStorage.getItem('f1_wheel_ptt') || 'null'), // { gpId, btn }
  stop: JSON.parse(localStorage.getItem('f1_wheel_stop') || 'null'),
};
let listeningForBind = null; // 'ptt' | 'stop' | null
let prevWheelPtt = false;
let prevWheelStop = false;

function refreshWheelBindLabels() {
  const pttBtn = $('bindWheelPttBtn');
  const stopBtn = $('bindWheelStopBtn');
  if (pttBtn) {
    pttBtn.textContent = listeningForBind === 'ptt'
      ? 'Pulsa un botón en tu MOZA...'
      : wheelBindings.ptt !== null
      ? `Volante PTT: Botón #${wheelBindings.ptt.btn}`
      : 'Volante PTT: Sin asignar';
  }
  if (stopBtn) {
    stopBtn.textContent = listeningForBind === 'stop'
      ? 'Pulsa un botón en tu MOZA...'
      : wheelBindings.stop !== null
      ? `Volante Callar: Botón #${wheelBindings.stop.btn}`
      : 'Volante Callar: Sin asignar';
  }
}

$('bindWheelPttBtn')?.addEventListener('click', () => {
  listeningForBind = listeningForBind === 'ptt' ? null : 'ptt';
  refreshWheelBindLabels();
});
$('bindWheelStopBtn')?.addEventListener('click', () => {
  listeningForBind = listeningForBind === 'stop' ? null : 'stop';
  refreshWheelBindLabels();
});
refreshWheelBindLabels();

function pollSteeringWheel() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) {
    if (!gp || !gp.buttons) continue;

    if (listeningForBind) {
      for (let i = 0; i < gp.buttons.length; i++) {
        if (gp.buttons[i]?.pressed) {
          wheelBindings[listeningForBind] = { gpId: gp.id, btn: i };
          localStorage.setItem(`f1_wheel_${listeningForBind}`, JSON.stringify(wheelBindings[listeningForBind]));
          const which = listeningForBind;
          listeningForBind = null;
          refreshWheelBindLabels();
          if ($('wheelBindStatus')) {
            $('wheelBindStatus').textContent = `¡Asignado Botón #${i} de "${gp.id.slice(0, 28)}" para ${which === 'ptt' ? 'Hablar (PTT)' : 'Callar al instante'}!`;
          }
          if (which === 'ptt') setPttMode(true);
          break;
        }
      }
      continue;
    }

    if (wheelBindings.ptt && gp.id === wheelBindings.ptt.gpId) {
      const pressed = Boolean(gp.buttons[wheelBindings.ptt.btn]?.pressed);
      if (pressed && !prevWheelPtt) {
        if (!audioEngine.pttMode) setPttMode(true);
        startPtt();
      } else if (!pressed && prevWheelPtt) {
        stopPtt();
      }
      prevWheelPtt = pressed;
    }

    if (wheelBindings.stop && gp.id === wheelBindings.stop.gpId) {
      const pressed = Boolean(gp.buttons[wheelBindings.stop.btn]?.pressed);
      if (pressed && !prevWheelStop) {
        triggerInstantSilence();
      }
      prevWheelStop = pressed;
    }
  }
  requestAnimationFrame(pollSteeringWheel);
}
if (typeof navigator !== 'undefined' && 'getGamepads' in navigator) {
  requestAnimationFrame(pollSteeringWheel);
}

$('volSlider')?.addEventListener('input', (e) => {
  audioEngine.setVolume(e.target.value);
});

$('vadSlider').addEventListener('input', (e) => {
  audioEngine.setVadThreshold(e.target.value);
});

$('testVoiceBtn')?.addEventListener('click', async () => {
  const btn = $('testVoiceBtn');
  const voice = $('ecoVoiceSelect')?.value || 'es-MX-DaliaNeural';
  const name = $('engineerNameInput')?.value?.trim() || 'tu ingeniera';
  btn.disabled = true;
  btn.textContent = 'Probando...';
  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        voice,
        text: `Hola, soy ${name}, tu ingeniera de carrera. Radio clara y lista para salir a pista.`,
      }),
    });
    if (!res.ok) throw new Error('Error generando voz');
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    await audioEngine.playNeuralMp3(btoa(bin), '');
  } catch {
    audioEngine.speakEcoTts(`Hola, soy ${name}, tu ingeniera de carrera.`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Probar Voz';
  }
});

$('radioFxToggle').addEventListener('change', (e) => {
  audioEngine.setRadioFx(e.target.checked);
});

$('proactiveToggle').addEventListener('change', (e) => {
  if (ws?.readyState === 1) {
    ws.send(JSON.stringify({ type: 'set_proactive', enabled: e.target.checked }));
  }
});

// ---- Quick Radio Prompts & Text Input ----
document.querySelectorAll('.chip[data-prompt]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!aiStatus.connected) {
      addMessage('alert', 'RADIO DESCONECTADA', 'Primero conecta la Radio IA para hablar con tu ingeniero.');
      return;
    }
    ws.send(JSON.stringify({ type: 'driver_text', text: btn.dataset.prompt }));
  });
});

$('textRadioForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('textRadioInput').value.trim();
  if (!text) return;
  if (!aiStatus.connected) {
    addMessage('alert', 'RADIO DESCONECTADA', 'Conecta la Radio IA antes de enviar mensajes.');
    return;
  }
  ws.send(JSON.stringify({ type: 'driver_text', text }));
  $('textRadioInput').value = '';
});

// ---- Simulator Controls ----
function updateSimButton(running) {
  simRunning = Boolean(running);
  const btn = $('simToggleBtn');
  btn.textContent = simRunning ? 'Simulador Demo: ON' : 'Simulador Demo: OFF';
  btn.classList.toggle('active', simRunning);
}

$('simToggleBtn').addEventListener('click', () => {
  ws.send(JSON.stringify({ type: 'sim_toggle', enabled: !simRunning }));
});

document.querySelectorAll('.sim-btn[data-sim]').forEach((btn) => {
  btn.addEventListener('click', () => {
    ws.send(JSON.stringify({ type: 'sim_trigger', action: btn.dataset.sim }));
  });
});

// ---- Modals ----
function openModal(id) { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }

$('settingsBtn').addEventListener('click', () => openModal('settingsModal'));
$('guideBtn').addEventListener('click', () => openModal('guideModal'));
$('overlayBtn')?.addEventListener('click', () => {
  const origin = location.origin;
  if ($('obsAutoUrl')) $('obsAutoUrl').value = `${origin}/overlay.html`;
  if ($('obsAlwaysUrl')) $('obsAlwaysUrl').value = `${origin}/overlay.html?always=1`;
  openModal('overlayModal');
});

document.querySelectorAll('[data-copy]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const input = $(btn.dataset.copy);
    if (!input) return;
    try {
      await navigator.clipboard.writeText(input.value);
      const orig = btn.textContent;
      btn.textContent = '¡Copiado!';
      setTimeout(() => { btn.textContent = orig; }, 1400);
    } catch {
      input.select();
    }
  });
});

$('testOverlayBtn')?.addEventListener('click', () => {
  if (ws?.readyState === 1) {
    ws.send(JSON.stringify({ type: 'overlay_test' }));
    addMessage('system', 'OVERLAY', 'Animación de prueba enviada al Overlay de OBS / Juego.');
  }
});

$('launchFloatingOverlayBtn')?.addEventListener('click', async () => {
  const btn = $('launchFloatingOverlayBtn');
  btn.disabled = true;
  btn.textContent = 'Abriendo ventana flotante...';
  try {
    const res = await fetch('/api/launch-overlay', { method: 'POST' });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'No se pudo abrir');
    addMessage('system', 'OVERLAY', 'Ventana flotante fijada siempre encima (TopMost). Pon F1 25 en "Ventana sin bordes".');
  } catch (err) {
    addMessage('alert', 'OVERLAY', err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Abrir Ventana Flotante sobre F1 25';
  }
});

document.querySelectorAll('[data-close]').forEach((el) => {
  el.addEventListener('click', () => closeModal(el.dataset.close));
});

// ---- Transcript Rendering ----
function addMessage(cls, meta, text) {
  const box = $('transcriptBox');
  const div = document.createElement('div');
  div.className = `msg ${cls}`;
  div.innerHTML = `<span class="msg-meta"></span><p></p>`;
  div.querySelector('.msg-meta').textContent = meta;
  div.querySelector('p').textContent = text;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
  while (box.children.length > 60) {
    box.removeChild(box.firstChild);
  }
}

function updateLiveTranscript(role, text) {
  const box = $('transcriptBox');
  if (!liveDeltaEl[role]) {
    const div = document.createElement('div');
    div.className = `msg ${role}`;
    div.innerHTML = `<span class="msg-meta"></span><p></p>`;
    div.querySelector('.msg-meta').textContent =
      role === 'driver' ? 'PILOTO (EN VIVO...)' : `${(aiStatus.engineerName || 'MARCO').toUpperCase()} (EN VIVO...)`;
    box.appendChild(div);
    liveDeltaEl[role] = div;
  }
  liveDeltaEl[role].querySelector('p').textContent = text;
  box.scrollTop = box.scrollHeight;
}

function finalizeLiveTranscript(role, text, lap, mood = '') {
  const lapTag = lap > 0 ? ` · VUELTA ${lap}` : '';
  const moodTag = role === 'engineer' && mood ? ` · ${mood.toUpperCase()}` : '';
  const meta = role === 'driver' ? `PILOTO${lapTag}` : `${(aiStatus.engineerName || 'MARCO').toUpperCase()}${lapTag}${moodTag}`;
  if (liveDeltaEl[role]) {
    liveDeltaEl[role].querySelector('.msg-meta').textContent = meta;
    liveDeltaEl[role].querySelector('p').textContent = text;
    liveDeltaEl[role] = null;
  } else {
    addMessage(role, meta, text);
  }
}

// ---- Telemetry & Reality Comparison Renderer ----
function wearColor(pct) {
  if (pct >= 72) return '#e10600';
  if (pct >= 52) return '#f97316';
  if (pct >= 30) return '#ffd12e';
  return '#22c55e';
}

function renderCorner(elId, corner) {
  const box = $(elId);
  const pct = Math.round(corner.wear);
  box.querySelector('.wear-pct').textContent = `${pct}%`;
  const bar = box.querySelector('.wear-bar');
  bar.style.width = `${Math.min(100, pct)}%`;
  bar.style.background = wearColor(pct);
  box.querySelector('.tyre-temps').textContent = `Int: ${corner.innerTemp}° · Sup: ${corner.surfaceTemp}° · Fr: ${corner.brakeTemp}°`;
}

function renderDamagePill(elId, label, pct) {
  const el = $(elId);
  el.textContent = `${label}: ${pct}%`;
  el.classList.remove('warn', 'crit');
  if (pct >= 25) el.classList.add('crit');
  else if (pct >= 10) el.classList.add('warn');
}

function fmtSignedSec(val) {
  if (val === null || val === undefined) return '--';
  const sign = val >= 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}s`;
}

function renderReality(r) {
  if (!r) return;
  const sel = $('circuitSelect');
  if (circuitsLoaded && document.activeElement !== sel && sel.value !== String(r.circuitId)) {
    sel.value = String(r.circuitId);
  }

  $('realityAxleBadge').textContent = `Eje límite: ${r.limitingAxle}`;
  $('realRacePaceVal').textContent = r.realRacePaceFormatted;

  const deltaEl = $('vsRealRaceDelta');
  if (r.paceDeltaVsRealRaceSec !== null) {
    deltaEl.textContent = `Tu delta: ${fmtSignedSec(r.paceDeltaVsRealRaceSec)}`;
    deltaEl.style.color = r.paceDeltaVsRealRaceSec <= 0 ? '#22c55e' : '#ffd12e';
  } else {
    deltaEl.textContent = 'Tu delta: esperando vuelta';
    deltaEl.style.color = '';
  }

  $('realPoleVal').textContent = r.realPoleFormatted;
  $('realSpeedTrapVal').textContent = r.playerMaxSpeedKmh > 100
    ? `Punta: ${r.playerMaxSpeedKmh} / ${r.realSpeedTrapKmh} km/h`
    : `Punta real: ${r.realSpeedTrapKmh} km/h`;

  $('realPitLossVal').textContent = `${r.pitLossGreenSec}s / ${r.pitLossScSec}s SC`;
  $('realWearLevelVal').textContent = `Desgaste: ${r.wearLevel} (${r.playerWearPerLapPct}%/v)`;

  $('estStintVal').textContent = r.estimatedLapsToCliff !== null ? `~${r.estimatedLapsToCliff} vueltas` : '-- vueltas';
  $('tyreWinVal').textContent = r.tyreWindowStatus;

  const sd = r.sectorDeltas || {};
  const colorFor = (v) => (v === null || v === undefined ? '#94a3b8' : v <= 0 ? '#22c55e' : '#f97316');
  $('sectorCompareRow').innerHTML = `
    <span style="color:${colorFor(sd.s1)}">S1: ${fmtSignedSec(sd.s1)}</span>
    <span style="color:${colorFor(sd.s2)}">S2: ${fmtSignedSec(sd.s2)}</span>
    <span style="color:${colorFor(sd.s3)}">S3: ${fmtSignedSec(sd.s3)}</span>
  `;

  $('realityNotes').innerHTML = `<b>Estrategia F1:</b> ${r.recommendedStrategy}<br><b>Claves:</b> ${r.keyCorners}`;
}

function renderTelemetry(s) {
  if (!s) return;

  renderReality(s.reality);
  if (s.drivingCoach) {
    const c = s.drivingCoach;
    const scoreEl = $('coachScoreVal');
    const coastEl = $('coachCoastVal');
    const throtEl = $('coachThrottleVal');
    const ucEl = $('coachUndercutVal');
    if (scoreEl) {
      scoreEl.textContent = s.connected ? `Manejo: ${c.score}/100` : 'Manejo: --/100';
      scoreEl.classList.toggle('good', s.connected && c.score >= 85);
      scoreEl.classList.toggle('warn', s.connected && c.score < 70);
    }
    if (coastEl) {
      coastEl.textContent = s.connected ? `Coasting: ${c.coastingPct}%` : 'Coasting: --%';
      coastEl.classList.toggle('warn', s.connected && c.coastingPct >= 26);
    }
    if (throtEl) {
      throtEl.textContent = s.connected ? `Acel. suave: ${c.throttleSmoothnessPct}%` : 'Acel. suave: --%';
      throtEl.classList.toggle('warn', s.connected && c.throttleSmoothnessPct < 75);
    }
    if (ucEl) {
      const st = c.undercut?.status || 'N/A';
      ucEl.textContent = `Estrat.: ${st}`;
      ucEl.title = c.undercut?.detail || '';
      ucEl.classList.toggle('good', st === 'UNDERCUT VIABLE' || st === 'OVERCUT VIABLE');
    }
  }

  const udpPill = $('udpPill');
  udpPill.classList.remove('live', 'sim');
  if (s.source === 'udp') {
    udpPill.classList.add('live');
    $('udpPillText').textContent = `F1 25 EN VIVO (${s.packetFormat})`;
  } else if (s.source === 'simulator') {
    udpPill.classList.add('sim');
    $('udpPillText').textContent = 'SIMULADOR F1 25 ACTIVO';
  } else {
    $('udpPillText').textContent = `UDP :${currentUdpPort} Esperando F1 25`;
  }

  $('circuitTitle').textContent = s.connected ? s.session.trackName : s.reality ? `Estudiando: ${s.reality.circuitName}` : s.session.trackName;
  const modeDisplay = s.session.sessionModeLabel && s.session.sessionModeLabel !== 'Sin sesión'
    ? s.session.sessionModeLabel
    : s.session.sessionTypeName;
  const mpTag = s.session.networkGame ? ' · MULTIJUGADOR' : '';
  $('sessionSubtitle').textContent = `${modeDisplay}${mpTag} · ${s.driver.team} · ${s.driver.name}`;

  if (s.session.networkGame && !mpLobbyNotified && !lobbyModeActive) {
    mpLobbyNotified = true;
    addMessage(
      'system',
      'SALA MULTIJUGADOR DETECTADA',
      'Pulsa "Modo Lobby: OFF" para activar el modo anti-fatiga (Palabra Clave + solo Spotter delante/atrás y críticas).'
    );
  }

  const banner = $('flagBanner');
  if (s.session.safetyCarStatus === 1 || s.session.safetyCarStatus === 2) {
    banner.classList.remove('hidden', 'red');
    $('flagBannerText').textContent = s.session.safetyCarStatus === 1 ? 'SAFETY CAR EN PISTA' : 'VIRTUAL SAFETY CAR (VSC)';
    $('flagDeltaText').textContent = `DELTA SC: ${s.driver.safetyCarDelta >= 0 ? '+' : ''}${s.driver.safetyCarDelta}s`;
  } else if (s.driver.fiaFlag === 'Bandera Roja') {
    banner.classList.remove('hidden');
    banner.classList.add('red');
    $('flagBannerText').textContent = 'BANDERA ROJA · SESIÓN DETENIDA';
    $('flagDeltaText').textContent = '';
  } else {
    banner.classList.add('hidden');
  }

  $('posVal').textContent = s.driver.position ? `P${s.driver.position}` : 'P--';
  $('totalCarsVal').textContent = `de ${s.driver.totalCars} coches`;
  $('lapVal').textContent = s.driver.totalLaps ? `${s.driver.currentLap} / ${s.driver.totalLaps}` : '-- / --';
  $('lapsRemVal').textContent = s.driver.totalLaps ? `Quedan ${s.driver.lapsRemaining} vueltas` : 'Esperando inicio';
  $('lastLapVal').textContent = s.driver.lastLapFormatted;
  $('bestLapVal').textContent = `Mejor: ${s.driver.bestLapFormatted}`;
  $('penaltyVal').textContent = `${s.driver.penaltiesSec}s`;
  $('warningsVal').textContent = `${s.driver.warnings} avisos límites`;

  if (s.rivals.ahead) {
    $('aheadName').textContent = `P${s.rivals.ahead.position} ${s.rivals.ahead.name}`;
    $('aheadTyre').textContent = s.rivals.ahead.tyreCode;
    $('aheadGap').textContent = `-${s.rivals.ahead.gapSec.toFixed(2)}s`;
  } else {
    $('aheadName').textContent = s.connected ? 'Liderando' : '--';
    $('aheadTyre').textContent = '-';
    $('aheadGap').textContent = '--';
  }

  if (s.rivals.behind) {
    $('behindName').textContent = `P${s.rivals.behind.position} ${s.rivals.behind.name}`;
    $('behindTyre').textContent = s.rivals.behind.tyreCode;
    $('behindGap').textContent = `+${s.rivals.behind.gapSec.toFixed(2)}s`;
  } else {
    $('behindName').textContent = '--';
    $('behindTyre').textContent = '-';
    $('behindGap').textContent = '--';
  }

  const gearMap = { [-1]: 'R', 0: 'N' };
  $('gearVal').textContent = gearMap[s.telemetry.gear] ?? s.telemetry.gear;
  $('speedVal').textContent = s.telemetry.speed;
  $('throttleBar').style.width = `${s.telemetry.throttle}%`;
  $('brakeBar').style.width = `${s.telemetry.brake}%`;
  $('rpmBar').style.width = `${s.telemetry.revLightsPercent}%`;
  if ($('throttlePct')) $('throttlePct').textContent = `${s.telemetry.throttle}%`;
  if ($('brakePct')) $('brakePct').textContent = `${s.telemetry.brake}%`;
  if ($('rpmPct')) $('rpmPct').textContent = `${s.telemetry.revLightsPercent}%`;
  if ($('rpmText')) $('rpmText').textContent = `${(s.telemetry.rpm || 0).toLocaleString()} RPM`;

  // Update 15-LED F1 shift lights
  const ledsWrap = $('revLeds');
  if (ledsWrap) {
    if (ledsWrap.children.length === 0) {
      for (let i = 0; i < 15; i++) {
        const d = document.createElement('div');
        d.className = 'rev-led';
        ledsWrap.appendChild(d);
      }
    }
    const litCount = Math.round(((s.telemetry.revLightsPercent || 0) / 100) * 15);
    for (let i = 0; i < 15; i++) {
      const el = ledsWrap.children[i];
      if (i < litCount) {
        el.className = i < 5 ? 'rev-led on-green' : i < 10 ? 'rev-led on-red' : 'rev-led on-purple';
      } else {
        el.className = 'rev-led';
      }
    }
  }

  const drs = $('drsBadge');
  drs.classList.remove('allowed', 'active');
  if (s.telemetry.drsActive) {
    drs.classList.add('active');
    drs.textContent = 'DRS ABIERTO';
  } else if (s.telemetry.drsAllowed) {
    drs.classList.add('allowed');
    drs.textContent = 'DRS LISTO';
  } else {
    drs.textContent = 'DRS OFF';
  }

  $('ersBar').style.width = `${s.powertrain.ersPercent}%`;
  $('ersText').textContent = `${s.powertrain.ersPercent}% · ${s.powertrain.ersDeployMode}`;
  const fd = s.powertrain.fuelDeltaLaps;
  $('fuelText').textContent = `Delta ${fd >= 0 ? '+' : ''}${fd}v`;
  $('fuelSub').textContent = `Tanque: ${s.powertrain.fuelInTankKg} kg · Mezcla ${s.powertrain.fuelMix}`;

  const chip = $('myTyreChip');
  chip.textContent = s.tyres.compoundCode;
  chip.style.borderColor = s.tyres.compoundColor;
  chip.style.color = s.tyres.compoundColor;
  $('myTyreInfo').textContent = `${s.tyres.compoundName} · ${s.tyres.ageLaps} vueltas`;

  renderCorner('tyreFL', s.tyres.fl);
  renderCorner('tyreFR', s.tyres.fr);
  renderCorner('tyreRL', s.tyres.rl);
  renderCorner('tyreRR', s.tyres.rr);

  // Update in-game F1 25 style mini 4-tyre & wing graphic next to speed
  const updateHudWheel = (rectId, txtId, wearVal) => {
    const pct = Math.round(wearVal || 0);
    const col = wearColor(pct);
    const rect = $(rectId);
    const txt = $(txtId);
    if (rect) rect.setAttribute('fill', col);
    if (txt) {
      txt.textContent = `${pct}%`;
      txt.style.color = col;
    }
  };
  updateHudWheel('hudTyreRectFL', 'hudWearFL', s.tyres.fl.wear);
  updateHudWheel('hudTyreRectFR', 'hudWearFR', s.tyres.fr.wear);
  updateHudWheel('hudTyreRectRL', 'hudWearRL', s.tyres.rl.wear);
  updateHudWheel('hudTyreRectRR', 'hudWearRR', s.tyres.rr.wear);

  const ring = $('hudCompoundRing');
  const cTxt = $('hudCompoundText');
  if (ring) ring.setAttribute('stroke', s.tyres.compoundColor || '#94a3b8');
  if (cTxt) {
    cTxt.textContent = s.tyres.compoundCode || '-';
    cTxt.setAttribute('fill', s.tyres.compoundColor || '#94a3b8');
  }

  const wingColor = (pct) => (pct >= 25 ? '#e10600' : pct >= 10 ? '#f97316' : '#475569');
  if ($('hudWingFL')) $('hudWingFL').setAttribute('fill', wingColor(s.damage.frontLeftWing));
  if ($('hudWingFR')) $('hudWingFR').setAttribute('fill', wingColor(s.damage.frontRightWing));
  if ($('hudWingRW')) $('hudWingRW').setAttribute('fill', wingColor(s.damage.rearWing));

  renderDamagePill('dmgFL', 'FL', s.damage.frontLeftWing);
  renderDamagePill('dmgFR', 'FR', s.damage.frontRightWing);
  renderDamagePill('dmgRW', 'Tras', s.damage.rearWing);
  renderDamagePill('dmgFloor', 'Suelo', s.damage.floor);
  renderDamagePill('dmgEngine', 'Motor', s.damage.engine);

  $('trackTempVal').textContent = `Pista ${s.session.trackTemp}°C · Aire ${s.session.airTemp}°C`;
  $('pitIdealVal').textContent = s.session.pitStopWindowIdealLap ? `Vuelta ${s.session.pitStopWindowIdealLap}` : 'Vuelta --';
  $('pitLatestVal').textContent = s.session.pitStopWindowLatestLap ? `Vuelta ${s.session.pitStopWindowLatestLap}` : 'Vuelta --';
  $('pitRejoinVal').textContent = s.session.pitStopRejoinPosition ? `P${s.session.pitStopRejoinPosition}` : 'P--';
  $('weatherCurrent').textContent = `Clima actual: ${s.session.weatherName}`;

  const fcList = $('forecastList');
  if (s.session.weatherForecast && s.session.weatherForecast.length > 0) {
    fcList.innerHTML = s.session.weatherForecast
      .slice(0, 4)
      .map(
        (f) => `<div class="forecast-item">
          <span>+${f.timeOffsetMin} min · ${f.weatherName}</span>
          <strong class="mono" style="color:${f.rainPercentage >= 50 ? '#00d2ff' : '#cbd5e1'}">${f.rainPercentage}% lluvia</strong>
        </div>`
      )
      .join('');
  } else {
    fcList.innerHTML = '<div class="forecast-empty">Sin pronóstico disponible todavía</div>';
  }

  const tower = $('towerList');
  if (s.standings && s.standings.length > 0) {
    tower.innerHTML = s.standings
      .slice(0, 10)
      .map(
        (r) => `<div class="tower-row ${r.isPlayer ? 'player' : ''}">
          <span class="mono">P${r.position}</span>
          <span class="team-bar" style="background:${r.teamColor}"></span>
          <span class="tower-name">${r.name}</span>
          <span class="tyre-chip" style="border-color:${r.tyreColor};color:${r.tyreColor}">${r.tyreCode}</span>
          <span class="tower-gap mono">${r.position === 1 ? 'LÍDER' : '+' + r.gapToLeaderSec.toFixed(1) + 's'}</span>
        </div>`
      )
      .join('');
  } else {
    tower.innerHTML = '<div class="forecast-empty">Esperando parrilla...</div>';
  }
}

// ---- Animated Radio Waveform Canvas ----
const canvas = $('waveCanvas');
const ctx2d = canvas.getContext('2d');
let phase = 0;

function drawWave() {
  const w = canvas.width;
  const h = canvas.height;
  ctx2d.clearRect(0, 0, w, h);

  ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx2d.beginPath();
  ctx2d.moveTo(0, h / 2);
  ctx2d.lineTo(w, h / 2);
  ctx2d.stroke();

  const active = aiStatus.connected;
  const amp = active ? Math.max(0.06, engineerLevel * 0.9 + driverLevel * 0.85) : 0.03;
  const color = engineerLevel > 0.04 ? '#e10600' : driverLevel > 0.04 ? '#00d2ff' : '#475569';

  ctx2d.strokeStyle = color;
  ctx2d.lineWidth = 2.4;
  ctx2d.beginPath();

  const bars = 64;
  for (let i = 0; i <= bars; i++) {
    const x = (i / bars) * w;
    const norm = Math.sin((i / bars) * Math.PI);
    const y =
      h / 2 +
      Math.sin(i * 0.45 + phase) * (h * 0.36 * amp * norm) +
      Math.sin(i * 0.9 - phase * 1.4) * (h * 0.14 * amp * norm);
    if (i === 0) ctx2d.moveTo(x, y);
    else ctx2d.lineTo(x, y);
  }
  ctx2d.stroke();

  phase += active ? 0.18 : 0.04;
  requestAnimationFrame(drawWave);
}

drawWave();
connectWS();
