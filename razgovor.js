// Ядро разговора без DOM: микрофон -> шлюз -> воспроизведение (design AD-2). Экран подписывается на on(событие).
// События: status(имя), stanje({korak,tema,znak,ostatak_s}), inspektor(текст), vozac(текст), level(0..1), speaking(bool),
// refused(razlog), lost(), done(izvestaj), mic({stanje: tiho|nastavak, razlog, ostatak_s}), podskazka(vrsta).
// Микрофон молчит (design AD-13): решает шлюз по кадрам, страница сообщает ему конец и заглушение трека.
import { gate } from "./api.js?v=7271a8e";
import { apiBase, wsBase } from "./config.js?v=7271a8e";
import { Capture, MicError, openMic, Player } from "./zvuk.js?v=7271a8e";

const IZVESTAJ_WAIT_MS = 15000;

export class Razgovor {
  constructor(ctx) {
    this.ctx = ctx;
    this.handlers = {};
    this.hist = []; // местная стенограмма: на случай обрыва до izvestaj
    this.status = "mic";
    this.proba = false;
    this.ws = null;
    this.capture = null;
    this.stream = null;
    this.player = new Player(ctx, (v) => this.emit("speaking", v));
    this.finished = false;
    this.gotKraj = false;
    this.waitTimer = null;
    this.paused = false; // пауза «не слышу микрофон»: кадры не шлются
  }

  on(ev, fn) {
    this.handlers[ev] = fn;
    return this;
  }

  emit(ev, v) {
    this.handlers[ev]?.(v);
  }

  setStatus(s) {
    this.status = s;
    this.emit("status", s);
  }

  async run() {
    try {
      this.stream = await openMic();
      this.watchTrack();
    } catch (e) {
      this.release();
      this.setStatus(e instanceof MicError ? e.kind : "other");
      return;
    }
    if (this.finished) return this.release();
    this.setStatus("connecting");
    let karta;
    try {
      karta = await gate.karta();
    } catch {
      karta = { ok: false, razlog: "net" };
    }
    if (!karta.ok) {
      this.release();
      this.emit("refused", karta.razlog);
      return;
    }
    this.proba = !!karta.proba;
    try {
      await this.ctx.resume();
      await this.startCapture();
    } catch {
      this.release();
      this.setStatus("other");
      return;
    }
    this.openSocket(karta.karta);
  }

  async startCapture() {
    this.capture = new Capture(
      this.ctx,
      this.stream,
      (pcm) => {
        if (this.ws?.readyState === WebSocket.OPEN && !this.endedByUs && !this.paused) this.ws.send(pcm);
      },
      (lvl) => this.emit("level", lvl),
    );
    await this.capture.start();
  }

  /** Трек кончился или заглушён (где браузер это сообщает): шлюз поставит паузу на ходе водителя. */
  watchTrack() {
    const track = this.stream?.getAudioTracks()[0];
    if (!track) return;
    const tell = (stanje) => {
      if (this.ws?.readyState === WebSocket.OPEN && !this.finished) this.ws.send(JSON.stringify({ tip: "mikrofon", stanje }));
    };
    track.addEventListener("ended", () => tell("ended"));
    track.addEventListener("mute", () => tell("mute"));
  }

  /** «Продолжить» после паузы: трек кончился, выключен или заглушён - микрофон открывается заново. */
  async resume() {
    if (!this.paused || this.finished) return;
    const track = this.stream?.getAudioTracks()[0];
    if (!track || track.readyState !== "live" || !track.enabled || track.muted) {
      this.capture?.stop();
      this.capture = null;
      try {
        this.stream = await openMic();
        this.watchTrack();
        await this.startCapture();
      } catch (e) {
        // микрофон не открылся посреди круга: круг остаётся на паузе (то же соединение, та же карта), экран ошибки
        // микрофона с «Повторить» снова зовёт resume(), «Закончить» закрывает круг; новый круг и новая карта не нужны
        for (const t of this.stream?.getTracks() ?? []) t.stop();
        this.stream = null;
        this.emit("micError", e instanceof MicError ? e.kind : "other");
        return;
      }
    }
    this.paused = false;
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ tip: "nastavi" }));
  }

  openSocket(karta) {
    const ws = new WebSocket(`${wsBase(apiBase())}/v1/razgovor?karta=${encodeURIComponent(karta)}&mik=1`); // mik=1: страница показывает паузу «не слышу микрофон» (AD-13)
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => this.setStatus("live");
    ws.onmessage = (e) => this.onMessage(e.data);
    ws.onclose = () => {
      if (!this.finished) this.lose();
    };
    ws.onerror = () => {};
  }

  onMessage(data) {
    if (data instanceof ArrayBuffer) {
      this.player.push(data);
      return;
    }
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    switch (m.tip) {
      case "stanje":
        this.emit("stanje", { korak: m.korak, tema: m.tema, znak: m.znak ?? null, ostatak_s: m.ostatak_s });
        break;
      case "inspektor":
        this.hist.push(["Officer", m.tekst]);
        this.emit("inspektor", m.tekst);
        break;
      case "vozac":
        this.hist.push(["Driver", m.tekst]);
        this.emit("vozac", m.tekst);
        break;
      case "prekid":
        this.player.clear();
        break;
      case "mikrofon":
        this.paused = m.stanje === "tiho";
        this.emit("mic", { stanje: m.stanje, razlog: m.razlog, ostatak_s: m.ostatak_s });
        break;
      case "podskazka":
        this.emit("podskazka", m.vrsta);
        break;
      case "kraj":
        this.gotKraj = true;
        this.stopCapture();
        this.setStatus("ending");
        this.armWait();
        break;
      case "izvestaj":
        this.finish(m);
        break;
      default:
    }
  }

  armWait() {
    clearTimeout(this.waitTimer);
    this.waitTimer = setTimeout(() => {
      if (!this.finished) this.lose();
    }, IZVESTAJ_WAIT_MS);
  }

  /** Кнопка «Закончить»: шлюз закроет разговор и пришлёт izvestaj. */
  end() {
    if (this.finished || this.endedByUs) return;
    this.endedByUs = true;
    this.stopCapture();
    this.setStatus("ending");
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ tip: "kraj" }));
      this.armWait();
    } else {
      this.lose();
    }
  }

  stopCapture() {
    this.capture?.stop();
    this.capture = null;
    this.stream = null;
  }

  finish(izvestaj) {
    if (this.finished) return;
    this.finished = true;
    clearTimeout(this.waitTimer);
    this.emit("done", { ...izvestaj, proba: this.proba });
    this.release();
  }

  lose() {
    if (this.finished) return;
    this.finished = true;
    clearTimeout(this.waitTimer);
    this.release();
    this.emit("lost", { hist: this.hist.slice() });
  }

  /** Закрыть всё, что открыто: микрофон, соединение, звук. Звук договаривает до конца очереди и закрывается позже. */
  release() {
    clearTimeout(this.waitTimer);
    this.stopCapture();
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.ws) {
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {
        /* уже закрыт */
      }
      this.ws = null;
    }
    const ctx = this.ctx;
    const closeLater = () => ctx.close().catch(() => {});
    if (this.player.speaking) setTimeout(closeLater, 4000);
    else closeLater();
  }

  /** Страницу покинули или разговор отменён. */
  abort() {
    if (this.finished) return; // разговор уже закрыт: прощание инспектора договаривает, контекст закроет release()
    this.finished = true;
    this.player.clear();
    this.release();
  }
}
