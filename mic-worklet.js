// AudioWorklet: микрофон с частоты контекста (44,1 или 48 кГц) в PCM16 LE 24 кГц моно кадрами по 100 мс.
// Ресемплинг усреднением по площади: каждый выходной отсчёт - среднее входных на отрезке длиной ratio (дробные
// веса на краях). Это же фильтр от наложения спектра, достаточный для речи. Модули import в worklet не допускают.
const OUT_RATE = 24000;
const FRAME = 2400;

class MicPcm24 extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / OUT_RATE;
    this.inb = new Float32Array(8192);
    this.n = 0; // накоплено входных отсчётов
    this.pos = 0; // начало следующего выходного отсчёта во входе
    this.out = new Int16Array(FRAME);
    this.k = 0;
    this.energy = 0;
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    if (this.n + ch.length > this.inb.length) {
      const bigger = new Float32Array(this.inb.length * 2);
      bigger.set(this.inb.subarray(0, this.n));
      this.inb = bigger;
    }
    this.inb.set(ch, this.n);
    this.n += ch.length;

    while (this.pos + this.ratio <= this.n) {
      const a = this.pos;
      const b = this.pos + this.ratio;
      let i = Math.floor(a);
      let sum = 0;
      while (i < b) {
        const lo = Math.max(a, i);
        const hi = Math.min(b, i + 1);
        sum += this.inb[i] * (hi - lo);
        i += 1;
      }
      const v = Math.max(-1, Math.min(1, sum / this.ratio));
      this.energy += v * v;
      this.out[this.k++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      this.pos = b;
      if (this.k === FRAME) {
        const level = Math.sqrt(this.energy / FRAME);
        const buf = this.out.buffer;
        this.port.postMessage({ pcm: buf, level }, [buf]);
        this.out = new Int16Array(FRAME);
        this.k = 0;
        this.energy = 0;
      }
    }
    const drop = Math.floor(this.pos);
    if (drop > 0) {
      this.inb.copyWithin(0, drop, this.n);
      this.n -= drop;
      this.pos -= drop;
    }
    return true;
  }
}

registerProcessor("mic-pcm24", MicPcm24);
