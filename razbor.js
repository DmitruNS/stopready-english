// Разбор: стенограмма, по каждому ответу ошибки и образец, итог, смена языка разбора (design AD-4).
// Ответы шлюза кладутся в сохранённую сессию по языку: повторный показ языка не тратит один из 3 разборов.
import { gate } from "./api.js?v=ba7b08f";
import { clear, fmtTime, h, icon, say } from "./dom.js?v=ba7b08f";
import { reviewLangDefault, t } from "./i18n.js?v=ba7b08f";
import { store } from "./storage.js?v=ba7b08f";

/** Реплики водителя D1..DN с вопросом инспектора перед каждой (как trenazer/razbor.py: vozac). */
export function driverTurns(istorija) {
  const out = [];
  let q = "";
  for (const [ko, tx] of istorija) {
    if (ko === "Officer") q = tx;
    else out.push({ q, a: tx });
  }
  return out;
}

export function loadSession() {
  const s = store.get("session");
  return s && Array.isArray(s.istorija) && s.token ? s : null;
}

export function mount(root, app) {
  const session = loadSession();
  if (!session) {
    clear(root).append(
      h(
        "div",
        { class: "state-card", "data-state": "empty" },
        icon("info"),
        h("h1", { id: "screen-h1", tabindex: "-1" }, t("review.empty.title")),
        h("p", {}, t("review.empty.text")),
        h("div", { class: "actions" }, h("button", { class: "btn btn-primary btn-wide", type: "button", onclick: () => app.startPractice() }, icon("mic"), t("home.cta.start"))),
      ),
    );
    return () => {};
  }
  let lang = reviewLangDefault();
  let alive = true;
  const body = h("div", { class: "review-body" });
  const trans = transcriptBlock(session);

  const langBtns = ["ru", "es"].map((l) =>
    h("button", { class: "seg-b", type: "button", "data-rl": l, "aria-pressed": String(l === lang), lang: l, onclick: () => choose(l) }, l === "ru" ? "Русский" : "Español"),
  );
  function choose(l) {
    if (l === lang && body.dataset.state !== "error") return;
    lang = l;
    store.set("reviewLang", l);
    for (const b of langBtns) b.setAttribute("aria-pressed", String(b.dataset.rl === l));
    load();
  }

  root.append(
    h(
      "div",
      { class: "screen-head" },
      h("a", { class: "back", href: "#/" }, icon("back"), h("span", {}, t("common.home"))),
      h("h1", { id: "screen-h1", tabindex: "-1" }, t("review.title")),
      h("p", { class: "muted" }, t("review.length", { time: fmtTime(session.trajanje_s || 0) })),
    ),
    h("div", { class: "seg-row" }, h("span", { class: "seg-l", id: "rl-label" }, t("review.lang")), h("div", { class: "seg", role: "group", "aria-labelledby": "rl-label" }, langBtns)),
    body,
    trans,
    h("p", { class: "fine" }, t("review.disclaimer")),
    h(
      "div",
      { class: "actions row" },
      h("button", { class: "btn btn-primary btn-wide", type: "button", onclick: () => app.startPractice() }, icon("mic"), t("review.again")),
      h("a", { class: "btn btn-secondary btn-wide", href: "#/znaki" }, t("review.signs")),
    ),
    h("button", { class: "linkbtn", type: "button", "data-act": "delete-session", onclick: () => {
      store.remove("session");
      say(t("review.deleted"));
      location.hash = "#/";
    } }, t("review.delete")),
  );

  function skeleton() {
    trans.open = true;
    body.dataset.state = "loading";
    clear(body).append(
      h(
        "div",
        { class: "state-card soft", role: "status" },
        h("h2", {}, t("review.loading.title")),
        h("p", {}, t("review.loading.text")),
        h("div", { class: "skel skel-line" }),
        h("div", { class: "skel skel-block" }),
        h("div", { class: "skel skel-block" }),
      ),
    );
  }

  function failed(razlog) {
    trans.open = true;
    body.dataset.state = "error";
    const known = ["ulaz", "jezik", "token", "rok", "limit", "nije_zavrsen", "vendor", "net"];
    const k = known.includes(razlog) ? razlog : "other";
    const canRetry = k === "vendor" || k === "net" || k === "other";
    clear(body).append(
      h(
        "div",
        { class: "state-card", role: "alert", "data-razlog": k },
        icon("alert"),
        h("p", { class: "lead" }, t(`review.err.${k}`)),
        h("div", { class: "actions" }, canRetry ? h("button", { class: "btn btn-primary btn-wide", type: "button", "data-act": "retry", onclick: load }, t("common.retry")) : null),
      ),
    );
  }

  async function load() {
    const cached = session.razbori?.[lang];
    if (cached) return show(cached);
    skeleton();
    const asked = lang;
    let r;
    try {
      r = await gate.razbor({ razbor: session.token, jezik: asked, istorija: session.istorija });
    } catch {
      r = { ok: false, razlog: "net" };
    }
    if (!alive || asked !== lang) return;
    if (!r.ok) return failed(r.razlog);
    session.razbori = { ...(session.razbori || {}), [asked]: r.razbor };
    store.set("session", session);
    show(r.razbor);
  }

  function show(razbor) {
    trans.open = false;
    body.dataset.state = "ok";
    const turns = driverTurns(session.istorija);
    const byNo = new Map(razbor.odgovori.map((o) => [o.broj, o]));
    const missing = new Set(razbor.bez_razbora || []);
    const cards = [];
    for (let n = 1; n <= turns.length; n++) {
      if (byNo.has(n)) cards.push(answerCard(byNo.get(n), n));
      else if (missing.has(n) || !byNo.has(n)) cards.push(noAnalysisCard(turns[n - 1], n));
    }
    clear(body).append(summary(razbor.itog), h("h2", { class: "sec" }, t("review.answers")), h("div", { class: "answers" }, cards));
    say(t("review.title"));
  }

  load();
  return () => {
    alive = false;
  };
}

function summary(itog) {
  if (!itog) return h("div");
  return h(
    "section",
    { class: "card summary", "aria-labelledby": "sum-h" },
    h("h2", { id: "sum-h" }, t("review.summary")),
    // пустой итог: шлюз отбросил примеры, которых нет в репликах водителя с ошибкой (честное «ошибок нет»)
    !(itog.glavne_greske || []).length
      ? h("p", { class: "good", "data-itog-prazan": "" }, icon("check"), h("span", {}, t("review.summary.none")))
      : h(
      "ol",
      { class: "main-errors" },
      (itog.glavne_greske || []).map((g, i) =>
        h(
          "li",
          {},
          // opis пустой: шлюз взял исправление карточки (razbor.obradi_itog), вид ошибки называет словарь
          h("p", { class: "me-t" }, g.opis || (g.vrsta ? t(`review.kind.${g.vrsta}`) : "")),
          h("p", { class: "pair" }, h("span", { class: "was" }, h("small", {}, t("review.was")), h("span", { lang: "en" }, g.bilo)), h("span", { class: "fix" }, h("small", {}, t("review.better")), h("span", { lang: "en" }, g.treba))),
        ),
      ),
    ),
    itog.trenirati ? h("div", { class: "next" }, h("h3", {}, t("review.next")), h("p", {}, itog.trenirati)) : null,
  );
}

function qa(q, a) {
  return [
    h("p", { class: "qa" }, h("small", {}, t("review.q")), h("span", { lang: "en" }, q || "")),
    h("p", { class: "qa qa-you" }, h("small", {}, t("review.a")), a ? h("span", { lang: "en" }, a) : h("span", { class: "muted" }, t("review.noanswer"))),
  ];
}

function answerCard(o, n) {
  return h(
    "article",
    { class: "card answer", "data-broj": o.broj },
    h("h3", {}, t("review.answer.n", { n })),
    qa(o.pitanje, o.odgovor),
    !o.razumeo_pitanje ? h("p", { class: "note" }, icon("info"), h("span", {}, t("review.notunderstood"))) : null,
    o.greske?.length
      ? h(
          "div",
          { class: "mistakes" },
          h("h4", {}, t("review.mistakes")),
          h(
            "ul",
            {},
            o.greske.map((g) =>
              h(
                "li",
                {},
                h("span", { class: `kind k-${g.vrsta}` }, t(`review.kind.${g.vrsta}`)),
                // ispravka - только английские слова (razbor.sema_odgovori), объяснение - zasto; у вида smisao
                // исправлять слова нечего: «как исправить» не показывается
                h("p", { class: "pair" }, h("span", { class: "was" }, h("small", {}, t("review.was")), h("span", { lang: "en" }, g.bilo)), g.ispravka ? h("span", { class: "fix" }, h("small", {}, t("review.better")), h("span", { lang: "en" }, g.ispravka)) : null),
                g.zasto ? h("p", { class: "mwhy" }, g.zasto) : null,
              ),
            ),
          ),
        )
      : o.delimicno
        ? h("p", { class: "note" }, icon("info"), h("span", {}, t("review.partial")))
        : o.razumeo_pitanje
          ? h("p", { class: "good" }, icon("check"), h("span", {}, t("review.good")))
          : null,
    // образец пуст, когда код не выдумывает его (razbor.tema_kartica: подвопрос не узнан, образец модели повторял ответ)
    o.obrazac ? h("div", { class: "model" }, h("small", {}, t("review.model")), h("p", { lang: "en" }, o.obrazac)) : null,
    o.objasnjenje ? h("p", { class: "why" }, h("small", {}, t("review.why")), h("span", {}, o.objasnjenje)) : null,
  );
}

function noAnalysisCard(turn, n) {
  return h(
    "article",
    { class: "card answer none", "data-broj": n, "data-bez": "1" },
    h("h3", {}, t("review.answer.n", { n })),
    qa(turn.q, turn.a),
    h("p", { class: "note" }, icon("info"), h("span", {}, h("strong", {}, t("review.noanalysis")), " ", t("review.noanalysis.text"))),
  );
}

function transcriptBlock(session) {
  const lines = session.istorija.map(([ko, tx]) =>
    h("li", { class: ko === "Officer" ? "tl-o" : "tl-d" }, h("strong", {}, t(`review.role.${ko}`)), h("span", { lang: "en" }, tx || t("review.noanswer"))),
  );
  const det = h("details", { class: "card transcript", open: true, "data-testid": "transcript" }, h("summary", {}, t("review.transcript.show", { n: session.istorija.length })), h("ol", {}, lines));
  return det;
}
