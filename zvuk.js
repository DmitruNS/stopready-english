// Звук страницы: контекст по жесту (iOS Safari), микрофон через AudioWorklet, воспроизведение очередью (design AD-2).
import { SR } from "./config.js?v=7271a8e";

export function voiceSupported() {
  const w = globalThis;
  return !!(
    w.navigator?.mediaDevices?.getUserMedia &&
    (w.AudioContext || w.webkitAudioContext) &&
    w.AudioWorkletNode &&
    w.WebSocket
  );
}

/** Звать синхронно из обработчика клика: иначе Safari оставит контекст замороженным. */
export function createContext() {
  if (!voiceSupported()) return null;
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  const ctx = new Ctx({ latencyHint: "interactive" });
  ctx.resume?.().catch(() => {});
  return ctx;
}

export class MicError extends Error {
  constructor(kind) {
    super(kind);
    this.kind = kind; // denied | nomic | busy | other
  }
}

export async function openMic() {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    const n = e?.name;
    if (n === "NotAllowedError" || n === "SecurityError" || n === "PermissionDeniedError") throw new MicError("denied");
    if (n === "NotFoundError" || n === "OverconstrainedError" || n === "DevicesNotFoundError") throw new MicError("nomic");
    // микрофон есть и разрешён, но не запускается: занят звонком или другим приложением, выключен в системе (Android:
    // NotReadableError «Could not start audio source», MI 8 31.12.2026)
    if (n === "NotReadableError" || n === "AbortError" || n === "TrackStartError") throw new MicError("busy");
    throw new MicError("other");
  }
}

/** Микрофон -> кадры PCM16 24 кГц по 100 мс. */
export class Capture {
  constructor(ctx, stream, onFrame, onLevel) {
    this.ctx = ctx;
    this.stream = stream;
    this.onFrame = onFrame;
    this.onLevel = onLevel;
    this.node = null;
    this.src = null;
  }

  async start() {
    await this.ctx.audioWorklet.addModule(new URL("./mic-worklet.js?v=7271a8e", import.meta.url));
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "mic-pcm24", { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 });
    this.node.port.onmessage = (e) => {
      this.onFrame(e.data.pcm);
      this.onLevel?.(e.data.level);
    };
    this.src.connect(this.node);
  }

  stop() {
    if (this.node) {
      this.node.port.onmessage = null;
      this.node.disconnect();
    }
    this.src?.disconnect();
    for (const t of this.stream.getTracks()) t.stop();
    this.node = null;
    this.src = null;
  }
}

/** Звук инспектора: кадры PCM16 24 кГц ставятся в расписание подряд; clear() по prekid. */
export class Player {
  constructor(ctx, onSpeaking) {
    this.ctx = ctx;
    this.onSpeaking = onSpeaking;
    this.sources = new Set();
    this.next = 0;
    this.speaking = false;
  }

  push(buf) {
    const n = buf.byteLength >> 1;
    if (!n) return;
    const i16 = new Int16Array(buf, 0, n);
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = i16[i] / 32768;
    const ab = this.ctx.createBuffer(1, n, SR);
    ab.copyToChannel(f, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = ab;
    src.connect(this.ctx.destination);
    const now = this.ctx.currentTime;
    if (this.next < now + 0.02) this.next = now + 0.08; // запас на джиттер сети при начале и после паузы
    src.onended = () => {
      this.sources.delete(src);
      this._set(this.sources.size > 0);
    };
    src.start(this.next);
    this.next += ab.duration;
    this.sources.add(src);
    this._set(true);
  }

  clear() {
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* уже закончился */
      }
    }
    this.sources.clear();
    this.next = 0;
    this._set(false);
  }

  _set(v) {
    if (v !== this.speaking) {
      this.speaking = v;
      this.onSpeaking?.(v);
    }
  }
}
