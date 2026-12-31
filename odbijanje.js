// Отказ в разговоре словами и с действием (коды razlog шлюза: trenazer/kvote.py и server.py /v1/karta).
import { clear, h, icon } from "./dom.js?v=ec8a06c";
import { getLang, t } from "./i18n.js?v=ec8a06c";
import { resetTime } from "./stanje.js?v=ec8a06c";

const KNOWN = ["budzet", "proba_uredjaj", "proba_ip", "proba_potrosnja", "bez_pretplate", "dan", "otvoren", "bez_uredjaja", "net"];
const TRIAL = new Set(["proba_uredjaj", "proba_ip", "proba_potrosnja", "bez_pretplate"]);

export function refusalKey(razlog) {
  return KNOWN.includes(razlog) ? razlog : "other";
}

export function renderRefusal(root, razlog, app) {
  const k = refusalKey(razlog);
  const actions = [];
  if (TRIAL.has(k)) {
    actions.push(h("a", { class: "btn btn-primary btn-wide", href: "#/podpiska", "data-act": "trial" }, t("refuse.trial")));
  }
  if (!TRIAL.has(k) && k !== "dan") {
    actions.push(h("button", { class: "btn btn-primary btn-wide", type: "button", "data-act": "retry", onclick: () => app.startPractice() }, t("common.retry")));
  }
  actions.push(h("a", { class: "btn btn-secondary btn-wide", href: "#/znaki" }, t("refuse.signs")));
  clear(root).append(
    h(
      "div",
      { class: "state-card", role: "alert", "data-refusal": k },
      icon("alert"),
      h("h1", { id: "screen-h1", tabindex: "-1" }, t(`refuse.${k}.title`)),
      h("p", {}, t(`refuse.${k}.text`, { time: resetTime(getLang()) })),
      h("div", { class: "actions" }, actions),
    ),
  );
}
