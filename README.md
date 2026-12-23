# F1 25 AI Race Engineer (Ingeniero de Carrera con IA)

Ingeniero de carrera en tiempo real en español (estilo GP / Bono) para **EA Sports F1 25** (compatible con **formato UDP 2025 / 22 coches** y **2026 Season Pack / 24 coches**), impulsado por **Google Gemini API** y un **Dashboard Pit Wall** en vivo.

## Características principales
- **Telemetría UDP oficial en vivo** (`src/f1/parser.js`): velocidad, marcha, RPM, pedales, DRS, desgaste/temperaturas/blisters de los 4 neumáticos, frenos, combustible, ERS, daños aerodinámicos y mecánicos, Safety Car / VSC, radar climático y ventana de boxes.
- **Compatible con SimHub y volantes (MOZA, etc.)**: escucha en puerto principal `20779` (para *UDP Forwarding* desde SimHub) y en `20777` compartido (`reuseAddr`).
- **Estudio Pre-Carrera vs F1 Real** (`src/f1/circuits.js`): 27 circuitos con referencias reales de Pole, ritmo de carrera, splits S1/S2/S3, velocidad punta, pérdida en boxes (verde vs SC) y comparación en tiempo real.
- **Motor Dual de Radio IA (Ahorro de Tokens)**:
  - **Modo ECO (`gemini-3.5-flash-lite` + voz local)**: reconocimiento de voz del navegador (0 tokens en silencio) y ~15x–25x más duración de cuota por carrera.
  - **Modo LIVE (`gemini-3.8-live`)**: voz nativa bidireccional de baja latencia con compresión de ventana de contexto (`4500 → 2200` tokens), filtro de ruido VAD y herramientas en tiempo real.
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

## Licencia
MIT — © 2026 JrXtreme24
