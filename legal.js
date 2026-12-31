// Правовые страницы: переключатель языка и блок «Простыми словами». Юридический текст всегда на английском (он главный).
import { DICT, detectLang, LANGS } from "./i18n.js?v=ec8a06c";
import { store } from "./storage.js?v=ec8a06c";

const doc = document.querySelector("main").dataset.doc;
const box = document.getElementById("plain");
const sw = document.getElementById("lang-switch");

function draw(lang) {
  sw.replaceChildren();
  for (const l of LANGS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "lang-b";
    b.lang = l;
    b.dataset.lang = l;
    b.textContent = l.toUpperCase();
    b.setAttribute("aria-pressed", String(l === lang));
    b.setAttribute("aria-label", { ru: "Русский", es: "Español", en: "English" }[l]);
    b.addEventListener("click", () => {
      store.set("lang", l);
      draw(l);
    });
    sw.append(b);
  }
  const d = DICT[lang];
  document.querySelector(".back").textContent = d["legal.back"];
  box.replaceChildren();
  if (lang === "en") {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.lang = lang;
  const h2 = document.createElement("h2");
  h2.textContent = d["legal.plain"];
  const ul = document.createElement("ul");
  for (const n of [1, 2, 3]) {
    const li = document.createElement("li");
    li.textContent = d[`${doc}.sum${n}`];
    ul.append(li);
  }
  const note = document.createElement("p");
  note.className = "when";
  note.textContent = d["legal.lang.note"];
  box.append(h2, ul, note);
}

draw(detectLang());
