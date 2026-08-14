"use strict";

const STORAGE_KEY = "passwordGeneratorSettings";

const elements = {
  app: document.getElementById("app"),
  form: document.getElementById("passwordForm"),
  output: document.getElementById("passwordOutput"),
  copyButton: document.getElementById("copyBtn"),
  copyText: document.getElementById("copyText"),
  darkModeButton: document.getElementById("darkModeBtn"),
  lengthInput: document.getElementById("lengthInput"),
  lengthValue: document.getElementById("lengthValue"),
  strengthBar: document.getElementById("strengthBar"),
  strengthText: document.getElementById("strengthText"),
  optionsError: document.getElementById("optionsError"),
  uppercase: document.getElementById("uppercaseInput"),
  lowercase: document.getElementById("lowercaseInput"),
  numbers: document.getElementById("numbersInput"),
  symbols: document.getElementById("symbolsInput"),
};

const characterSets = {
  uppercase: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lowercase: "abcdefghijklmnopqrstuvwxyz",
  numbers: "0123456789",
  symbols: "!@#$%^&*()_+-=[]{}|;:,.<>?",
};

const optionInputs = [elements.uppercase, elements.lowercase, elements.numbers, elements.symbols];

function getSettings() {
  return {
    length: Number(elements.lengthInput.value),
    uppercase: elements.uppercase.checked,
    lowercase: elements.lowercase.checked,
    numbers: elements.numbers.checked,
    symbols: elements.symbols.checked,
    darkMode: document.documentElement.classList.contains("dark"),
  };
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(getSettings()));
  } catch (error) {
    console.warn("Не удалось сохранить настройки в localStorage:", error);
  }
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved || typeof saved !== "object") return;

    const savedLength = Number(saved.length);
    if (Number.isInteger(savedLength) && savedLength >= 6 && savedLength <= 32) {
      elements.lengthInput.value = String(savedLength);
    }

    for (const name of ["uppercase", "lowercase", "numbers", "symbols"]) {
      if (typeof saved[name] === "boolean") elements[name].checked = saved[name];
    }
    setDarkMode(saved.darkMode === true, false);
  } catch (error) {
    console.warn("Настройки localStorage повреждены и будут заменены:", error);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (storageError) {
      console.warn("Не удалось очистить localStorage:", storageError);
    }
  }
}

function setDarkMode(isDark, shouldSave = true) {
  document.documentElement.classList.toggle("dark", isDark);
  elements.app.classList.toggle("from-slate-950", isDark);
  elements.app.classList.toggle("via-violet-950", isDark);
  elements.app.classList.toggle("to-fuchsia-950", isDark);
  elements.app.classList.toggle("from-violet-100", !isDark);
  elements.app.classList.toggle("via-fuchsia-50", !isDark);
  elements.app.classList.toggle("to-purple-200", !isDark);

  document.querySelectorAll("[data-theme-card]").forEach((card) => {
    card.classList.toggle("bg-slate-900/90", isDark);
    card.classList.toggle("bg-white/90", !isDark);
    card.classList.toggle("text-violet-50", isDark);
  });

  document.querySelectorAll("[data-option-row]").forEach((row) => {
    row.classList.toggle("bg-violet-900", isDark);
    row.classList.toggle("bg-violet-100", !isDark);
  });

  elements.output.classList.toggle("bg-violet-950", isDark);
  elements.output.classList.toggle("text-violet-50", isDark);
  elements.output.classList.toggle("bg-violet-100", !isDark);
  elements.output.classList.toggle("text-violet-950", !isDark);

  const heading = document.querySelector("h1");
  heading.classList.toggle("text-violet-50", isDark);
  heading.classList.toggle("text-violet-950", !isDark);
  elements.darkModeButton.innerHTML = isDark
    ? '<i class="fa-solid fa-sun"></i>'
    : '<i class="fa-solid fa-moon"></i>';
  elements.darkModeButton.setAttribute("aria-label", isDark ? "Включить светлую тему" : "Включить тёмную тему");

  if (shouldSave) saveSettings();
}

function secureRandomIndex(max) {
  if (!Number.isInteger(max) || max <= 0) throw new Error("Некорректный диапазон");
  const limit = Math.floor(0x100000000 / max) * max;
  const values = new Uint32Array(1);
  do {
    crypto.getRandomValues(values);
  } while (values[0] >= limit);
  return values[0] % max;
}

function secureShuffle(items) {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const randomIndex = secureRandomIndex(i + 1);
    [items[i], items[randomIndex]] = [items[randomIndex], items[i]];
  }
  return items;
}

function selectedCharacterSets() {
  return Object.entries(characterSets)
    .filter(([name]) => elements[name].checked)
    .map(([, characters]) => characters);
}

function generatePassword(length, sets) {
  const allCharacters = sets.join("");
  const password = sets.map((set) => set[secureRandomIndex(set.length)]);
  while (password.length < length) {
    password.push(allCharacters[secureRandomIndex(allCharacters.length)]);
  }
  return secureShuffle(password).join("");
}

function updateStrength() {
  const length = Number(elements.lengthInput.value);
  const selectedCount = optionInputs.filter((input) => input.checked).length;
  const score = length + selectedCount * 3;
  let label = "Weak";
  let colorClass = "bg-rose-500";
  let textClass = "text-rose-600";

  if (score >= 34) {
    label = "Very Strong";
    colorClass = "bg-violet-700";
    textClass = "text-violet-700";
  } else if (score >= 25) {
    label = "Strong";
    colorClass = "bg-fuchsia-600";
    textClass = "text-fuchsia-600";
  } else if (score >= 17) {
    label = "Medium";
    colorClass = "bg-purple-500";
    textClass = "text-purple-600";
  }

  const percentage = Math.min(100, Math.max(10, ((score - 6) / 38) * 100));
  elements.strengthBar.style.width = `${percentage}%`;
  elements.strengthBar.className = `h-full ${colorClass} transition-all duration-300 rounded-full`;
  elements.strengthText.textContent = label;
  elements.strengthText.className = `font-bold ${textClass}`;
  elements.lengthValue.textContent = String(length);
}

elements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const sets = selectedCharacterSets();
  elements.optionsError.classList.toggle("hidden", sets.length > 0);
  if (sets.length === 0) {
    elements.output.value = "";
    return;
  }
  elements.output.value = generatePassword(Number(elements.lengthInput.value), sets);
});

elements.copyButton.addEventListener("click", async () => {
  if (!elements.output.value) return;
  try {
    await navigator.clipboard.writeText(elements.output.value);
  } catch (error) {
    elements.output.select();
    document.execCommand("copy");
  }
  elements.copyText.textContent = "Copied!";
  window.setTimeout(() => {
    elements.copyText.textContent = "Copy";
  }, 1500);
});

elements.darkModeButton.addEventListener("click", () => {
  setDarkMode(!document.documentElement.classList.contains("dark"));
});

elements.lengthInput.addEventListener("input", () => {
  updateStrength();
  saveSettings();
});

optionInputs.forEach((input) => {
  input.addEventListener("change", () => {
    elements.optionsError.classList.add("hidden");
    updateStrength();
    saveSettings();
  });
});

loadSettings();
updateStrength();
