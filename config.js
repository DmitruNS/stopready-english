// Настройки страницы. Шлюз: в бою api-stop.crewzo.dev, на разработке тот же хост страницы, порт 18930.
// Параметр ?api= читается только на localhost/127.0.0.1: иначе чужая ссылка увела бы голос на чужой сервер.
export const PROD_API = "https://api-stop.crewzo.dev";
export const SUPPORT_EMAIL = "support@crewzo.dev";

export const LIMITS = { probeS: 120, talkS: 600, dayS: 1800, trialDays: 3, reviewsPerStop: 3 };
export const PLANS = {
  nedelja: { id: "nedelja", price: "7.99", per: "week" },
  mesec: { id: "mesec", price: "19.99", per: "month" },
};

export const SR = 24000; // частота звука шлюза: PCM16 LE моно
export const FRAME_SAMPLES = 2400; // кадр от страницы: 100 мс

export function apiBase(loc = globalThis.location) {
  const local = loc.hostname === "localhost" || loc.hostname === "127.0.0.1";
  if (local) {
    const q = new URLSearchParams(loc.search).get("api");
    if (q && /^https?:\/\/[\w.\-:]+$/.test(q)) return q;
    return `${loc.protocol}//${loc.hostname}:18930`;
  }
  return PROD_API;
}

export function wsBase(api) {
  return api.replace(/^http/, "ws");
}
