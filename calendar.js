/* Monthly calendar, and adding, fixing or deleting entries for a date. */
"use strict";

let calMonth = null; // first day of the month on screen
let calDay = null;   // the tapped date, "2026-01-31"

const ICONS = {
  lift: '<path d="M2 12h2M20 12h2M9 12h6"/><rect x="4" y="6" width="5" height="12" rx="1.5" fill="currentColor"/><rect x="15" y="6" width="5" height="12" rx="1.5" fill="currentColor"/>',
  cardio: '<path d="M12 20S3.5 15 3.5 9.2A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8.5 2.2C20.5 15 12 20 12 20Z"/>',
  rest: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>',
  chart: '<path d="M4 4v16h16M8 15l3.5-4 3 2.5L20 7"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
};

function icon(name) {
  const span = el("span", { class: "icon " + name, "aria-hidden": "true" });
  span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + "</svg>";
  return span;
}

function openCalendar(date = todayKey()) {
  calDay = date;
  const [y, m] = date.split("-").map(Number);
  calMonth = new Date(y, m - 1, 1);
  go("calendar");
}

// What was logged on a date, as icon names.
function marks(date) {
  if (data.rest[date]) return ["rest"];
  const found = [];
  if (logsFor(date).length) found.push("lift");
  if (data.cardio[date]) found.push("cardio");
  return found;
}

function monthGrid() {
  const today = todayKey();
  const year = calMonth.getFullYear();
  const month = calMonth.getMonth();
  const days = new Date(year, month + 1, 0).getDate();
  const words = { lift: "lifting", cardio: "cardio", rest: "rest day" };

  const cells = ["S", "M", "T", "W", "T", "F", "S"].map((d) => el("span", { class: "weekday", "aria-hidden": "true" }, d));
  for (let i = 0; i < calMonth.getDay(); i++) cells.push(el("span"));
  for (let n = 1; n <= days; n++) {
    const date = dateKey(new Date(year, month, n));
    const found = marks(date);
    cells.push(el("button", {
      type: "button",
      class: "day" + (date === today ? " now" : ""),
      "data-date": date,
      "aria-pressed": String(date === calDay),
      "aria-label": nice(date) + (found.length ? ": " + found.map((f) => words[f]).join(" and ") : ""),
      disabled: date > today,
      onclick: () => { calDay = date; render(); },
    }, el("span", {}, String(n)), el("span", { class: "marks" }, ...found.map(icon))));
  }
  return el("div", { class: "glass month" }, ...cells);
}

function changeMonth(by) {
  calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + by, 1);
  const today = todayKey();
  const first = dateKey(calMonth);
  calDay = today.slice(0, 7) === first.slice(0, 7) ? today : first;
  render();
}

function calendarView() {
  const today = todayKey();
  const title = calMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const thisMonth = dateKey(calMonth).slice(0, 7) >= today.slice(0, 7);

  return [
    el("div", { class: "topbar" },
      button("←", "round soft", () => go("home"), { "aria-label": "Back" }),
      button("Today", "button soft", () => openCalendar())),
    el("div", { class: "month-head" },
      button("‹", "round soft", () => changeMonth(-1), { "aria-label": "Previous month" }),
      el("h2", {}, title),
      button("›", "round soft", () => changeMonth(1), { "aria-label": "Next month", disabled: thisMonth })),
    monthGrid(),
    el("p", { class: "legend muted" },
      el("span", {}, icon("lift"), "Lifting"),
      el("span", {}, icon("cardio"), "Cardio"),
      el("span", {}, icon("rest"), "Rest")),
    ...dayDetails(calDay),
  ];
}

function dayDetails(date) {
  const logs = logsFor(date);
  const rest = !!data.rest[date];
  const cardio = !!data.cardio[date];

  const simple = (name, label, remove) =>
    el("section", { class: "glass manage line" }, icon(name), el("h2", {}, label),
      button("Delete", "small warn", remove, { "aria-label": "Delete " + label }));

  return [
    el("h2", { class: "day-title" }, nice(date)),
    !rest && !cardio && !logs.length ? el("p", { class: "muted" }, "Nothing logged.") : null,
    rest ? simple("rest", "Rest day", () => removeMark("rest", date)) : null,
    cardio ? simple("cardio", "Cardio", () => removeMark("cardio", date)) : null,
    ...logs.map((log) => logSection(log)),
    button("+ Add workout", "button primary wide spaced", () => addWorkout(date)),
  ];
}

// A saved workout with its Fix and Delete buttons. "from" is the page to return to.
function logSection(log, from = "calendar") {
  return el("section", { class: "glass manage" },
    el("h2", {}, log.cardName),
    from === "progress" ? el("p", { class: "muted" }, nice(log.date)) : null,
    el("ul", { class: "entries" }, ...log.entries.map((e) => el("li", {},
      el("span", {}, e.name, el("small", { class: "muted" }, e.sets + " × " + e.reps)),
      el("strong", {}, e.weight === null ? "—" : e.weight + " lb")))),
    el("div", { class: "tools" },
      button("Fix weights", "small grow", () => fixLog(log, from)),
      button("Delete", "small grow warn", () => deleteLog(log))));
}

async function removeMark(kind, date) {
  const label = kind === "rest" ? "rest day" : "cardio";
  if (!(await confirmed("Delete " + label + "?", "This removes the " + label + " on " + nice(date) + ".", "Delete"))) return;
  delete data[kind][date];
  persist();
  render();
}

async function deleteLog(log) {
  if (!(await confirmed("Delete this workout?",
    "This removes “" + log.cardName + "” and its weights from " + nice(log.date) + ".", "Delete"))) return;
  delete data.logs[log.date + "|" + log.cardId];
  persist();
  render();
}

// Lets her pick which card she did. Resolves to the card, or null.
function pickCard(cards) {
  return new Promise((resolve) => {
    let picked = null;
    const box = el("dialog", { class: "popup" },
      el("h2", {}, "Which workout?"),
      ...cards.map((card) => button(card.name, "button soft wide spaced",
        () => { picked = card; box.close(); })),
      button("Cancel", "text-button wide spaced", () => box.close()));
    box.addEventListener("close", () => { box.remove(); resolve(picked); });
    document.body.append(box);
    box.showModal();
  });
}

async function addWorkout(date) {
  if (date > todayKey()) return;
  const choices = data.cards.filter((c) => c.exercises.length && !data.logs[date + "|" + c.id]);
  if (!choices.length) {
    say(data.cards.some((c) => c.exercises.length)
      ? "All your cards are already logged that day."
      : "First add a card with exercises.");
    return;
  }
  const card = await pickCard(choices);
  if (!card) return;
  if (date === todayKey()) return go("card", card.id); // today uses the normal logging screen
  startEntry({ date, cardId: card.id, cardName: card.name,
    entries: card.exercises.map((x) => ({ exerciseId: x.id, name: x.name, sets: x.sets, reps: x.reps, weight: "" })) });
}

// Fixing works on that day's own copy, so it still works after a card is renamed or deleted.
function fixLog(log, from = "calendar") {
  startEntry({ from, date: log.date, cardId: log.cardId, cardName: log.cardName,
    entries: log.entries.map((e) => ({ ...e, weight: e.weight === null ? "" : String(e.weight) })) });
}

// The unsaved entry is kept in data.past, so closing the app doesn't lose it.
function startEntry(entry) {
  data.past = { ...entry, changed: false };
  go("past");
}

// Go back to the page the entry was opened from.
function returnFrom(from, date) {
  if (from === "progress") go("progress");
  else openCalendar(date);
}

function leaveEntry() {
  const { from, date } = data.past;
  data.past = null;
  returnFrom(from, date);
}

function pastView() {
  const past = data.past;
  const back = async () => {
    if (past.changed && !(await confirmed("Discard changes?", "What you typed here won’t be saved.", "Discard"))) return;
    leaveEntry();
  };
  return [
    el("div", { class: "topbar" }, button("←", "round soft", back, { "aria-label": "Back" })),
    el("h1", {}, past.cardName),
    el("p", { class: "muted" }, "Logging for " + nice(past.date)),
    ...past.entries.map((entry) => weightBox({
      ...entry,
      last: lastTime(entry.exerciseId, past.date),
      value: entry.weight,
      onChange: (text) => { entry.weight = text; past.changed = true; persist(); },
    })),
    el("div", { class: "savebar" }, button("Save", "button primary wide", saveEntry)),
  ];
}

async function saveEntry() {
  const past = data.past;
  const { date, cardId, cardName } = past;
  if (date > todayKey()) return say("You can’t log a future date.");
  const entries = past.entries.map((e) => ({ ...e, weight: toWeight(e.weight) }));
  if (entries.every((e) => e.weight === null) &&
      !(await confirmed("Save without weights?", "No weights are filled in.", "Save", false))) return;
  if (data.rest[date] &&
      !(await confirmed("Replace rest day?", nice(date) + " is marked as a rest day. Log this workout instead?", "Replace", false))) return;

  const key = date + "|" + cardId;
  const before = JSON.stringify(data);
  const bests = newBests(entries);
  delete data.rest[date];
  if (date === todayKey()) delete data.drafts[cardId];
  data.logs[key] = { date, cardId, cardName, savedAt: new Date().toISOString(), entries };
  data.past = null;
  if (!persist()) { data = JSON.parse(before); return; }
  returnFrom(past.from, date);
  sayAfterSave(bests, "Saved for " + nice(date));
}
