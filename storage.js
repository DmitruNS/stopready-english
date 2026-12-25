// localStorage с запасом в памяти: в приватном режиме и при запрете хранилища страница работает, но не помнит.
const mem = new Map();
const P = "sr.";

function read(k) {
  try {
    const v = globalThis.localStorage.getItem(P + k);
    return v === null ? (mem.has(k) ? mem.get(k) : null) : v;
  } catch {
    return mem.has(k) ? mem.get(k) : null;
  }
}
function write(k, v) {
  mem.set(k, v);
  try {
    globalThis.localStorage.setItem(P + k, v);
  } catch {
    /* хранилище закрыто: значение живёт до перезагрузки страницы */
  }
}
function drop(k) {
  mem.delete(k);
  try {
    globalThis.localStorage.removeItem(P + k);
  } catch {
    /* нечего удалять */
  }
}

export const store = {
  get(k, fallback = null) {
    const v = read(k);
    if (v === null) return fallback;
    try {
      return JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(k, v) {
    write(k, JSON.stringify(v));
  },
  remove: drop,
  /** Удалить всё, что страница хранила у водителя (кнопка «Удалить мои данные»). */
  clearAll() {
    for (const k of ["lang", "consent", "session", "reviewLang"]) drop(k);
  },
};
