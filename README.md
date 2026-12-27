# F1 25 AI Race Engineer (Ingeniero de Carrera con IA)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-green.svg)](https://nodejs.org)
[![EA Sports F1 25](https://img.shields.io/badge/EA%20Sports-F1%2025-red.svg)](https://www.ea.com/games/f1/f1-25)

Ingeniero de carrera en tiempo real en español (estilo GP / Bono) para **EA Sports F1 25** (compatible con **formato UDP 2025 / 22 coches** y **2026 Season Pack / 24 coches**), impulsado por **Google Gemini API** y un **Dashboard Pit Wall** en vivo.

> **EN:** Real-time AI race engineer in Spanish for EA Sports F1 25. Live UDP telemetry, pit wall dashboard, tyre/fuel/ERS strategy calls and two-way voice radio powered by Google Gemini. Bring your own API key.

## Características principales
- **Telemetría UDP oficial en vivo** (`src/f1/parser.js`): velocidad, marcha, RPM, pedales, DRS, desgaste/temperaturas/blisters de los 4 neumáticos, frenos, combustible, ERS, daños aerodinámicos y mecánicos, Safety Car / VSC, radar climático y ventana de boxes.
- **Compatible con SimHub y volantes (MOZA, etc.)**: escucha únicamente en el puerto principal `20779` (para *UDP Forwarding* desde SimHub), dejando libre el `20777` para SimHub/MOZA.
- **Estudio Pre-Carrera vs F1 Real** (`src/f1/circuits.js`): 27 circuitos con referencias reales de Pole, ritmo de carrera, splits S1/S2/S3, velocidad punta, pérdida en boxes (verde vs SC) y comparación en tiempo real.
- **Motor Dual de Radio IA (Ahorro de Tokens)**:
  - **Modo ECO (`gemini-3.5-flash-lite` + voz local)**: reconocimiento de voz del navegador (0 tokens en silencio) y ~15x–25x más duración de cuota por carrera.
  - **Modo LIVE (`gemini-3.8-live`)**: voz nativa bidireccional de baja latencia con compresión de ventana de contexto (`4500 → 2200` tokens), filtro de ruido VAD y herramientas en tiempo real.
- **Coaching de pilotaje por radio**: detecta batería ERS llena sin usar (Overtake en rectas largas), en qué sector pierdes tiempo contra tu mejor vuelta, frenadas tardías en curvas lentas (frenar antes, acelerar temprano) y vueltas invalidadas/errores grandes (vueltas limpias seguidas).
- **Simulador F1 25 integrado**: prueba alertas (Safety Car, lluvia, daño de alerón, ventana de boxes) sin abrir el juego.

## Requisitos e instalación
- **Node.js 20+**
- Tu propia **Google Gemini API Key** (consíguela en https://aistudio.google.com/apikey — este repositorio **no** incluye ninguna clave).

```bash
git clone https://github.com/JrXtreme24/f1-25-race-engineer.git
cd f1-25-race-engineer
npm install
```

1. Copia `.env.example` a `.env` y pega tu `GEMINI_API_KEY` (o ingrésala desde el botón **Ajustes** del dashboard).
2. Ejecuta `start.bat` (Windows) o `npm start` y abre **http://localhost:3000**.

## Configuración en EA Sports F1 25
Ve a **Ajustes → Telemetría**:
- **Telemetría UDP**: `Sí`
- **Puerto UDP**: `20777` (si usas SimHub en `20777`, agrega en SimHub un *UDP Forwarding* a `127.0.0.1:20779`)
- **Formato UDP**: `2025` o `2026`
- **Tasa de envío**: `20 Hz` o `60 Hz`
- **Tu Telemetría**: `Pública`

## Sígueme / Follow me
Directos y clips de sim racing con este ingeniero en acción:
- Kick: https://kick.com/jrxtreme
- TikTok: https://www.tiktok.com/@JrXtreme24
- YouTube: https://www.youtube.com/@JrXtreme24
- Instagram: https://www.instagram.com/jrxtreme24

## Apoya el proyecto / Support
Si este ingeniero te ayuda en tus carreras, una estrella ⭐ en el repo ayuda muchísimo. Pronto habrá forma de apoyar con donaciones.

## Licencia
MIT — © 2026 JrXtreme24
