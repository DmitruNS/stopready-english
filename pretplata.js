// Подписка: статус, остаток голосового времени сегодня, управление в Whop; возврат с checkout (#posle-oplate).
import { clear, h, icon, say } from "./dom.js?v=ec8a06c";
import { getLang, t } from "./i18n.js?v=ec8a06c";
import { renderPlans } from "./planovi.js?v=ec8a06c";
import { hasAccess, loadNalog, nalog, resetTime } from "./stanje.js?v=ec8a06c";

const STATUS_KEY = { trialing: "sub.status.trialing", active: "sub.status.active", canceling: "sub.status.canceling" };
const PLAN_KEY = { nedelja: "sub.plan.nedelja", mesec: "sub.plan.mesec" };

function dateText(v) {
  if (!v) return "";
  const d = typeof v === "number" ? new Date(v > 1e11 ? v : v * 1000) : new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : new Intl.DateTimeFormat(getLang(), { dateStyle: "long" }).format(d);
}

export function mount(root, app, { after = false } = {}) {
  const box = h("div", { class: "sub" });
  let attempts = 0;
  let timer = null;
  let alive = true;
  const title = h("h1", { id: "screen-h1", tabindex: "-1" }, t(after ? "sub.after.title" : "sub.title"));
  root.append(
    h(
      "div",
      { class: "screen-head" },
      h("a", { class: "back", href: "#/" }, icon("back"), h("span", {}, t("common.home"))),
      title,
    ),
    box,
  );

  function skeleton() {
    clear(box).append(
      h("div", { class: "state-card soft", role: "status" }, h("span", { class: "sr-only" }, t("sub.loading")), h("div", { class: "skel skel-line" }), h("div", { class: "skel skel-block" })),
    );
  }

  function failed() {
    clear(box).append(
      h(
        "div",
        { class: "state-card", role: "alert", "data-state": "error" },
        icon("alert"),
        h("h2", {}, t("sub.error.title")),
        h("p", {}, t("sub.error.text")),
        h("button", { class: "btn btn-primary btn-wide", type: "button", onclick: refresh }, t("common.retry")),
      ),
    );
  }

  function plansBlock() {
    const host = h("div", { class: "plans" });
    renderPlans(host);
    return [h("h2", { class: "sec" }, t("plan.title")), host, h("p", { class: "fine" }, t("plan.note"))];
  }

  function show() {
    const d = nalog.data;
    const p = d.pretplata;
    if (!p) {
      clear(box).append(h("div", { class: "card" }, h("h2", {}, t("sub.none.title")), h("p", {}, t("sub.none.text"))), ...plansBlock());
      return;
    }
    const min = Math.floor((d.ostatak_dan_s || 0) / 60);
    const rows = [
      [t("sub.status"), h("span", { class: `st st-${p.dostup ? "on" : "off"}`, "data-status": p.status }, t(STATUS_KEY[p.status] || "sub.status.other"))],
      PLAN_KEY[p.plan] ? [t("sub.plan"), t(PLAN_KEY[p.plan])] : null, // шлюз отдаёт ключ плана или null, id провайдера не показывается
      p.kraj_perioda ? [t("sub.until"), dateText(p.kraj_perioda)] : null,
      p.dostup ? [t("sub.today"), h("span", { class: "tabular" }, t("sub.min", { n: min }))] : null,
    ].filter(Boolean);
    clear(box).append(
      h(
        "div",
        { class: "card status-card" },
        h("dl", {}, rows.map(([k, v]) => h("div", { class: "srow" }, h("dt", {}, k), h("dd", {}, v)))),
        p.dostup && d.ostatak_dan_s < 30 ? h("p", { class: "note" }, icon("info"), h("span", {}, t("sub.reset", { time: resetTime(getLang()) }))) : null,
        h(
          "div",
          { class: "actions row" },
          p.dostup ? h("button", { class: "btn btn-primary btn-wide", type: "button", onclick: () => app.startPractice() }, icon("mic"), t("sub.start")) : null,
          p.upravljanje ? h("a", { class: "btn btn-secondary btn-wide", href: p.upravljanje, rel: "noopener", target: "_blank" }, t("sub.manage")) : null,
        ),
      ),
      ...(p.dostup ? [] : plansBlock()),
    );
  }

  function afterView() {
    if (hasAccess()) {
      title.textContent = t("sub.title"); // оплата подтверждена: «Проверяем оплату» больше не правда
      show();
      box.prepend(h("p", { class: "banner ok", role: "status" }, icon("check"), h("span", {}, t("sub.after.ok"))));
      say(t("sub.after.ok"));
      return;
    }
    if (attempts < 6) {
      clear(box).append(h("div", { class: "state-card soft", role: "status", "data-state": "waiting" }, h("p", { class: "lead" }, t("sub.after.wait")), h("div", { class: "skel skel-line" })));
      return;
    }
    clear(box).append(
      h(
        "div",
        { class: "state-card", role: "status", "data-state": "waiting-long" },
        h("p", { class: "lead" }, t("sub.after.wait")),
        h("button", { class: "btn btn-primary btn-wide", type: "button", onclick: () => ((attempts = 0), poll()) }, t("sub.after.recheck")),
      ),
    );
  }

  async function poll() {
    if (!alive) return;
    attempts += 1;
    await loadNalog();
    if (!alive) return;
    if (nalog.status === "error") return failed();
    afterView();
    if (!hasAccess() && attempts < 6) timer = setTimeout(poll, 2500);
  }

  async function refresh() {
    skeleton();
    await loadNalog();
    if (!alive) return;
    if (nalog.status === "error") failed();
    else show();
  }

  if (after) poll();
  else if (nalog.status === "ok") show();
  else refresh();
  return () => {
    alive = false;
    clearTimeout(timer);
  };
}
