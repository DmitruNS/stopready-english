// Викторина по знакам: бесплатно, без учётки и без шлюза (spec «Знаки бесплатно и без сервера»).
import { clear, h, icon, say } from "./dom.js";
import { getLang, t } from "./i18n.js";

let cache = null;

export function loadSigns() {
  if (!cache) {
    cache = fetch(new URL("./znaki.json", import.meta.url))
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .catch((e) => {
        cache = null;
        throw e;
      });
  }
  return cache;
}

function shuffle(a, rng) {
  const x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

/** Вопросы: все знаки в случайном порядке; 3 неверных названия, два из той же серии (R, W, S), чтобы выбор был честным. */
export function buildQuiz(signs, rng = Math.random) {
  return shuffle(signs, rng).map((sign) => {
    const others = signs.filter((s) => s.id !== sign.id && s.en !== sign.en);
    const same = shuffle(others.filter((s) => s.id[0] === sign.id[0]), rng).slice(0, 2);
    const rest = shuffle(others.filter((s) => !same.includes(s)), rng).slice(0, 3 - same.length);
    const options = shuffle([sign, ...same, ...rest], rng);
    return { sign, options, correct: options.indexOf(sign) };
  });
}

function translation(sign) {
  const lang = getLang();
  const langs = lang === "en" ? ["ru", "es"] : [lang];
  return h(
    "div",
    { class: "tr" },
    langs.map((l) =>
      h("p", {}, h("span", { class: "tr-l" }, lang === "en" ? t(`quiz.tr.${l}`) : t("quiz.tr.label")), " ", sign[l]),
    ),
  );
}

export function mount(root, app) {
  let quiz = null;
  let i = 0;
  let results = [];
  const box = h("div", { class: "quiz" });
  root.append(
    h(
      "div",
      { class: "screen-head" },
      h("a", { class: "back", href: "#/" }, icon("back"), h("span", {}, t("common.home"))),
      h("h1", { id: "screen-h1", tabindex: "-1" }, t("quiz.title")),
    ),
    box,
    h("p", { class: "fine" }, t("quiz.credit")),
  );

  function skeleton() {
    clear(box).append(
      h(
        "div",
        { class: "skel-wrap", role: "status" },
        h("span", { class: "sr-only" }, t("quiz.loading")),
        h("div", { class: "skel skel-sign" }),
        h("div", { class: "skel skel-line" }),
        [1, 2, 3, 4].map(() => h("div", { class: "skel skel-opt" })),
      ),
    );
  }

  function failed() {
    clear(box).append(
      h(
        "div",
        { class: "state-card", role: "alert" },
        icon("alert"),
        h("h2", {}, t("quiz.error.title")),
        h("p", {}, t("quiz.error.text")),
        h("button", { class: "btn btn-primary", type: "button", onclick: start }, t("common.retry")),
      ),
    );
  }

  async function start() {
    skeleton();
    let signs;
    try {
      signs = await loadSigns();
    } catch {
      failed();
      return;
    }
    quiz = buildQuiz(signs);
    i = 0;
    results = [];
    question();
  }

  function question() {
    const q = quiz[i];
    let answered = false;
    const img = h("img", { class: "sign-img", src: q.sign.slika, alt: t("quiz.alt.q"), width: 240, height: 240, "data-znak": q.sign.id });
    const fb = h("div", { class: "feedback", "aria-live": "polite" });
    const opts = q.options.map((o, idx) =>
      h(
        "button",
        {
          class: "opt",
          type: "button",
          "data-idx": idx,
          onclick: () => pick(idx),
        },
        h("span", { class: "opt-l", "aria-hidden": "true" }, "ABCD"[idx]),
        h("span", { class: "opt-t" }, o.en),
      ),
    );
    function pick(idx) {
      if (answered) return;
      answered = true;
      const ok = idx === q.correct;
      results.push({ sign: q.sign, ok });
      img.alt = q.sign.en;
      for (const [k, b] of opts.entries()) {
        b.setAttribute("aria-disabled", "true");
        if (k === q.correct) {
          b.classList.add("right");
          b.prepend(icon("check"));
        } else if (k === idx) {
          b.classList.add("wrong");
          b.prepend(icon("cross"));
        } else b.classList.add("dim");
      }
      const last = i === quiz.length - 1;
      const next = h("button", { class: "btn btn-primary btn-wide", type: "button", onclick: () => (last ? result() : (i++, question())) }, t(last ? "quiz.finish" : "quiz.next"));
      clear(fb).append(
        h("p", { class: `verdict ${ok ? "ok" : "bad"}` }, ok ? t("quiz.correct") : t("quiz.wrong")),
        h("p", { class: "sign-name", lang: "en" }, q.sign.en),
        h("p", { class: "sign-meaning-l" }, t("quiz.meaning")),
        h("p", { class: "sign-meaning", lang: "en" }, q.sign.znacenje_en),
        translation(q.sign),
        next,
      );
      say(`${ok ? t("quiz.correct") : t("quiz.wrong")} ${q.sign.en}`);
      next.focus({ preventScroll: false });
    }
    clear(box).append(
      h(
        "div",
        { class: "progress" },
        h("p", { class: "progress-t" }, t("quiz.progress", { n: i + 1, total: quiz.length })),
        h("div", { class: "bar", role: "presentation" }, h("span", { style: `width:${(i / quiz.length) * 100}%` })),
      ),
      h("div", { class: "sign-stage" }, img),
      h("h2", { class: "q" }, t("quiz.q")),
      h("div", { class: "opts", role: "group", "aria-label": t("quiz.q") }, opts),
      fb,
    );
    document.getElementById("screen-h1")?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function result() {
    const n = results.filter((r) => r.ok).length;
    const missed = results.filter((r) => !r.ok);
    clear(box).append(
      h(
        "div",
        { class: "result" },
        h("h2", {}, t("quiz.result.title")),
        h("p", { class: "score", "data-score": n }, t("quiz.result.score", { n, total: results.length })),
        missed.length
          ? h(
              "div",
              {},
              h("h3", {}, t("quiz.result.missed")),
              h(
                "ul",
                { class: "missed" },
                missed.map((m) =>
                  h(
                    "li",
                    {},
                    h("img", { src: m.sign.slika, alt: m.sign.en, width: 64, height: 64 }),
                    h("div", {}, h("strong", { lang: "en" }, m.sign.en), h("span", {}, getLang() === "en" ? m.sign.znacenje_en : m.sign[getLang()])),
                  ),
                ),
              ),
            )
          : h("p", { class: "verdict ok" }, t("quiz.result.perfect")),
        h(
          "div",
          { class: "actions" },
          h("button", { class: "btn btn-primary btn-wide", type: "button", onclick: () => app.startPractice() }, icon("mic"), t("quiz.practice")),
          h("button", { class: "btn btn-secondary btn-wide", type: "button", onclick: start }, t("quiz.again")),
        ),
      ),
    );
    window.scrollTo(0, 0);
    say(t("quiz.result.score", { n, total: results.length }));
  }

  start();
  return () => {};
}
