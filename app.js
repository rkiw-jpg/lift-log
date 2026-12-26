/* Workout log. Everything is saved on this phone with localStorage. */
"use strict";

const STORE_KEY = "creamlift.data.v1"; // unique to this app
const STEP = 5; // lb added or removed by + and -

/* ---------- Saved data ----------
   cards:  the plan  [{ id, name, exercises: [{ id, name, sets, reps }] }]
   logs:   one per card per day, keyed "2026-01-31|cardId". Each keeps its own
           copy of the names, sets and reps, so editing the plan never changes it.
   drafts: typed but not saved  { cardId: { date, values: { exerciseId: "95" } } }
   cardio, rest: days marked  { "2026-01-31": true }
   open:   the card that was on screen, so the app reopens there
   past:   an unsaved entry for a calendar date (see calendar.js)
*/
const blank = () => ({ cards: [], logs: {}, drafts: {}, cardio: {}, rest: {}, open: null, past: null });

const app = document.getElementById("app");
const toast = document.getElementById("toast");
let data = load();
for (const marked of [data.cardio, data.rest]) {
  for (const key of Object.keys(marked)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) delete marked[key];
  }
}
let screen = data.past ? "past" : data.open ? "card" : "home";
let editing = false;
let toastTimer;
let shownDay = todayKey();

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORE_KEY);
    return raw ? Object.assign(blank(), JSON.parse(raw)) : blank();
  } catch (error) {
    // Keep a copy of unreadable data so it is never overwritten.
    try { if (raw) localStorage.setItem(STORE_KEY + ".unreadable." + Date.now(), raw); } catch (e) {}
    return blank();
  }
}

function persist() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
    return true;
  } catch (error) {
    say("Couldn't save on this phone. Check that storage isn't full.");
    return false;
  }
}

const newId = () => Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);

/* ---------- Dates (the phone's own time zone) ---------- */
function todayKey() { return dateKey(new Date()); }

function dateKey(d) {
  const two = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
}

function nice(key) {
  const [y, m, d] = key.split("-").map(Number);
  const options = { weekday: "short", month: "short", day: "numeric" };
  if (y !== new Date().getFullYear()) options.year = "numeric";
  return new Date(y, m - 1, d).toLocaleDateString("en-US", options);
}

/* ---------- Looking things up ---------- */
const logsFor = (date) => Object.values(data.logs).filter((log) => log.date === date);

// Most recent weight for an exercise before a date (normally today).
function lastTime(exerciseId, before = todayKey()) {
  let best = null;
  for (const log of Object.values(data.logs)) {
    if (log.date >= before || (best && log.date <= best.date)) continue;
    const entry = log.entries.find((e) => e.exerciseId === exerciseId);
    if (entry && entry.weight !== null) best = { date: log.date, weight: entry.weight };
  }
  return best;
}

/* ---------- Page helpers ---------- */
// Builds page elements safely (names are never read as HTML).
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value !== false && value !== null) node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter((c) => c !== null && c !== false));
  return node;
}

const button = (text, cls, onclick, props = {}) =>
  el("button", { type: "button", class: cls, onclick, ...props }, text);

function say(message, time = 2600) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, time);
}

// A pop-up with optional text boxes. Resolves to the typed values, or null if cancelled.
function popup({ title, message, fields = [], ok = "OK", danger = false }) {
  return new Promise((resolve) => {
    const inputs = fields.map((f) => {
      const input = el("input", {
        type: "text", name: f.name, maxlength: f.number ? 3 : 40, required: true,
        inputmode: f.number ? "numeric" : null, pattern: f.number ? "[1-9][0-9]{0,2}" : ".*\\S.*",
        autocomplete: "off", autocapitalize: "words", placeholder: f.placeholder || "",
      });
      input.value = f.value ?? "";
      return input;
    });
    let result = null;
    const form = el("form", { method: "dialog" },
      el("h2", {}, title),
      message ? el("p", { class: "muted" }, message) : null,
      ...fields.map((f, i) => el("label", { class: "field" }, el("span", {}, f.label), inputs[i])),
      el("div", { class: "pair" },
        button("Cancel", "button soft", () => box.close()),
        el("button", { type: "submit", class: "button " + (danger ? "danger" : "primary") }, ok)));
    const box = el("dialog", { class: "popup" }, form);
    form.addEventListener("submit", () => {
      result = Object.fromEntries(fields.map((f, i) => [f.name, inputs[i].value.trim()]));
    });
    box.addEventListener("close", () => { box.remove(); resolve(result); });
    document.body.append(box);
    box.showModal();
  });
}

const confirmed = async (title, message, ok, danger = true) =>
  (await popup({ title, message, ok, danger })) !== null;

function go(to, cardId = null) {
  screen = to;
  editing = false;
  data.open = cardId;
  persist();
  render();
  window.scrollTo(0, 0);
}

function move(list, index, by) {
  const [item] = list.splice(index, 1);
  list.splice(index + by, 0, item);
  persist();
  render();
}

const moveButtons = (list, index, name) => [
  button("↑", "small", () => move(list, index, -1), { "aria-label": "Move " + name + " up", disabled: index === 0 }),
  button("↓", "small", () => move(list, index, 1), { "aria-label": "Move " + name + " down", disabled: index === list.length - 1 }),
];

/* ---------- Cardio and rest ---------- */
const dayName = (date) => (date === todayKey() ? "Today" : nice(date));

async function toggleCardio(date = todayKey()) {
  if (data.cardio[date]) delete data.cardio[date];
  else {
    if (data.rest[date]) {
      if (!(await confirmed("Replace rest day?", dayName(date) + " is marked as a rest day. Log cardio instead?", "Replace", false))) return;
      delete data.rest[date];
    }
    data.cardio[date] = true;
  }
  persist();
  render();
}

async function toggleRest(date = todayKey()) {
  if (data.rest[date]) delete data.rest[date];
  else {
    const logs = logsFor(date);
    const logged = logs.map((log) => log.cardName);
    if (data.cardio[date]) logged.push("cardio");
    if (logged.length) {
      const ok = await confirmed("Replace with a rest day?",
        "This removes what is logged for " + dayName(date) + ": " + logged.join(", ") + ".", "Replace");
      if (!ok) return;
    }
    // For today, keep the weights as unsaved entries, so a mistake is easy to redo.
    for (const log of logs) {
      if (date === todayKey()) data.drafts[log.cardId] = { date, values: Object.fromEntries(
        log.entries.map((e) => [e.exerciseId, e.weight === null ? "" : String(e.weight)])) };
      delete data.logs[date + "|" + log.cardId];
    }
    delete data.cardio[date];
    data.rest[date] = true;
  }
  persist();
  render();
}

/* ---------- Backup and restore ---------- */
function backUp() {
  const date = todayKey();
  const text = JSON.stringify({ app: "creamlift", version: 1, savedOn: date, data });
  const file = new File([text], "workout-backup-" + date + ".json", { type: "application/json" });
  const done = (message) => {
    data.backedUp = date;
    persist();
    render();
    say(message);
  };
  const download = () => {
    const link = el("a", { href: URL.createObjectURL(file), download: file.name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    done("Backup downloaded");
  };

  // On iPhone this opens the share sheet, where she picks "Save to Files".
  if (navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] })
      .then(() => done("Backup made"))
      .catch((error) => { if (error.name !== "AbortError") download(); });
  } else download();
}

// Returns the saved data from a backup file, or null if the file isn't a good one.
function readBackup(text) {
  const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const named = (v) => isObject(v) && typeof v.name === "string" && typeof v.id === "string";
  try {
    const backup = JSON.parse(text);
    const d = backup.data;
    const good = backup.app === "creamlift" && backup.version === 1 &&
      Array.isArray(d.cards) &&
      d.cards.every((c) => named(c) && Array.isArray(c.exercises) && c.exercises.every(named)) &&
      [d.logs, d.drafts, d.cardio, d.rest].every(isObject) &&
      Object.values(d.logs).every((l) => isObject(l) && typeof l.date === "string" &&
        Array.isArray(l.entries) && l.entries.every(isObject)) &&
      Object.values(d.drafts).every((x) => isObject(x) && isObject(x.values));
    return good ? { ...blank(), ...d, open: null, past: null, backedUp: backup.savedOn } : null;
  } catch (error) {
    return null;
  }
}

async function restore(file) {
  const restored = readBackup(await file.text().catch(() => ""));
  if (!restored) {
    await popup({ title: "Can’t use that file", message: "It isn’t a backup from this app. Nothing was changed." });
    return;
  }
  const count = Object.keys(restored.logs).length;
  const hasData = data.cards.length || Object.keys(data.logs).length ||
    Object.keys(data.cardio).length || Object.keys(data.rest).length;
  if (hasData && !(await confirmed("Replace everything?",
    "This backup from " + nice(restored.backedUp || todayKey()) + " has " + restored.cards.length +
    (restored.cards.length === 1 ? " card and " : " cards and ") + count +
    (count === 1 ? " saved workout." : " saved workouts.") + " It replaces what is on this phone now.", "Replace"))) return;

  const before = data;
  data = restored;
  if (!persist()) { data = before; return; }
  editing = false;
  render();
  window.scrollTo(0, 0);
  say("Backup restored");
}

function backupBox(hasData) {
  const picker = el("input", { type: "file", accept: ".json,application/json", hidden: true });
  picker.addEventListener("change", () => {
    if (picker.files[0]) restore(picker.files[0]);
    picker.value = "";
  });
  return el("div", { class: "backup" },
    hasData ? button("Back up my history", "button soft wide", backUp) : null,
    button("Restore from a backup", "text-button wide", () => picker.click()),
    hasData ? el("p", { class: "muted" },
      data.backedUp ? "Last backup: " + nice(data.backedUp) : "No backup yet") : null,
    picker);
}

/* ---------- Home cards ---------- */
async function addCard() {
  const answer = await popup({ title: "New card", ok: "Create",
    fields: [{ name: "name", label: "Name", placeholder: "Leg Day" }] });
  if (!answer) return;
  const card = { id: newId(), name: answer.name, exercises: [] };
  data.cards.push(card);
  go("card", card.id);
  editing = true;
  render();
}

async function renameCard(card) {
  const answer = await popup({ title: "Rename card", ok: "Save",
    fields: [{ name: "name", label: "Name", value: card.name }] });
  if (!answer) return;
  card.name = answer.name;
  persist();
  render();
}

async function deleteCard(card) {
  if (!(await confirmed("Delete “" + card.name + "”?",
    "The card and its exercises will be removed. Past workouts stay saved.", "Delete"))) return;
  data.cards = data.cards.filter((c) => c.id !== card.id);
  delete data.drafts[card.id];
  if (!data.cards.length) editing = false;
  persist();
  render();
}

function homeView() {
  const date = todayKey();
  const long = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const toggle = (on, label, action) =>
    button((on ? "✓ " : "") + label, "button soft", action, { "aria-pressed": String(on) });

  const head = [
    el("p", { class: "muted" }, long),
    el("h1", {}, "Today"),
    el("div", { class: "pair pages" },
      el("button", { type: "button", class: "button soft", onclick: () => openCalendar() }, icon("calendar"), "Calendar"),
      el("button", { type: "button", class: "button soft", onclick: openProgress }, icon("chart"), "Progress")),
    el("div", { class: "pair today" },
      toggle(!!data.cardio[date], "Cardio done", () => toggleCardio()),
      toggle(!!data.rest[date], "Rest day", () => toggleRest())),
  ];

  if (!data.cards.length) {
    return [...head, el("div", { class: "glass welcome" },
      el("h2", {}, "Let’s build your plan"),
      el("p", {}, "Start with one card, like “Leg Day” or “Push”. You can rename it any time."),
      button("Create my first card", "button primary wide", addCard)),
      backupBox(Object.keys(data.logs).length + Object.keys(data.cardio).length + Object.keys(data.rest).length > 0)];
  }

  const cards = data.cards.map((card, i) => {
    if (editing) {
      return el("div", { class: "glass manage" },
        el("h2", {}, card.name),
        el("div", { class: "tools" },
          ...moveButtons(data.cards, i, card.name),
          button("Rename", "small grow", () => renameCard(card)),
          button("Delete", "small grow warn", () => deleteCard(card))));
    }
    const dates = Object.values(data.logs).filter((l) => l.cardId === card.id).map((l) => l.date).sort();
    const latest = dates[dates.length - 1];
    const count = card.exercises.length;
    const note = latest === date ? "✓ Saved today" : latest ? "Last " + nice(latest) : "Not logged yet";
    return el("button", { type: "button", class: "glass card", onclick: () => go("card", card.id) },
      el("span", {},
        el("h2", {}, card.name),
        el("small", {}, count + (count === 1 ? " exercise · " : " exercises · ") + note)),
      el("span", { class: "arrow", "aria-hidden": "true" }, "→"));
  });

  return [...head,
    el("div", { class: "section-head" },
      el("h2", {}, "My workouts"),
      button(editing ? "Done" : "Edit", "text-button", () => { editing = !editing; render(); })),
    ...cards,
    button("+ Add card", "button soft wide", addCard),
    backupBox(true)];
}

/* ---------- Logging ---------- */
const cleanWeight = (text) => {
  const [whole, ...rest] = text.replace(/,/g, ".").replace(/[^0-9.]/g, "").split(".");
  return (rest.length ? whole + "." + rest.join("").slice(0, 2) : whole).slice(0, 7);
};

// One exercise with its weight box. Used for today and for past dates.
function weightBox({ name, sets, reps, last, value, onChange }) {
  const input = el("input", { type: "text", inputmode: "decimal", placeholder: "—", autocomplete: "off",
    "aria-label": name + " weight in pounds" });
  input.value = value;

  const set = (text) => { input.value = text; onChange(text); };
  input.addEventListener("input", () => set(cleanWeight(input.value)));
  const bump = (by) => set(String(Math.max(0, Math.round(((parseFloat(input.value) || 0) + by) * 100) / 100)));

  return el("section", { class: "glass exercise" },
    el("h2", {}, name),
    el("p", { class: "muted" }, sets + " sets × " + reps + " reps"),
    last
      ? el("p", { class: "last" }, "Last time: ", el("strong", {}, last.weight + " lb"),
          el("span", { class: "muted" }, " · " + nice(last.date)))
      : el("p", { class: "last muted" }, "No earlier weight yet"),
    el("div", { class: "stepper" },
      button("−", "", () => bump(-STEP), { "aria-label": "Subtract " + STEP + " pounds" }),
      el("label", { class: "weight" }, input, el("span", { class: "muted" }, "lb")),
      button("+", "", () => bump(STEP), { "aria-label": "Add " + STEP + " pounds" })),
    button("Same as last time", "button same", () => set(String(last.weight)), { disabled: !last }));
}

function logBox(card, exercise) {
  const saved = data.logs[todayKey() + "|" + card.id]?.entries.find((e) => e.exerciseId === exercise.id);
  const draft = data.drafts[card.id]?.values[exercise.id];
  return weightBox({
    ...exercise,
    last: lastTime(exercise.id),
    value: draft ?? (saved && saved.weight !== null ? String(saved.weight) : ""),
    onChange: (text) => {
      const d = data.drafts[card.id] ||= { values: {} };
      d.date = todayKey();
      d.values[exercise.id] = text;
      persist();
    },
  });
}

const toWeight = (text) => {
  const number = parseFloat(text);
  return Number.isFinite(number) ? number : null;
};

async function save(card) {
  const date = todayKey();
  const key = date + "|" + card.id;
  const old = data.logs[key];
  const values = data.drafts[card.id]?.values || {};

  const entries = card.exercises.map((x) => {
    const before = old?.entries.find((e) => e.exerciseId === x.id);
    const text = values[x.id] ?? (before?.weight ?? "");
    return { exerciseId: x.id, name: x.name, sets: x.sets, reps: x.reps, weight: toWeight(text) };
  });

  if (entries.every((e) => e.weight === null) &&
      !(await confirmed("Save without weights?", "No weights are filled in.", "Save", false))) return;
  if (data.rest[date] &&
      !(await confirmed("Replace rest day?", "Today is marked as a rest day. Log this workout instead?", "Replace", false))) return;

  // Exercises deleted from the plan since the earlier save today stay in today's log.
  const removed = (old?.entries || []).filter((e) => !card.exercises.some((x) => x.id === e.exerciseId));
  const bests = newBests(entries);
  delete data.rest[date];
  data.logs[key] = { date, cardId: card.id, cardName: card.name, savedAt: new Date().toISOString(),
    entries: [...entries, ...removed] };
  const draft = data.drafts[card.id];
  delete data.drafts[card.id];
  if (!persist()) { // keep what she typed if the phone refused to save
    data.drafts[card.id] = draft;
    return;
  }
  render();
  sayAfterSave(bests, old ? "Today’s workout updated" : "Workout saved");
}

/* ---------- Editing exercises ---------- */
async function exerciseForm(card, exercise) {
  const answer = await popup({
    title: exercise ? "Edit exercise" : "New exercise", ok: exercise ? "Save" : "Add",
    fields: [
      { name: "name", label: "Name", value: exercise?.name, placeholder: "Back Squat" },
      { name: "sets", label: "Sets", value: exercise?.sets ?? 3, number: true },
      { name: "reps", label: "Reps", value: exercise?.reps ?? 10, number: true },
    ],
  });
  if (!answer) return;
  const changes = { name: answer.name, sets: Number(answer.sets), reps: Number(answer.reps) };
  if (exercise) Object.assign(exercise, changes); // same ID, so history stays attached
  else card.exercises.push({ id: newId(), ...changes });
  persist();
  render();
}

async function deleteExercise(card, exercise) {
  if (!(await confirmed("Delete “" + exercise.name + "”?",
    "It will be removed from this card. Past workouts stay saved.", "Delete"))) return;
  card.exercises = card.exercises.filter((x) => x.id !== exercise.id);
  delete data.drafts[card.id]?.values[exercise.id];
  persist();
  render();
}

function cardView(card) {
  const top = el("div", { class: "topbar" },
    button("←", "round soft", () => go("home"), { "aria-label": "Back" }),
    button(editing ? "Done" : "Edit", "button soft", () => { editing = !editing; render(); window.scrollTo(0, 0); }));
  const title = el("h1", {}, card.name);

  if (editing) {
    return [top, title,
      el("p", { class: "muted" }, "Editing your plan. Past workouts won’t change."),
      ...card.exercises.map((x, i) => el("section", { class: "glass manage" },
        el("h2", {}, x.name),
        el("p", { class: "muted" }, x.sets + " sets × " + x.reps + " reps"),
        el("div", { class: "tools" },
          ...moveButtons(card.exercises, i, x.name),
          button("Change", "small grow", () => exerciseForm(card, x)),
          button("Delete", "small grow warn", () => deleteExercise(card, x))))),
      button("+ Add exercise", "button primary wide spaced", () => exerciseForm(card))];
  }

  if (!card.exercises.length) {
    return [top, title, el("div", { class: "glass welcome spaced" },
      el("h2", {}, "No exercises yet"),
      el("p", {}, "Add the exercises, sets and reps for this card."),
      button("Add an exercise", "button primary wide", () => { editing = true; render(); exerciseForm(card); }))];
  }

  const savedToday = !!data.logs[todayKey() + "|" + card.id];
  const draft = data.drafts[card.id];
  return [top, title,
    draft && draft.date < todayKey()
      ? el("p", { class: "muted" }, "Unsaved entries from " + nice(draft.date) + ". Save logs them as today.")
      : null,
    ...card.exercises.map((x) => logBox(card, x)),
    el("div", { class: "savebar" },
      button(savedToday ? "Update today’s workout" : "Save", "button primary wide", () => save(card)))];
}

function render() {
  const card = data.cards.find((c) => c.id === data.open);
  if ((screen === "card" && !card) || (screen === "past" && !data.past)) { screen = "home"; data.open = null; }
  if (screen === "calendar" && !calMonth) screen = "home";
  shownDay = todayKey();
  const views = { home: homeView, card: () => cardView(card), calendar: calendarView, past: pastView, progress: progressView };
  app.replaceChildren(...views[screen]().filter(Boolean));
}

// If the app was left open overnight, move on to the new day.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && todayKey() !== shownDay) render();
});

render();

// Ask the phone not to clear saved data, and keep a copy of the app for offline use.
navigator.storage?.persist?.().catch(() => {});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
