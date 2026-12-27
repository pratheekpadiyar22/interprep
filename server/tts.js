const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const CACHE_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), "tts-cache")
  : path.join(__dirname, "data", "tts-cache");
const memCache = new Map();
const MAX_MEM_CACHE = 80;

// Persona-matched ElevenLabs premade voice IDs (override via .env with any voice ID from your library):
//   hr     (Rohan Kulkarni — soothing, warm & reassuring):  George (JBFqnCBsd6RMkjVDRZzb)
//   banker (Daniel Mercer  — brisk, sharp & analytical):    Daniel (onwK4e9ZLuTAKqWW03F9)
//   audit  (Vikram Deshmukh — deep, measured & sceptical):  Brian  (nPczCjzI2devNBz1zQrb)
function getVoiceIdForPersona(personaKey) {
  if (personaKey === "hr") {
    return (process.env.ELEVENLABS_VOICE_HR || "JBFqnCBsd6RMkjVDRZzb").trim();
  }
  if (personaKey === "banker") {
    return (process.env.ELEVENLABS_VOICE_BANKER || "onwK4e9ZLuTAKqWW03F9").trim();
  }
  if (personaKey === "audit") {
    return (process.env.ELEVENLABS_VOICE_AUDIT || "nPczCjzI2devNBz1zQrb").trim();
  }
  return (process.env.ELEVENLABS_VOICE_BANKER || "onwK4e9ZLuTAKqWW03F9").trim();
}

function getVoiceSettings(personaKey) {
  if (personaKey === "hr") {
    return { stability: 0.68, similarity_boost: 0.80, style: 0.16, speed: 0.90, use_speaker_boost: true };
  }
  if (personaKey === "banker") {
    return { stability: 0.48, similarity_boost: 0.78, style: 0.30, speed: 1.15, use_speaker_boost: true };
  }
  // audit
  return { stability: 0.74, similarity_boost: 0.82, style: 0.12, speed: 0.88, use_speaker_boost: true };
}

function isElevenLabsEnabled() {
  return Boolean((process.env.ELEVENLABS_API_KEY || "").trim());
}

function cacheKey(voiceId, modelId, text) {
  return crypto
    .createHash("sha256")
    .update(`${voiceId}|${modelId}|${text}`)
    .digest("hex");
}

function ensureCacheDir() {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

async function synthesizeWithElevenLabs(text, personaKey = "banker") {
  const apiKey = (process.env.ELEVENLABS_API_KEY || "").trim();
  if (!apiKey) {
    const err = new Error("ELEVENLABS_API_KEY is not configured.");
    err.status = 503;
    throw err;
  }

  const cleanText = String(text || "").trim().slice(0, 1000);
  if (!cleanText) {
    const err = new Error("Empty text for speech synthesis.");
    err.status = 400;
    throw err;
  }

  const voiceId = getVoiceIdForPersona(personaKey);
  const modelId = (process.env.ELEVENLABS_MODEL || "eleven_flash_v2_5").trim();
  const key = cacheKey(voiceId, modelId, cleanText);

  // 1. Check in-memory cache
  if (memCache.has(key)) {
    return { audio: memCache.get(key), cached: true, voiceId, modelId };
  }

  // 2. Check disk cache (persists across restarts — saves ElevenLabs free quota!)
  const diskPath = path.join(CACHE_DIR, `${key}.mp3`);
  if (fs.existsSync(diskPath)) {
    const buf = fs.readFileSync(diskPath);
    if (memCache.size >= MAX_MEM_CACHE) memCache.delete(memCache.keys().next().value);
    memCache.set(key, buf);
    return { audio: buf, cached: true, voiceId, modelId };
  }

  // 3. Call ElevenLabs Text-to-Speech REST API
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "audio/mpeg"
    },
    body: JSON.stringify({
      text: cleanText,
      model_id: modelId,
      voice_settings: getVoiceSettings(personaKey)
    }),
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => "");
    const err = new Error(`ElevenLabs HTTP ${response.status}: ${errBody.slice(0, 220)}`);
    err.status = response.status;
    throw err;
  }

  const arrayBuf = await response.arrayBuffer();
  const audio = Buffer.from(arrayBuf);

  try {
    ensureCacheDir();
    fs.writeFileSync(diskPath, audio);
  } catch (e) {
    console.warn("TTS disk cache write skipped:", e.message);
  }

  if (memCache.size >= MAX_MEM_CACHE) memCache.delete(memCache.keys().next().value);
  memCache.set(key, audio);

  return { audio, cached: false, voiceId, modelId };
}

module.exports = {
  isElevenLabsEnabled,
  synthesizeWithElevenLabs,
  getVoiceIdForPersona
};
