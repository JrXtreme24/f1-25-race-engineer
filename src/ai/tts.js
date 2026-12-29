// Free Studio-Quality Neural Spanish Female TTS Service (Microsoft Edge Neural Voices, 0 Gemini tokens)
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export const NEURAL_FEMALE_VOICES = [
  { id: 'es-MX-DaliaNeural', label: 'Dalia (México · Cálida y realista · Recomendada)' },
  { id: 'es-MX-MarinaNeural', label: 'Marina (México · Clara y natural)' },
  { id: 'es-ES-ElviraNeural', label: 'Elvira (España · Profesional F1)' },
  { id: 'es-CO-SalomeNeural', label: 'Salomé (Colombia · Suave y expresiva)' },
  { id: 'es-AR-ElenaNeural', label: 'Elena (Argentina · Natural)' },
  { id: 'es-US-PalomaNeural', label: 'Paloma (Latinoamérica · Clara)' },
];

export const DEFAULT_ECO_VOICE = 'es-MX-DaliaNeural';

function sanitizeForSpeech(text) {
  return String(text || '')
    .replace(/[*_`#<>[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function synthesizeNeuralMp3(text, voiceId = DEFAULT_ECO_VOICE, options = {}) {
  const clean = sanitizeForSpeech(text);
  if (!clean) return null;

  const rate = typeof options === 'string' ? options : options.rate || '+5%';
  const pitch = typeof options === 'object' && options?.pitch ? options.pitch : '+0Hz';

  const voice = NEURAL_FEMALE_VOICES.some((v) => v.id === voiceId) ? voiceId : DEFAULT_ECO_VOICE;

  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    const timer = setTimeout(() => done(null), 7000);

    (async () => {
      try {
        const tts = new MsEdgeTTS();
        await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
        const { audioStream } = tts.toStream(clean, { rate, pitch });
        const chunks = [];
        audioStream.on('data', (chunk) => chunks.push(chunk));
        audioStream.on('end', () => {
          clearTimeout(timer);
          try { tts.close(); } catch {}
          done(chunks.length > 0 ? Buffer.concat(chunks) : null);
        });
        audioStream.on('error', () => {
          clearTimeout(timer);
          try { tts.close(); } catch {}
          done(null);
        });
      } catch {
        clearTimeout(timer);
        done(null);
      }
    })();
  });
}
