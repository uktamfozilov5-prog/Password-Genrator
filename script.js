"use strict";

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const STORE = "passwordLockSettings";

const SETS = {
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lower: "abcdefghijklmnopqrstuvwxyz",
  digits: "0123456789",
  signs: "!@#$%^&*()_+-=[]{}|;:,.<>?",
};
const AMBIGUOUS = /[0Oo1lI|]/g;
const SEPARATORS = ["-", ".", "_"];
const GUESSES_PER_SECOND = 1e10;

const DIALS = {
  chars: { min: 6, max: 64, label: "символов" },
  words: { min: 3, max: 8, label: "слов" },
  pin: { min: 4, max: 8, label: "цифр" },
};
const KEYS = {
  chars: [["upper", "ABC"], ["lower", "abc"], ["digits", "123"], ["signs", "#$&"], ["clear", "Без похожих: 0O 1lI"]],
  words: [["caps", "С большой буквы"], ["number", "Добавить число"], ["separator", ""]],
  pin: [],
};
const LEVELS = [0, 45, 65, 90]; // entropy needed for each level
const NEUTRAL = 4;
// lock colour for: weak, medium, strong, very strong, nothing typed yet
const TONES = {
  light: ["#d33a2c", "#a86400", "#1f8a4c", "#1f5fd6", "#69727d"],
  dark: ["#ff8a7a", "#f0b450", "#5fd08a", "#8ab4ff", "#9aa3ae"],
};

const state = {
  mode: "chars", dark: matchMedia("(prefers-color-scheme: dark)").matches,
  chars: 16, words: 5, pin: 6,
  upper: true, lower: true, digits: true, signs: true, clear: false,
  caps: true, number: true, separator: "-",
};
let password = "";
let themeRun = 0;
let current = NEUTRAL;
let reveal = false;
let run = 0;
const recent = [];

/* ---------- settings ---------- */
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* storage unavailable */ }
}
function load() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE)); } catch { /* corrupted */ }
  if (!saved || typeof saved !== "object") return;
  for (const name of Object.keys(state)) if (typeof saved[name] === typeof state[name]) state[name] = saved[name];
  for (const [name, d] of Object.entries(DIALS)) state[name] = Math.min(d.max, Math.max(d.min, Math.round(state[name]) || d.min));
  if (!(state.mode in DIALS) && state.mode !== "check") state.mode = "chars";
  if (!SEPARATORS.includes(state.separator)) state.separator = "-";
  if (!Object.keys(SETS).some((name) => state[name])) state.lower = true;
}

/* ---------- randomness ---------- */
// Unbiased integer in [0, max): values past the last full multiple are thrown away.
function pick(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % max;
}
const oneOf = (list) => list[pick(list.length)];

function charSets() {
  return Object.keys(SETS).filter((name) => state[name]).map((name) => (state.clear ? SETS[name].replace(AMBIGUOUS, "") : SETS[name]));
}

// Returns groups of characters that must stay on one line, plus the entropy.
function generate() {
  if (state.mode === "pin") {
    return { groups: Array.from({ length: state.pin }, () => String(pick(10))), bits: state.pin * Math.log2(10) };
  }
  if (state.mode === "words") {
    const parts = Array.from({ length: state.words }, () => oneOf(WORDS));
    let bits = state.words * Math.log2(WORDS.length);
    if (state.caps) parts.forEach((w, i) => { parts[i] = w[0].toUpperCase() + w.slice(1); });
    if (state.number) { parts.push(String(10 + pick(90))); bits += Math.log2(90); }
    return { groups: parts.map((w, i) => (i < parts.length - 1 ? w + state.separator : w)), bits };
  }
  const sets = charSets();
  const all = sets.join("");
  const chars = sets.map(oneOf); // at least one from every chosen set
  while (chars.length < state.chars) chars.push(oneOf(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = pick(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return { groups: chars, bits: state.chars * Math.log2(all.length) };
}

/* ---------- checking the user's own password ---------- */
const COMMON = ("password qwerty qwertyuiop asdfgh asdfghjkl zxcvbn zxcvbnm admin welcome iloveyou monkey dragon letmein login master sunshine princess football "
  + "baseball shadow superman batman trustno hello freedom whatever killer pokemon minecraft roblox samsung google apple secret test user guest root abc love "
  + "privet parol marina natasha andrey sergey dima sasha nastya maksim russia moscow uzbekistan tashkent samarkand salom rahmat пароль привет йцукен фывапр ячсмит "
  + "любовь солнце наташа марина андрей сергей максим россия ташкент qazwsx q1w2e3r4 1q2w3e4r 1qaz2wsx").split(" ");
const LEET = { 0: "o", 1: "l", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s", "!": "i" };

function charBits(c) {
  if (/\d/.test(c)) return Math.log2(10);
  if (/[a-zа-яё]/.test(c)) return Math.log2(26);
  if (/[A-ZА-ЯЁ]/.test(c)) return Math.log2(36);
  return Math.log2(40);
}

// Finds the cheapest way to build the password from known patterns and single characters.
function estimate(text) {
  const lower = text.toLowerCase();
  const plain = lower.replace(/[013457@$!]/g, (c) => LEET[c]);
  const cost = [0];
  for (let i = 1; i <= text.length; i += 1) cost[i] = Infinity;
  const offer = (from, length, bits) => { cost[from + length] = Math.min(cost[from + length], cost[from] + bits); };
  const dictionary = (from, word, bits) => {
    const part = text.slice(from, from + word.length);
    if (lower.startsWith(word, from)) offer(from, word.length, bits + (part === word ? 0 : 1.5));
    else if (plain.startsWith(word, from)) offer(from, word.length, bits + 3);
  };
  for (let i = 0; i < text.length; i += 1) {
    offer(i, 1, charBits(text[i]));
    for (const word of COMMON) dictionary(i, word, Math.log2(COMMON.length));
    for (const word of WORDS) if (word.length > 3) dictionary(i, word, Math.log2(WORDS.length));
    if (/^(19|20)\d\d/.test(text.slice(i))) offer(i, 4, 7);
    for (const step of [0, 1, -1]) {
      let n = 1;
      while (i + n < text.length && text.charCodeAt(i + n) - text.charCodeAt(i + n - 1) === step) {
        n += 1;
        if (n >= 3) offer(i, n, 5 + Math.log2(n));
      }
    }
    // a piece that was already used earlier adds almost nothing
    for (let n = 3; i + n <= text.length; n += 1) if (lower.slice(0, i).includes(lower.slice(i, i + n))) offer(i, n, 3 + Math.log2(n));
  }
  return cost[text.length];
}

/* ---------- wording ---------- */
const plurals = new Intl.PluralRules("ru");
const count = (n, one, few, many) => `${n.toLocaleString("ru")} ${{ one, few }[plurals.select(n)] || many}`;

function crackTime(bits) {
  const seconds = 2 ** (bits - 1) / GUESSES_PER_SECOND;
  if (seconds < 1) return "Взломают мгновенно";
  const units = [[60, 1, "секунду", "секунды", "секунд"], [3600, 60, "минуту", "минуты", "минут"], [86400, 3600, "час", "часа", "часов"], [31557600, 86400, "день", "дня", "дней"]];
  for (const [limit, size, ...forms] of units) if (seconds < limit) return `Взломают за ${count(Math.max(1, Math.floor(seconds / size)), ...forms)}`;
  const years = seconds / 31557600;
  if (years < 1e3) return `Взломают за ${count(Math.floor(years), "год", "года", "лет")}`;
  if (years < 1e6) return `На взлом уйдёт ${Math.floor(years / 1e3)} тыс. лет`;
  if (years < 1e9) return `На взлом уйдёт ${Math.floor(years / 1e6)} млн лет`;
  if (years < 1.38e10) return `На взлом уйдёт ${Math.floor(years / 1e9)} млрд лет`;
  return "Вселенная столько не живёт";
}

/* ---------- colour ---------- */
function paint(next) {
  current = next;
  root.style.setProperty("--tone", TONES[state.dark ? "dark" : "light"][next]);
}
// The new theme spreads over the page as a circle from the button.
function applyTheme(from) {
  const id = ++themeRun;
  root.dataset.theme = state.dark ? "dark" : "light";
  $("theme").setAttribute("aria-pressed", state.dark);
  paint(current);
  const paper = state.dark ? "#16181c" : "#ffffff";
  if (!from || calm.matches) { root.style.setProperty("--floor", paper); return; }
  const box = from.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const wave = document.createElement("i");
  wave.style.background = paper;
  $("waves").append(wave);
  wave.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] }, { duration: 750, easing: "cubic-bezier(.4,0,.2,1)" })
    .finished.catch(() => {}).then(() => {
      if (id === themeRun) root.style.setProperty("--floor", paper);
      wave.remove();
    });
}
const levelOf = (bits) => LEVELS.filter((min) => bits >= min).length - 1;

/* ---------- drums ---------- */
const GAP = 5;
function wrap(sizes, width) {
  let rows = 1; let x = 0; let widest = 0;
  for (const size of sizes) {
    if (x && x + GAP + size > width) { rows += 1; x = 0; }
    x += (x ? GAP : 0) + size;
    widest = Math.max(widest, x);
  }
  return { rows, widest };
}

// Picks the biggest drum that fits, then narrows the block so the rows are even.
function measure(groups) {
  const pad = parseFloat(getComputedStyle($("body")).paddingLeft) * 2;
  const maxWidth = Math.min(1080, document.querySelector(".stage").clientWidth) - pad;
  const maxHeight = Math.max(150, Math.min(240, innerHeight * 0.25));
  for (let h = 86; h >= 20; h -= 2) {
    const w = Math.round(h * 0.7);
    const sizes = groups.map((g) => g.length * (w + GAP) - GAP);
    const fit = wrap(sizes, maxWidth);
    const height = fit.rows * (h + GAP) - GAP;
    if ((height > maxHeight || fit.widest > maxWidth) && h > 20) continue;
    let best = fit.widest;
    for (let width = best; width > 0; width -= 6) {
      const next = wrap(sizes, width);
      if (next.rows > fit.rows || next.widest > width) break;
      best = next.widest;
    }
    return { h, w, width: Math.ceil(best) + 1, height, pad };
  }
  return null;
}

function layout(groups) {
  const m = measure(groups);
  const drums = $("drums");
  drums.style.setProperty("--h", `${m.h}px`);
  drums.style.setProperty("--w", `${m.w}px`);
  drums.style.width = `${m.width}px`;
  $("body").style.width = `${Math.max(m.width + m.pad, 230)}px`;
  $("body").style.height = `${m.height + m.pad}px`;
  return m;
}

function drum(glyphs) {
  const box = document.createElement("div");
  box.className = "drum";
  const reel = document.createElement("span");
  reel.className = "reel";
  for (const g of glyphs) {
    const cell = document.createElement("b");
    cell.textContent = g;
    reel.append(cell);
  }
  box.append(reel);
  return box;
}

function place(groups, make) {
  let i = 0;
  $("drums").replaceChildren(...groups.map((group) => {
    const g = document.createElement("div");
    g.className = "group";
    for (const c of group) { g.append(make(c, i)); i += 1; }
    return g;
  }));
}

function spinTo(groups, quick) {
  const id = ++run;
  const { h } = layout(groups);
  const pool = state.mode === "pin" ? SETS.digits : state.mode === "words" ? SETS.lower : charSets().join("");
  const total = groups.join("").length;
  const turns = calm.matches ? 0 : quick ? 3 : 11;
  const old = [...$("drums").querySelectorAll(".reel")].map((r) => r.lastElementChild.textContent);
  place(groups, (c, i) => drum([old[i] || " ", ...Array.from({ length: turns }, () => pool[Math.floor(Math.random() * pool.length)]), c]));
  const reels = [...$("drums").querySelectorAll(".reel")];
  const end = `translateY(${-(turns + 1) * h}px)`;
  reels.forEach((r) => { r.style.transform = end; });
  if (calm.matches) { settle(id, false); return; }
  if (!quick) $("lock").classList.add("open");
  const stagger = quick ? 0 : Math.min(55, 700 / total);
  const moves = reels.map((reel, i) => reel.animate(
    { transform: ["translateY(0)", end], filter: ["blur(0)", quick ? "blur(0)" : "blur(1.5px)", "blur(0)"] },
    { duration: quick ? 220 : 620 + pick(140), delay: i * stagger, easing: quick ? "ease-out" : "cubic-bezier(.2,.75,.25,1.04)", fill: "backwards" },
  ).finished);
  Promise.all(moves).then(() => settle(id, !quick)).catch(() => {});
}

function settle(id, thud) {
  if (id !== run) return;
  // keep only the final character so a resize cannot shift the reels
  document.querySelectorAll(".reel").forEach((r) => { r.replaceChildren(r.lastElementChild); r.style.transform = ""; });
  $("lock").classList.remove("open");
  if (thud) replay($("lock"), "thud", 110);
}

function replay(node, name, delay = 0) {
  node.classList.remove(name);
  void node.offsetWidth;
  setTimeout(() => node.classList.add(name), delay);
  setTimeout(() => node.classList.remove(name), delay + 450);
}

function hop() {
  if (calm.matches) return;
  const all = [...document.querySelectorAll(".drum")];
  all.forEach((d, i) => d.animate({ transform: ["none", "translateY(-24%)", "none"] }, { duration: 380, delay: i * Math.min(28, 420 / all.length), easing: "ease-in-out" }));
}

/* ---------- text under the lock ---------- */
function say(text, detail) {
  $("detail").textContent = detail;
  const box = $("verdict");
  if (box.lastElementChild?.textContent === text) return;
  const line = document.createElement("span");
  line.textContent = text;
  box.replaceChildren(line);
  if (!calm.matches) line.animate({ transform: ["translateY(105%) rotate(3deg)", "none"] }, { duration: 620, easing: "cubic-bezier(.2,.9,.2,1)" });
}
const describe = (bits) => `${count(Math.round(bits), "бит", "бита", "бит")} энтропии. Считаем, что подбирают 10 миллиардов вариантов в секунду.`;

/* ---------- main actions ---------- */
function make({ quick = false, remember = true } = {}) {
  if (state.mode === "check") return;
  const { groups, bits } = generate();
  password = groups.join("");
  $("plain").textContent = password;
  spinTo(groups, quick);
  paint(levelOf(bits));
  say(crackTime(bits), state.mode === "pin"
    ? "PIN подходит только там, где после нескольких ошибок вход блокируется: для карты или телефона."
    : describe(bits));
  if (remember) addRecent(password);
}

function inspect() {
  run += 1;
  password = $("own").value;
  const shown = [...password].slice(0, 64);
  const before = $("drums").querySelectorAll(".drum:not(.blank)").length;
  layout(shown.length ? shown : Array(8).fill(" "));
  if (!shown.length) {
    place(Array(8).fill(" "), (c) => { const d = drum([c]); d.classList.add("blank"); return d; });
    $("lock").classList.add("open");
    paint(NEUTRAL);
    say("Введите свой пароль", "Замок закроется, если пароль надёжный.");
    return;
  }
  place(shown, (c, i) => {
    const d = drum([reveal ? c : "•"]);
    if (i >= before && !calm.matches) d.firstChild.animate({ transform: ["translateY(-100%)", "none"] }, { duration: 320, easing: "cubic-bezier(.3,1.5,.5,1)" });
    return d;
  });
  const bits = estimate(password);
  const strong = bits >= LEVELS[2];
  if (strong && $("lock").classList.contains("open")) replay($("lock"), "thud", 110);
  $("lock").classList.toggle("open", !strong);
  paint(levelOf(bits));
  say(crackTime(bits), "Это приблизительная оценка: учтены частые пароли, слова, годы и повторы.");
}

function addRecent(text) {
  recent.unshift(text);
  recent.length = Math.min(recent.length, 5);
  $("recent").hidden = recent.length < 2;
  const item = document.createElement("li");
  const btn = document.createElement("button");
  const code = document.createElement("code");
  const label = document.createElement("span");
  btn.type = "button";
  code.textContent = text;
  label.textContent = "Скопировать";
  btn.append(code, label);
  btn.addEventListener("click", async () => {
    label.textContent = (await copyText(text)) ? "Скопировано" : "Не удалось";
    setTimeout(() => { label.textContent = "Скопировать"; }, 1500);
  });
  item.append(btn);
  $("history").prepend(item);
  while ($("history").children.length > 5) $("history").lastElementChild.remove();
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
  const area = document.createElement("textarea");
  area.value = text;
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  return ok;
}

let copyTimer = 0;
$("copy").addEventListener("click", async () => {
  if (!password) return;
  const ok = await copyText(password);
  $("copy").querySelector("[aria-hidden]").textContent = ok ? "Скопировано" : "Не удалось";
  $("copy").classList.add("done");
  if (ok) hop();
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => $("copy").classList.remove("done"), 1600);
});

/* ---------- dial ---------- */
const SWEEP = 270;
function drawDial() {
  const d = DIALS[state.mode];
  if (!d) return;
  const value = state[state.mode];
  const share = (value - d.min) / (d.max - d.min);
  const dial = $("dial");
  $("knob").style.setProperty("--turn", `${share * SWEEP - SWEEP / 2}deg`);
  $("dialValue").textContent = value;
  $("dialLabel").textContent = { one: { chars: "символ", words: "слово", pin: "цифра" }, few: { chars: "символа", words: "слова", pin: "цифры" } }[plurals.select(value)]?.[state.mode] || d.label;
  [...$("ticks").children].forEach((t, i, all) => t.classList.toggle("on", i / (all.length - 1) <= share + 0.001));
  dial.setAttribute("aria-label", state.mode === "words" ? "Количество слов" : "Длина");
  dial.setAttribute("aria-valuemin", d.min);
  dial.setAttribute("aria-valuemax", d.max);
  dial.setAttribute("aria-valuenow", value);
}
function buildTicks() {
  const d = DIALS[state.mode];
  if (!d) return;
  const n = Math.min(d.max - d.min, 29);
  $("ticks").replaceChildren(...Array.from({ length: n + 1 }, (_, i) => {
    const t = document.createElement("i");
    t.style.setProperty("--a", `${(i / n) * SWEEP - SWEEP / 2}deg`);
    return t;
  }));
}
function setLength(value, options) {
  const d = DIALS[state.mode];
  const next = Math.min(d.max, Math.max(d.min, value));
  if (next === state[state.mode]) return;
  state[state.mode] = next;
  drawDial();
  make(options);
}

const dial = $("dial");
let dragging = false;
let turned = false;
let centre = null; // fixed for the whole drag, because the page may change height
function follow(event) {
  const dx = event.clientX - centre.x;
  const dy = event.clientY - centre.y;
  if (Math.hypot(dx, dy) < 12) return;
  const angle = Math.atan2(dx, -dy) * 180 / Math.PI; // 0 at the top, clockwise
  const d = DIALS[state.mode];
  const share = (Math.max(-SWEEP / 2, Math.min(SWEEP / 2, angle)) + SWEEP / 2) / SWEEP;
  const now = (state[state.mode] - d.min) / (d.max - d.min);
  if (turned && Math.abs(share - now) > 0.6) return; // do not jump across the gap at the bottom
  const before = state[state.mode];
  setLength(d.min + Math.round(share * (d.max - d.min)), { quick: true, remember: false });
  if (state[state.mode] !== before) turned = true;
}
dial.addEventListener("pointerdown", (e) => { dragging = true; turned = false;
  const box = dial.getBoundingClientRect();
  centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  const stage = document.querySelector(".stage");
  stage.style.minHeight = `${stage.offsetHeight}px`;
  dial.setPointerCapture(e.pointerId); follow(e); dial.classList.add("drag"); });
dial.addEventListener("pointermove", (e) => { if (dragging) follow(e); });
function release() {
  if (!dragging) return;
  dragging = false;
  dial.classList.remove("drag");
  document.querySelector(".stage").style.minHeight = "";
  if (turned) { save(); addRecent(password); replay($("lock"), "thud"); }
}
dial.addEventListener("pointerup", release);
dial.addEventListener("pointercancel", release);
dial.addEventListener("keydown", (e) => {
  const d = DIALS[state.mode];
  const now = state[state.mode];
  const next = { ArrowUp: now + 1, ArrowRight: now + 1, ArrowDown: now - 1, ArrowLeft: now - 1, PageUp: now + 5, PageDown: now - 5, Home: d.min, End: d.max }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  setLength(next, { quick: true });
  save();
});
$("less").addEventListener("click", () => { setLength(state[state.mode] - 1, { quick: true }); save(); });
$("more").addEventListener("click", () => { setLength(state[state.mode] + 1, { quick: true }); save(); });

/* ---------- keys ---------- */
function buildKeys() {
  const list = KEYS[state.mode] || [];
  $("keys").replaceChildren(...list.map(([name, label], i) => {
    const key = document.createElement("button");
    key.type = "button";
    key.className = "key";
    key.style.setProperty("--i", i);
    const show = () => {
      if (name === "separator") key.textContent = `Между словами: ${state.separator}`;
      else { key.textContent = label; key.setAttribute("aria-pressed", state[name]); }
    };
    const names = { upper: "Заглавные буквы", lower: "Строчные буквы", digits: "Цифры", signs: "Знаки" };
    if (names[name]) { key.setAttribute("aria-label", names[name]); key.title = names[name]; }
    show();
    key.addEventListener("click", () => {
      if (name === "separator") state.separator = SEPARATORS[(SEPARATORS.indexOf(state.separator) + 1) % SEPARATORS.length];
      else {
        const last = name in SETS && state[name] && Object.keys(SETS).filter((n) => state[n]).length === 1;
        if (last) { replay(key, "nope"); $("detail").textContent = "Нужен хотя бы один набор символов."; return; }
        state[name] = !state[name];
      }
      show();
      save();
      make();
    });
    return key;
  }));
}

/* ---------- modes and theme ---------- */
function markMode() {
  const active = $("modes").querySelector('[aria-pressed="true"]');
  const mark = $("modes").querySelector(".modes-mark");
  mark.style.width = `${active.offsetWidth}px`;
  mark.style.transform = `translateX(${active.offsetLeft}px)`;
}
function setMode(mode) {
  state.mode = mode;
  $("modes").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === mode));
  markMode();
  const checking = mode === "check";
  $("check").hidden = !checking;
  $("dialBlock").hidden = $("keys").hidden = $("actions").hidden = checking;
  $("spin").firstElementChild.textContent = mode === "pin" ? "Новый PIN" : "Новый пароль";
  $("plain").textContent = "";
  save();
  if (checking) { inspect(); return; }
  $("own").value = "";
  buildTicks();
  drawDial();
  buildKeys();
  make();
}
$("modes").addEventListener("click", (e) => {
  const mode = e.target.dataset.mode;
  if (!mode || mode === state.mode) return;
  setMode(mode);
  if (mode === "check") $("own").focus({ preventScroll: true });
});

$("theme").addEventListener("click", () => {
  state.dark = !state.dark;
  applyTheme($("theme"));
  save();
});

$("spin").addEventListener("click", () => make());
$("lock").addEventListener("click", () => { if (state.mode === "check") $("own").focus(); else make(); });
$("own").addEventListener("input", inspect);
$("reveal").addEventListener("click", () => {
  reveal = !reveal;
  $("own").type = reveal ? "text" : "password";
  $("reveal").setAttribute("aria-pressed", reveal);
  $("reveal").textContent = reveal ? "Скрыть" : "Показать";
  inspect();
});

let resizeTimer = 0;
let lastWidth = innerWidth;
addEventListener("resize", () => {
  if (innerWidth === lastWidth) return; // phone address bar only changes the height
  lastWidth = innerWidth;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    markMode();
    if (state.mode === "check") inspect();
    else layout([...$("drums").children].map((g) => g.textContent.length > g.children.length ? " ".repeat(g.children.length) : g.textContent));
  }, 120);
});
document.fonts?.ready.then(markMode);

load();
applyTheme();
setMode(state.mode);
