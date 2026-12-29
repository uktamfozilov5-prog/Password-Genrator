"use strict";

const STORAGE_KEY = "passwordGeneratorSettings";
const AMBIGUOUS = /[0Oo1lI|]/g;
const SETS = {
  uppercase: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lowercase: "abcdefghijklmnopqrstuvwxyz",
  numbers: "0123456789",
  symbols: "!@#$%^&*()_+-=[]{}|;:,.<>?",
};
const OPTION_NAMES = Object.keys(SETS);

const $ = (id) => document.getElementById(id);
const el = {
  form: $("passwordForm"),
  output: $("passwordOutput"),
  copy: $("copyBtn"),
  refresh: $("refreshBtn"),
  theme: $("themeBtn"),
  length: $("lengthInput"),
  lengthValue: $("lengthValue"),
  meter: $("meter").children,
  strength: $("strengthText"),
  entropy: $("entropyText"),
  error: $("optionsError"),
  noAmbiguous: $("noAmbiguous"),
  history: $("historyList"),
  historyEmpty: $("historyEmpty"),
};
const history = [];

function settings() {
  const result = { length: Number(el.length.value), noAmbiguous: el.noAmbiguous.checked, dark: document.documentElement.dataset.theme === "dark" };
  for (const name of OPTION_NAMES) result[name] = $(name).checked;
  return result;
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings())); } catch { /* storage unavailable */ }
}

function load() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { /* corrupted */ }
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  if (saved && typeof saved === "object") {
    const length = Number(saved.length);
    if (Number.isInteger(length) && length >= 6 && length <= 64) el.length.value = String(length);
    for (const name of OPTION_NAMES) if (typeof saved[name] === "boolean") $(name).checked = saved[name];
    if (typeof saved.noAmbiguous === "boolean") el.noAmbiguous.checked = saved.noAmbiguous;
    setTheme(typeof saved.dark === "boolean" ? saved.dark : prefersDark, false);
  } else {
    setTheme(prefersDark, false);
  }
}

function setTheme(dark, persist = true) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  el.theme.textContent = dark ? "☀️" : "🌙";
  el.theme.setAttribute("aria-label", dark ? "Включить светлую тему" : "Включить тёмную тему");
  if (persist) save();
}

// Unbiased random integer in [0, max) using rejection sampling.
function randomIndex(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % max;
}

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function activeSets() {
  return OPTION_NAMES.filter((name) => $(name).checked).map((name) =>
    el.noAmbiguous.checked ? SETS[name].replace(AMBIGUOUS, "") : SETS[name]);
}

// Guarantees at least one character from every selected set.
function generate(length, sets) {
  const all = sets.join("");
  const chars = sets.map((set) => set[randomIndex(set.length)]);
  while (chars.length < length) chars.push(all[randomIndex(all.length)]);
  return shuffle(chars).join("");
}

function updateStrength() {
  const length = Number(el.length.value);
  el.lengthValue.textContent = String(length);
  const pool = activeSets().join("").length;
  const bits = pool ? Math.round(length * Math.log2(pool)) : 0;
  const levels = [
    [0, "Слабый", "#e11d48"],
    [45, "Средний", "#f59e0b"],
    [70, "Надёжный", "#22c55e"],
    [100, "Очень надёжный", "#7c3aed"],
  ];
  let level = 0;
  levels.forEach(([min], i) => { if (bits >= min) level = i; });
  const [, label, color] = levels[level];
  Array.from(el.meter).forEach((bar, i) => { bar.style.background = i <= level && bits ? color : ""; });
  el.strength.textContent = bits ? label : "—";
  el.strength.style.color = color;
  el.entropy.textContent = bits ? `≈ ${bits} бит энтропии` : "";
}

function renderHistory() {
  el.history.replaceChildren(...history.map((pw) => {
    const li = document.createElement("li");
    const text = document.createElement("span");
    text.textContent = pw;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Копировать";
    btn.addEventListener("click", async () => { btn.textContent = (await copyText(pw)) ? "Скопировано" : "Ошибка"; setTimeout(() => { btn.textContent = "Копировать"; }, 1400); });
    li.append(text, btn);
    return li;
  }));
  el.historyEmpty.hidden = history.length > 0;
}

function run() {
  const sets = activeSets();
  el.error.hidden = sets.length > 0;
  updateStrength();
  if (!sets.length) { el.output.value = ""; return; }
  el.output.value = generate(Number(el.length.value), sets);
  history.unshift(el.output.value);
  history.length = Math.min(history.length, 5);
  renderHistory();
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

el.form.addEventListener("submit", (event) => { event.preventDefault(); run(); });
el.refresh.addEventListener("click", run);
el.copy.addEventListener("click", async () => {
  if (!el.output.value) return;
  const ok = await copyText(el.output.value);
  el.copy.textContent = ok ? "Скопировано ✓" : "Не удалось";
  el.copy.classList.toggle("done", ok);
  setTimeout(() => { el.copy.textContent = "Копировать"; el.copy.classList.remove("done"); }, 1500);
});
el.theme.addEventListener("click", () => setTheme(document.documentElement.dataset.theme !== "dark"));
el.length.addEventListener("input", () => { updateStrength(); save(); });
el.length.addEventListener("change", run);
[...OPTION_NAMES.map($), el.noAmbiguous].forEach((input) => input.addEventListener("change", () => { save(); run(); }));

load();
run();
