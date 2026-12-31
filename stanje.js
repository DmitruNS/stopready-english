// Общее состояние страницы: что шлюз сказал о водителе (GET /v1/nalog) и подписчики на его изменения.
import { gate } from "./api.js?v=7271a8e";

export const MIN_S = 30; // шлюз не открывает разговор, если до конца суток меньше (trenazer/kvote.py MIN_S)

export const nalog = {
  status: "loading", // loading | ok | error
  data: null,
  listeners: new Set(),
  inflight: null,
};

function emit() {
  for (const cb of nalog.listeners) cb(nalog);
}

export function onNalog(cb) {
  nalog.listeners.add(cb);
  return () => nalog.listeners.delete(cb);
}

export function loadNalog() {
  if (nalog.inflight) return nalog.inflight;
  nalog.status = "loading";
  emit();
  nalog.inflight = gate
    .nalog()
    .then((d) => {
      nalog.status = "ok";
      nalog.data = d;
    })
    .catch(() => {
      nalog.status = "error";
    })
    .finally(() => {
      nalog.inflight = null;
      emit();
    });
  return nalog.inflight;
}

export function hasAccess() {
  return !!nalog.data?.pretplata?.dostup;
}

/** Следующая полночь UTC в местном времени: когда обновится суточный предел. */
export function resetTime(lang, now = new Date()) {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit" }).format(new Date(next));
}

/** Причина отказа, которую страница знает заранее по /v1/nalog, не тратя карту; иначе null. */
export function knownRefusal() {
  const d = nalog.data;
  if (!d) return null;
  if (d.pretplata?.dostup) return d.ostatak_dan_s < MIN_S ? "dan" : null;
  if (d.pretplata) return d.proba_iskoriscena ? "bez_pretplate" : null;
  return d.proba_iskoriscena ? "proba_uredjaj" : null;
}
