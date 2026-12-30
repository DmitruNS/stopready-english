// Точка входа: маршруты (hash), главная, язык, диалоги, запуск тренировки. Данные только через api.js (шлюз).
import { clear, h, say } from "./dom.js?v=ba7b08f";
import { detectLang, getLang, LANGS, onLang, setLang, t } from "./i18n.js?v=ba7b08f";
import { renderPlans } from "./planovi.js?v=ba7b08f";
import { Razgovor } from "./razgovor.js?v=ba7b08f";
import { askConsent } from "./saglasnost.js?v=ba7b08f";
import { hasAccess, knownRefusal, loadNalog, nalog, onNalog } from "./stanje.js?v=ba7b08f";
import { store } from "./storage.js?v=ba7b08f";
import { createContext, voiceSupported } from "./zvuk.js?v=ba7b08f";

const $ = (id) => document.getElementById(id);
const home = $("screen-home");
const dyn = $("screen-dyn");

let unmount = null;
let pending = null;
let starting = false;
let current = "home";

const app = {
  takePending() {
    const p = pending;
    pending = null;
    return p;
  },

  /** Звать из обработчика клика: AudioContext создаётся синхронно (iOS Safari). */
  async startPractice() {
    if (starting) return;
    starting = true;
    const ctx = createContext();
    try {
      if (!ctx) return goto({ unsupported: true });
      if (!(await askConsent())) return ctx.close().catch(() => {});
      if (nalog.status !== "ok") await loadNalog();
      if (nalog.status === "error") {
        ctx.close().catch(() => {});
        return goto({ refusal: "net" });
      }
      const refusal = knownRefusal();
      if (refusal) {
        ctx.close().catch(() => {});
        return goto({ refusal });
      }
      return goto({ razgovor: new Razgovor(ctx) });
    } finally {
      starting = false;
    }
  },

  finishStop(iz) {
    store.set("session", {
      id: Date.now(),
      t: Date.now(),
      istorija: iz.istorija || [],
      trajanje_s: iz.trajanje_s || 0,
      razlog: iz.razlog || "",
      token: iz.razbor,
      proba: !!iz.proba,
      razbori: {},
    });
    loadNalog();
    location.hash = "#/razbor";
  },
};

function goto(p) {
  pending = p;
  if (location.hash === "#/razgovor") route();
  else location.hash = "#/razgovor";
}

const SCREENS = {
  znaki: () => import("./znaki.js?v=ba7b08f"),
  razgovor: () => import("./ekran_razgovor.js?v=ba7b08f"),
  razbor: () => import("./razbor.js?v=ba7b08f"),
  podpiska: () => import("./pretplata.js?v=ba7b08f"),
  "posle-oplate": () => import("./pretplata.js?v=ba7b08f"),
};
const TITLES = { home: "title.home", znaki: "title.signs", razgovor: "title.talk", razbor: "title.review", podpiska: "title.plan", "posle-oplate": "title.plan" };

function routeName() {
  const hash = location.hash;
  if (hash === "#posle-oplate") return "posle-oplate";
  if (hash.startsWith("#/")) {
    const n = hash.slice(2).split("?")[0];
    if (n in SCREENS) return n;
  }
  return "home";
}

let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  const name = routeName();
  unmount?.();
  unmount = null;
  current = name;
  document.body.dataset.screen = name;
  document.title = t(TITLES[name]);
  for (const a of document.querySelectorAll("[data-nav]")) a.toggleAttribute("aria-current", a.dataset.nav === name || (name === "posle-oplate" && a.dataset.nav === "podpiska"));
  if (name === "home") {
    dyn.hidden = true;
    clear(dyn);
    home.hidden = false;
    drawHome();
    $("screen-home-h1").focus({ preventScroll: true });
    window.scrollTo(0, 0);
    return;
  }
  home.hidden = true;
  dyn.hidden = false;
  clear(dyn);
  const mod = await SCREENS[name]();
  if (seq !== routeSeq) return;
  unmount = mod.mount(dyn, app, { after: name === "posle-oplate" }) || null;
  if (name !== "razgovor") {
    document.getElementById("screen-h1")?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

function drawHome() {
  const sub = $("start-sub");
  const d = nalog.data;
  const down = nalog.status === "error";
  $("server-down").hidden = !down;
  if (nalog.status === "ok" && hasAccess()) sub.textContent = t("home.cta.start.plan", { min: Math.floor((d.ostatak_dan_s || 0) / 60) });
  else if (nalog.status === "ok" && d.proba_iskoriscena) sub.textContent = t("home.cta.start.used");
  else sub.textContent = t("home.cta.start.free");
  renderPlans($("home-plans"));
  drawArt();
}

/** Пример разбора в герое: подписи языка страницы, объяснение на языке разбора (ru или es, как у шлюза).
 *  Если язык разбора не совпадает с языком страницы (EN), объяснение несёт метку своего языка (решение cv_boss_383 30.12). */
function drawArt() {
  const rl = getLang() === "ru" ? "ru" : "es";
  $("art-why").lang = rl;
  $("art-why-t").textContent = t("home.art.why");
  const mark = $("art-why-l");
  mark.textContent = rl.toUpperCase();
  mark.hidden = rl === getLang();
}

function drawHeader() {
  const box = $("lang-switch");
  clear(box);
  for (const l of LANGS) {
    box.append(h("button", { class: "lang-b", type: "button", lang: l, "data-lang": l, "aria-pressed": String(l === getLang()), "aria-label": { ru: "Русский", es: "Español", en: "English" }[l], onclick: () => setLang(l) }, l.toUpperCase()));
  }
}

function wireDialogs() {
  $("footer-data").addEventListener("click", () => $("dlg-data").showModal());
  $("dlg-data").querySelector("[data-act=no]").addEventListener("click", () => $("dlg-data").close());
  $("dlg-data").querySelector("[data-act=yes]").addEventListener("click", () => {
    store.clearAll();
    $("dlg-data").close();
    say(t("data.done"));
    if (current === "razbor") location.hash = "#/";
  });
}

function boot() {
  setLang(detectLang(), { persist: false });
  drawHeader();
  wireDialogs();
  $("btn-start").addEventListener("click", () => app.startPractice());
  $("server-retry").addEventListener("click", () => loadNalog());
  onLang(() => {
    drawHeader();
    document.title = t(TITLES[current]);
    if (current !== "razgovor") route();
  });
  onNalog(() => {
    if (current === "home") drawHome();
  });
  window.addEventListener("hashchange", route);
  route();
  loadNalog();
}

boot();
