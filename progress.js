/* Progress page: weight charts, best weights, workout history and new-best messages. */
"use strict";

let progressTab = "charts"; // or "history"
let historyShown = 15;

function openProgress() {
  progressTab = "charts";
  historyShown = 15;
  go("progress");
}

/* ---------- Numbers from the saved workouts ---------- */
// One point per day for each exercise ID: the heaviest weight logged that day.
function exerciseSeries() {
  const series = new Map();
  const logs = Object.values(data.logs).sort((a, b) => a.date.localeCompare(b.date));
  for (const log of logs) {
    for (const e of log.entries) {
      if (e.weight === null || !Number.isFinite(Number(e.weight))) continue;
      let s = series.get(e.exerciseId);
      if (!s) series.set(e.exerciseId, (s = { id: e.exerciseId, points: [] }));
      s.name = e.name;          // the newest name wins for deleted exercises
      s.card = log.cardName;
      const weight = Number(e.weight);
      const lastPoint = s.points[s.points.length - 1];
      if (lastPoint && lastPoint.date === log.date) lastPoint.weight = Math.max(lastPoint.weight, weight);
      else s.points.push({ date: log.date, weight });
    }
  }
  // Current exercises first, in plan order, then ones since removed.
  const list = [];
  for (const card of data.cards) {
    for (const x of card.exercises) {
      if (series.has(x.id)) {
        list.push({ ...series.get(x.id), name: x.name, card: card.name });
        series.delete(x.id);
      }
    }
  }
  return [...list, ...[...series.values()].map((s) => ({ ...s, removed: true }))];
}

// Call BEFORE saving: which of these weights beat everything logged so far?
function newBests(entries) {
  return entries.filter((entry) => {
    if (entry.weight === null) return false;
    let best = null;
    for (const log of Object.values(data.logs)) {
      for (const e of log.entries) {
        if (e.exerciseId === entry.exerciseId && e.weight !== null) best = Math.max(best ?? 0, Number(e.weight));
      }
    }
    return best !== null && entry.weight > best; // a first-ever weight isn't a "new best"
  });
}

// Shows the normal message, or a congratulations if she set a new best.
function sayAfterSave(bests, usual) {
  if (!bests.length) return say(usual);
  say("🎉 " + (bests.length === 1 ? "New best! " : "New bests! ") +
    bests.map((e) => e.name + " " + e.weight + " lb").join(", "), 4500);
}

/* ---------- Line chart ---------- */
function svg(tag, attrs = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function lineChart(name, points) {
  const W = 310, H = 170, left = 36, right = 14, top = 22, bottom = 26;
  const day = (key) => { const [y, m, d] = key.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  const first = day(points[0].date);
  const span = day(points[points.length - 1].date) - first;
  const weights = points.map((p) => p.weight);
  let low = Math.floor(Math.min(...weights) / 10) * 10;
  let high = Math.ceil(Math.max(...weights) / 10) * 10;
  if (high === low) { high += 10; low = Math.max(0, low - 10); }

  const x = (p) => span ? left + ((day(p.date) - first) / span) * (W - left - right) : (left + W - right) / 2;
  const y = (w) => top + (1 - (w - low) / (high - low)) * (H - top - bottom);

  const chart = svg("svg", { viewBox: "0 0 " + W + " " + H, class: "plot", role: "img",
    "aria-label": name + " weight over time, from " + weights[0] + " to " + weights[weights.length - 1] + " pounds" });

  const text = (content, attrs) => {
    const node = svg("text", attrs);
    node.textContent = content;
    chart.append(node);
    return node;
  };
  for (const tick of [low, (low + high) / 2, high]) {
    chart.append(svg("line", { x1: left, x2: W - right, y1: y(tick), y2: y(tick), class: "grid-line" }));
    text(String(tick), { x: left - 6, y: y(tick) + 4, "text-anchor": "end" });
  }
  const short = (key) => new Date(day(key)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  if (span) {
    text(short(points[0].date), { x: left, y: H - 6 });
    text(short(points[points.length - 1].date), { x: W - right, y: H - 6, "text-anchor": "end" });
  } else text(short(points[0].date), { x: x(points[0]), y: H - 6, "text-anchor": "middle" });

  chart.append(svg("polyline", { class: "series", points: points.map((p) => x(p) + "," + y(p.weight)).join(" ") }));
  const dots = points.map((p) => {
    const dot = svg("circle", { cx: x(p), cy: y(p.weight), r: 4.5, class: "dot" });
    chart.append(dot);
    return dot;
  });

  const readout = el("p", { class: "readout muted", "aria-live": "polite" });
  const pick = (i) => {
    dots.forEach((d, n) => d.setAttribute("r", n === i ? 7 : 4.5));
    readout.textContent = nice(points[i].date) + ": " + points[i].weight + " lb";
  };
  // Tap or slide anywhere on the chart to read the nearest workout.
  const nearest = (event) => {
    const box = chart.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p) - at) < Math.abs(x(points[best]) - at)) best = i; });
    pick(best);
  };
  chart.addEventListener("pointerdown", nearest);
  chart.addEventListener("pointermove", nearest);
  pick(points.length - 1);

  return el("div", {}, readout, chart);
}

/* ---------- The page ---------- */
function chartCard(s) {
  const first = s.points[0];
  const latest = s.points[s.points.length - 1];
  const best = s.points.reduce((top, p) => (p.weight > top.weight ? p : top));
  const change = Math.round((latest.weight - first.weight) * 100) / 100;
  const changeText = s.points.length < 2 ? "—" : (change > 0 ? "+" : change < 0 ? "−" : "") + Math.abs(change) + " lb";

  const stat = (label, value, note) => el("div", { class: "stat" },
    el("span", { class: "muted" }, label), el("strong", {}, value), el("small", { class: "muted" }, note));

  return el("section", { class: "glass manage" },
    el("h2", {}, s.name),
    el("p", { class: "muted" }, s.card + (s.removed ? " · no longer in your plan" : "")),
    el("div", { class: "pair stats" },
      stat("Best", best.weight + " lb", nice(best.date)),
      stat("Change", changeText, s.points.length < 2 ? "Log it again to compare" : "since " + nice(first.date))),
    lineChart(s.name, s.points));
}

function progressView() {
  const tab = (key, label) => button(label, "button soft" + (progressTab === key ? " chosen" : ""),
    () => { progressTab = key; render(); }, { "aria-pressed": String(progressTab === key) });

  let body;
  if (progressTab === "charts") {
    const series = exerciseSeries();
    body = series.length ? series.map(chartCard)
      : [el("div", { class: "glass welcome spaced" }, el("h2", {}, "No progress yet"),
          el("p", {}, "Save a workout with weights and your charts will appear here."))];
  } else {
    const logs = Object.values(data.logs)
      .sort((a, b) => b.date.localeCompare(a.date) || String(b.savedAt).localeCompare(String(a.savedAt)));
    body = logs.length
      ? [...logs.slice(0, historyShown).map((log) => logSection(log, "progress")),
          logs.length > historyShown
            ? button("Show older workouts", "button soft wide", () => { historyShown += 15; render(); })
            : null]
      : [el("div", { class: "glass welcome spaced" }, el("h2", {}, "No workouts yet"),
          el("p", {}, "Saved workouts will be listed here."))];
  }

  return [
    el("div", { class: "topbar" }, button("←", "round soft", () => go("home"), { "aria-label": "Back" })),
    el("h1", {}, "Progress"),
    el("div", { class: "pair tabs" }, tab("charts", "Charts"), tab("history", "History")),
    ...body,
  ];
}
