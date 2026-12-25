// Карточки тарифов: неделя и месяц, пробный период 3 дня, checkout Whop (design AD-8). Нужны на главной и в «Подписке».
import { gate } from "./api.js";
import { PLANS } from "./config.js";
import { clear, h } from "./dom.js";
import { t } from "./i18n.js";
import { loadNalog } from "./stanje.js";

async function openCheckout(planId, btn, err) {
  err.hidden = true;
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = t("plan.checkout.opening");
  let r;
  try {
    r = await gate.checkout(planId);
    if (!r.ok && r.razlog === "bez_uredjaja") {
      await loadNalog();
      r = await gate.checkout(planId);
    }
  } catch {
    r = { ok: false };
  }
  if (r.ok) {
    location.assign(r.url);
    return;
  }
  btn.disabled = false;
  btn.textContent = label;
  err.textContent = t("plan.checkout.error");
  err.hidden = false;
}

export function renderPlans(host) {
  clear(host);
  for (const p of [PLANS.nedelja, PLANS.mesec]) {
    const best = p.id === "mesec";
    const err = h("p", { class: "err", role: "alert", hidden: true });
    const btn = h("button", { class: "btn btn-primary btn-wide", type: "button", "data-plan": p.id }, t("plan.cta"));
    btn.addEventListener("click", () => openCheckout(p.id, btn, err));
    host.append(
      h(
        "article",
        { class: `plan${best ? " best" : ""}`, "data-plan-card": p.id },
        best ? h("span", { class: "badge" }, t("plan.badge")) : null,
        h("h3", {}, t(p.id === "mesec" ? "plan.month.name" : "plan.week.name")),
        h("p", { class: "price" }, h("span", { class: "amt" }, `$${p.price}`), h("span", { class: "per" }, t(`plan.per.${p.per}`))),
        h("p", { class: "trial" }, t("plan.trial")),
        h("ul", {}, [t("plan.li1"), t("plan.li2"), t("plan.li3")].map((x) => h("li", {}, x))),
        btn,
        err,
      ),
    );
  }
}
