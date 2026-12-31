// Единственное место, где страница говорит со шлюзом (design AD-1). Всё с credentials: "include": устройство и учётку
// шлюз опознаёт по cookie. Сетевой сбой - ApiError("net"); ответ шлюза с кодом причины - {ok:false, razlog}.
import { apiBase } from "./config.js?v=ec8a06c";

export class ApiError extends Error {
  constructor(kind, status = 0) {
    super(kind);
    this.kind = kind; // net | bad (шлюз ответил не тем, что обещает протокол)
    this.status = status;
  }
}

async function call(path, { method = "GET", body, timeoutMs = 12000 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(apiBase() + path, {
      method,
      credentials: "include",
      signal: ctl.signal,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("net");
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* тело не JSON */
  }
  return { status: res.status, data };
}

export const gate = {
  /** Состояние водителя; ставит cookie устройства. */
  async nalog() {
    const { status, data } = await call("/v1/nalog");
    if (status !== 200 || !data || typeof data !== "object") throw new ApiError("bad", status);
    return data;
  },
  /** Карта разговора: {ok:true, karta, rok_s, proba} или {ok:false, razlog}. */
  async karta() {
    const { status, data } = await call("/v1/karta", { method: "POST" });
    if (status === 200 && data?.karta) return { ok: true, ...data };
    return { ok: false, razlog: data?.razlog || "other" };
  },
  /** Разбор стенограммы; ответ шлюза или {ok:false, razlog}. */
  async razbor(body) {
    const { status, data } = await call("/v1/razbor", { method: "POST", body, timeoutMs: 25000 });
    if (status === 200 && data?.razbor) return { ok: true, razbor: data.razbor, jezik: data.jezik };
    return { ok: false, razlog: data?.razlog || "other" };
  },
  /** Ссылка checkout Whop. */
  async checkout(plan) {
    const { status, data } = await call(`/v1/oplata/checkout?plan=${encodeURIComponent(plan)}`, { timeoutMs: 15000 });
    if (status === 200 && data?.url) return { ok: true, url: data.url };
    return { ok: false, razlog: data?.razlog || "other" };
  },
};
