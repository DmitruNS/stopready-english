// Словари ru, es, en лежат в slovar/. Здесь только выбор языка, подстановка и применение к DOM.
import en from "./slovar/en.js?v=7271a8e";
import ru from "./slovar/ru.js?v=7271a8e";
import es from "./slovar/es.js?v=7271a8e";
import { store } from "./storage.js?v=7271a8e";

export const DICT = { en, ru, es };
export const LANGS = ["ru", "es", "en"];
let lang = "en";
const listeners = new Set();

export function detectLang(nav = globalThis.navigator) {
  const saved = store.get("lang");
  if (LANGS.includes(saved)) return saved;
  for (const l of nav?.languages?.length ? nav.languages : [nav?.language || "en"]) {
    const p = String(l).slice(0, 2).toLowerCase();
    if (p === "ru" || p === "es") return p;
  }
  return "en";
}

export function getLang() {
  return lang;
}

export function setLang(l, { persist = true } = {}) {
  if (!LANGS.includes(l)) return;
  lang = l;
  if (persist) store.set("lang", l);
  document.documentElement.lang = l;
  applyDom(document);
  for (const cb of listeners) cb(l);
}

export function onLang(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function t(key, vars) {
  let s = DICT[lang][key] ?? DICT.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** Язык разбора: ru и es есть у шлюза. Для en берём первый ru/es из языков браузера, иначе es. */
export function reviewLangDefault(nav = globalThis.navigator) {
  const saved = store.get("reviewLang");
  if (saved === "ru" || saved === "es") return saved;
  if (lang === "ru" || lang === "es") return lang;
  for (const l of nav?.languages || []) {
    const p = String(l).slice(0, 2).toLowerCase();
    if (p === "ru" || p === "es") return p;
  }
  return "es";
}

/** data-i18n="ключ" -> textContent; data-i18n-attr="aria-label:ключ;title:ключ" -> атрибуты. */
export function applyDom(root) {
  for (const el of root.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll("[data-i18n-attr]")) {
    for (const pair of el.dataset.i18nAttr.split(";")) {
      const [a, k] = pair.split(":");
      if (a && k) el.setAttribute(a.trim(), t(k.trim()));
    }
  }
}
