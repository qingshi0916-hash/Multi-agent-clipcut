const byId = id => document.getElementById(id);
const modes = {
  recorded: ["Coffee replay", "The original decisions are below. This browser uses the saved interval and renders a fresh clip when you approve."],
  live: ["Live model", "Follow this request from sampled source frames to a suggested cut. Frame notes are the model’s observations."],
  manual: ["Manual cut", "You set the interval. This session records your timing and export."],
  idle: ["", "Try the recorded cut, request a suggestion or enter a start and end time."],
};
let mode = "idle";
let startTime = 0;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function setupArchive(onSeek) {
  const frames = [
    [7.04, "The cut opens mid-pour", "opening"],
    [10.24, "Water still flows past halfway", "flow"],
    [12.80, "Foam remains after the spout leaves", "foam"],
  ];
  const strip = byId("archive-stills");
  for (const [seconds, description, name] of frames) {
    const button = node("button", "", "evidence-still");
    button.type = "button";
    const image = node("img");
    image.src = `media/trace-${name}.jpg`;
    image.alt = "";
    button.append(image, node("span", `${seconds.toFixed(2)} s`, "timecode"), node("span", description));
    button.addEventListener("click", () => onSeek(seconds));
    strip.append(button);
  }
}

export function beginTrace(next) {
  mode = next;
  startTime = performance.now();
  const [label, description] = modes[next];
  byId("trace-mode").textContent = label;
  byId("trace-intro").textContent = description;
  byId("trace-log").replaceChildren();
  byId("session-trace").hidden = next === "idle";
  const archive = byId("archive");
  archive.hidden = next !== "recorded";
  archive.open = next === "recorded";
}

export function isTrace(name) {
  return mode === name;
}

export function addEvent(title, detail, tone = "") {
  const row = node("li", "", tone);
  const time = node("span", `+${((performance.now() - startTime) / 1000).toFixed(1)} s`, "timecode");
  const copy = node("div");
  copy.append(node("strong", title), node("p", detail));
  row.append(time, copy);
  byId("trace-log").append(row);
  return copy;
}

export function addFrameNotes(parent, evidence, times, onSeek) {
  if (!Array.isArray(evidence)) return;
  const seen = new Set();
  for (const item of evidence.slice(0, 9)) {
    if (!item || !Number.isInteger(item.frame) || item.frame < 1 || item.frame > times.length || seen.has(item.frame)) continue;
    if (typeof item.observation !== "string" || !item.observation.trim()) continue;
    seen.add(item.frame);
    const seconds = times[item.frame - 1];
    const button = node("button", `#${item.frame} · ${seconds.toFixed(2)} s`, "frame-link");
    button.type = "button";
    button.addEventListener("click", () => onSeek(seconds));
    const note = node("div", "", "frame-note");
    note.append(button, node("span", item.observation.trim().slice(0, 180)));
    parent.append(note);
  }
}
