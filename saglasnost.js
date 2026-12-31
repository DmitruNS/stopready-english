// Согласие на передачу голоса стороннему ИИ-провайдеру: до первого запроса микрофона (design AD-7).
import { store } from "./storage.js?v=ec8a06c";

export function hasConsent() {
  return store.get("consent")?.v === 1;
}

/** Показывает диалог и возвращает true, если водитель согласился. Без согласия микрофон не запрашивается. */
export function askConsent() {
  if (hasConsent()) return Promise.resolve(true);
  const dlg = document.getElementById("dlg-consent");
  return new Promise((resolve) => {
    const done = (ok) => {
      dlg.removeEventListener("close", onClose);
      dlg.querySelector("[data-act=agree]").onclick = null;
      dlg.querySelector("[data-act=cancel]").onclick = null;
      if (dlg.open) dlg.close();
      resolve(ok);
    };
    const onClose = () => done(false);
    dlg.addEventListener("close", onClose);
    dlg.querySelector("[data-act=agree]").onclick = () => {
      store.set("consent", { v: 1, t: Date.now() });
      done(true);
    };
    dlg.querySelector("[data-act=cancel]").onclick = () => done(false);
    dlg.showModal();
  });
}
