// Экран разговора: крупная фраза инспектора, распознанная реплика водителя, знак, остаток времени, «Закончить».
import { clear, fmtTime, h, icon, say } from "./dom.js?v=7271a8e";
import { getLang, onLang, t } from "./i18n.js?v=7271a8e";
import { renderRefusal } from "./odbijanje.js?v=7271a8e";
import { loadSigns } from "./znaki.js?v=7271a8e";

export function mount(root, app) {
  const pending = app.takePending();
  if (!pending) {
    location.replace("#/");
    return () => {};
  }
  if (pending.refusal) {
    renderRefusal(root, pending.refusal, app);
    return () => {};
  }
  if (pending.unsupported) {
    clear(root).append(
      h(
        "div",
        { class: "state-card", role: "alert", "data-state": "unsupported" },
        icon("alert"),
        h("h1", { id: "screen-h1", tabindex: "-1" }, t("talk.unsupported.title")),
        h("p", {}, t("talk.unsupported.text")),
        h("div", { class: "actions" }, h("a", { class: "btn btn-primary btn-wide", href: "#/znaki" }, t("refuse.signs")), h("a", { class: "btn btn-secondary btn-wide", href: "#/" }, t("common.home"))),
      ),
    );
    return () => {};
  }
  const razgovor = pending.razgovor;
  let status = "mic";
  let speaking = false;
  let officer = "";
  let you = "";
  let znak = null;
  let signs = [];
  let deadline = null;
  let level = 0;
  let tick = null;
  let alive = true;
  let micOff = false; // пауза «не слышу микрофон» (design AD-13): часы стоят, экран с «Продолжить»
  let frozenS = null; // остаток секунд на момент паузы
  let micErr = null; // ошибка микрофона при «Продолжить» посреди круга (denied | nomic | busy | other): круг на паузе
  let micKey = "talk.micoff"; // ступень паузы (AD-13): micoff - звука нет вовсе, noanswer - звучал, весь ход тишина
  let hint = false; // мягкая подсказка: звук идёт, речи нет два хода подряд

  const els = {};
  const live = buildLive();

  function buildLive() {
    els.time = h("span", { class: "timer-v", "data-testid": "time" }, "--:--");
    els.timeLbl = h("span", { class: "timer-l" });
    els.pill = h("p", { class: "pill", role: "status", "aria-live": "polite" });
    els.pillText = h("span");
    els.bars = h("span", { class: "bars", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"));
    els.pill.append(els.bars, els.pillText);
    els.officerL = h("p", { class: "eyebrow" });
    els.officerT = h("p", { class: "officer-text", lang: "en", "aria-live": "polite", "data-testid": "officer" });
    els.signImg = h("img", { class: "sign-img", alt: "", width: 240, height: 240 });
    els.signT = h("h2", {});
    els.signH = h("p", {});
    els.sign = h("div", { class: "card sign-card", hidden: true }, els.signImg, h("div", {}, els.signT, els.signH));
    els.youL = h("p", { class: "eyebrow" });
    els.youT = h("p", { class: "you-text", lang: "en", "data-testid": "you" });
    els.hint = h("p", { class: "hint", role: "status", "data-testid": "mic-hint", hidden: true });
    els.meter = h("span", { class: "meter-i" });
    els.meterWrap = h("div", { class: "meter", role: "img" }, els.meter);
    els.tipText = h("span");
    els.end = h("button", { class: "btn btn-end btn-wide", type: "button", "data-act": "end", onclick: () => razgovor.end() });
    return h(
      "div",
      { class: "talk" },
      h("div", { class: "talk-top" }, h("div", { class: "timer" }, els.timeLbl, els.time), els.pill),
      h("p", { class: "tip" }, icon("headset"), els.tipText),
      h("div", { class: "card officer" }, els.officerL, els.officerT),
      els.sign,
      h("div", { class: "card you" }, els.youL, els.youT, els.meterWrap, els.hint),
      h("div", { class: "talk-bar" }, els.end),
    );
  }

  function draw() {
    els.timeLbl.textContent = t("talk.time");
    els.officerL.textContent = t("talk.officer");
    els.officerT.textContent = officer || t("talk.officer.wait");
    els.officerT.classList.toggle("ph", !officer);
    els.youL.textContent = t("talk.you");
    els.youT.textContent = you || t("talk.you.wait");
    els.youT.classList.toggle("ph", !you);
    els.meterWrap.setAttribute("aria-label", t("talk.level"));
    els.meter.style.transform = `scaleX(${Math.min(1, level * 6).toFixed(2)})`;
    els.signT.textContent = t("talk.sign.title");
    els.signH.textContent = t("talk.sign.hint");
    els.tipText.textContent = t("talk.headphones");
    els.end.textContent = t("talk.end");
    els.hint.textContent = t("talk.hint.quiet");
    els.hint.hidden = !hint;
    els.end.disabled = status !== "live";
    const live = status === "live";
    els.pill.classList.toggle("speaking", live && speaking);
    els.pill.classList.toggle("listening", live && !speaking);
    els.pillText.textContent = !live ? t("talk.state.connecting") : speaking ? t("talk.state.speaking") : t("talk.state.listening");
    if (znak) {
      const s = signs.find((x) => x.id === znak);
      els.signImg.src = s ? s.slika : `znaki/${znak}.svg`;
      els.signImg.alt = t("quiz.alt.q");
      els.signImg.dataset.znak = znak;
    }
    els.sign.hidden = !znak;
    if (deadline !== null) els.time.textContent = fmtTime((deadline - Date.now()) / 1000);
  }

  function setView(node) {
    clear(root).append(node);
  }

  function stateCard(kind, actions = [], fine = null) {
    const heading = {
      mic: t("talk.mic.title"),
      connecting: t("talk.connecting"),
      denied: t("talk.denied.title"),
      nomic: t("talk.nomic.title"),
      busy: t("talk.busy.title"),
      other: t("talk.error.title"),
      micerr: t("talk.micerr.title"),
      ending: t("talk.ending"),
    }[kind];
    const text = {
      mic: t("talk.mic.text"),
      denied: t("talk.denied.text"),
      nomic: t("talk.nomic.text"),
      busy: t("talk.busy.text"),
      micerr: t("talk.micerr.text"),
    }[kind];
    const zhdem = kind === "mic" || kind === "connecting" || kind === "ending";
    return h(
      "div",
      { class: "state-card", role: zhdem ? "status" : "alert", "data-state": kind },
      zhdem
        ? h("div", { class: "skel skel-sign small" })
        : icon(["denied", "nomic", "busy", "micerr"].includes(kind) ? "mic" : "alert"),
      h("h1", { id: "screen-h1", tabindex: "-1" }, heading),
      text ? h("p", {}, text) : null,
      fine ? h("p", { class: "fine" }, fine) : null,
      zhdem ? h("div", { class: "skel skel-line" }) : null,
      actions.length ? h("div", { class: "actions" }, actions) : null,
    );
  }

  function micOffCard() {
    const go = h("button", { class: "btn btn-primary btn-wide", type: "button", "data-act": "mic-continue", onclick: () => {
      go.disabled = true;
      razgovor.resume();
    } }, t("talk.micoff.continue"));
    const end = h("button", { class: "btn btn-secondary btn-wide", type: "button", "data-act": "end", onclick: () => razgovor.end() }, t("talk.end"));
    return h(
      "div",
      { class: "state-card", role: "alert", "data-state": "micoff" },
      icon("mic"),
      h("h1", { id: "screen-h1", tabindex: "-1" }, t(`${micKey}.title`)),
      h("p", {}, t(`${micKey}.text`)),
      frozenS !== null ? h("p", { class: "fine" }, t("talk.micoff.left", { time: fmtTime(frozenS) })) : null,
      h("div", { class: "actions" }, go, end),
    );
  }

  /** Ошибка микрофона при «Продолжить» посреди круга: тот же круг на паузе, «Повторить» снова открывает микрофон. */
  function micErrCard() {
    const again = h("button", { class: "btn btn-primary btn-wide", type: "button", "data-act": "mic-retry", onclick: () => {
      again.disabled = true;
      razgovor.resume();
    } }, t("common.retry"));
    const end = h("button", { class: "btn btn-secondary btn-wide", type: "button", "data-act": "end", onclick: () => razgovor.end() }, t("talk.end"));
    const fine = frozenS !== null ? t("talk.micoff.left", { time: fmtTime(frozenS) }) : null;
    return stateCard(micErr === "other" ? "micerr" : micErr, [again, end], fine);
  }

  const retryBtn = () => h("button", { class: "btn btn-primary btn-wide", type: "button", onclick: () => app.startPractice() }, t("common.retry"));
  const homeBtn = () => h("a", { class: "btn btn-secondary btn-wide", href: "#/" }, t("common.home"));

  function render() {
    if (!alive) return;
    if (status === "live" && micOff) {
      setView(micErr ? micErrCard() : micOffCard());
      document.getElementById("screen-h1")?.focus({ preventScroll: true });
      return;
    }
    if (status === "live") {
      if (!els.time.isConnected) {
        setView(live);
        document.getElementById("screen-h1")?.remove();
        live.querySelector(".talk-top").prepend(h("h1", { id: "screen-h1", tabindex: "-1", class: "sr-only" }, t("title.talk")));
        document.getElementById("screen-h1").focus({ preventScroll: true });
      }
      draw();
      return;
    }
    if (status === "lost") {
      setView(lostCard());
    } else if (["denied", "nomic", "busy", "other"].includes(status)) {
      setView(stateCard(status, [retryBtn(), homeBtn()]));
    } else {
      setView(stateCard(status));
    }
  }

  let lostHist = [];
  function lostCard() {
    const lines = lostHist.map(([ko, tx]) => h("li", {}, h("strong", {}, `${t(`review.role.${ko}`)}: `), h("span", { lang: "en" }, tx)));
    return h(
      "div",
      { class: "state-card", role: "alert", "data-state": "lost" },
      icon("alert"),
      h("h1", { id: "screen-h1", tabindex: "-1" }, t("talk.lost.title")),
      h("p", {}, t("talk.lost.text")),
      lines.length ? h("div", { class: "heard" }, h("h2", {}, t("talk.lost.heard")), h("ul", {}, lines)) : null,
      h("div", { class: "actions" }, h("button", { class: "btn btn-primary btn-wide", type: "button", onclick: () => app.startPractice() }, t("talk.again")), homeBtn()),
    );
  }

  razgovor
    .on("status", (s) => {
      status = s;
      if (s === "ending") {
        clear(root);
        setView(stateCard("ending"));
        say(t("talk.ending"));
        return;
      }
      render();
    })
    .on("stanje", (m) => {
      znak = m.znak;
      if (typeof m.ostatak_s === "number") deadline = Date.now() + m.ostatak_s * 1000;
      draw();
    })
    .on("inspektor", (tx) => {
      officer = tx;
      draw();
    })
    .on("vozac", (tx) => {
      you = tx;
      hint = false;
      draw();
    })
    .on("mic", (m) => {
      micErr = null;
      if (m.stanje === "tiho") {
        micOff = true;
        frozenS = deadline !== null ? Math.max(0, (deadline - Date.now()) / 1000) : null;
        deadline = null;
        micKey = m.razlog === "tisina" ? "talk.noanswer" : "talk.micoff";
        say(t(`${micKey}.title`));
      } else {
        micOff = false;
        hint = false;
        if (typeof m.ostatak_s === "number") deadline = Date.now() + m.ostatak_s * 1000;
      }
      render();
    })
    .on("micError", (kind) => {
      micErr = kind;
      say(t(`talk.${kind === "other" ? "micerr" : kind}.title`));
      render();
    })
    .on("podskazka", () => {
      hint = true;
      draw();
    })
    .on("level", (v) => {
      level = v;
      els.meter.style.transform = `scaleX(${Math.min(1, v * 6).toFixed(2)})`;
    })
    .on("speaking", (v) => {
      speaking = v;
      if (status === "live") draw();
    })
    .on("refused", (razlog) => {
      alive = false;
      renderRefusal(root, razlog, app);
    })
    .on("lost", ({ hist }) => {
      status = "lost";
      lostHist = hist;
      render();
    })
    .on("done", (iz) => {
      alive = false;
      app.finishStop(iz);
    });

  loadSigns().then((s) => {
    signs = s;
    if (znak) draw();
  }).catch(() => {});

  tick = setInterval(() => {
    if (deadline !== null && status === "live") els.time.textContent = fmtTime((deadline - Date.now()) / 1000);
  }, 250);
  const off = onLang(() => {
    if (alive) render();
  });
  render();
  razgovor.run();

  return () => {
    alive = false;
    clearInterval(tick);
    off();
    razgovor.abort();
  };
}
