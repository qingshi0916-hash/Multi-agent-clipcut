import { contactSheet, exportRange, waitForMedia } from "./media-engine.js";

const el = id => document.getElementById(id);
const video = el("source");
const demoBrief = "Cut six silent seconds. Start mid-pour, then show the water stop and hold on the foam.";
const state = { file: null, url: "", duration: 0, sample: false, sheet: "", result: "", busy: false, previewEnd: null };

function message(id, text, error = false) {
  el(id).textContent = text;
  el(id).dataset.error = String(error);
}

function endpoint() {
  try {
    const url = new URL(el("base").value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.origin === location.origin) return null;
    const path = url.pathname.replace(/\/+$/, "");
    url.pathname = path.endsWith("/chat/completions") ? path : `${path || "/v1"}/chat/completions`;
    return url;
  } catch { return null; }
}

function validRange(start, end) {
  return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start && end <= state.duration + .00001;
}

function range() {
  const start = el("start").valueAsNumber, end = el("end").valueAsNumber;
  return validRange(start, end) ? { start, end } : null;
}

function controls() {
  const ready = !!state.file && state.duration > 0 && !state.busy;
  for (const id of ["file", "coffee", "base", "model", "key", "brief"]) el(id).disabled = state.busy;
  el("coffee").hidden = state.sample;
  el("example").hidden = !state.sample;
  el("example").disabled = !ready;
  el("suggest").disabled = !ready;
  for (const id of ["start", "end", "mute"]) el(id).disabled = !ready;
  el("preview").disabled = !ready || !range();
  el("export").disabled = !ready || !range();
}

function forgetExport() {
  el("result").hidden = true;
  el("download").removeAttribute("href");
  if (state.result) {
    el("output").pause();
    el("output").removeAttribute("src");
    el("output").load();
    URL.revokeObjectURL(state.result);
    state.result = "";
  }
  message("export-note", "");
}

function updateRange() {
  state.previewEnd = null;
  const selected = range();
  const hasTimes = el("start").value !== "" && el("end").value !== "";
  const text = selected ? `${(selected.end - selected.start).toFixed(2)} seconds selected.` :
    hasTimes ? `Start must be before end and both must fall within 0–${state.duration.toFixed(2)} s.` : "";
  message("range-note", text, hasTimes && !selected);
  controls();
}

function proposal(start, end, reason) {
  video.pause();
  forgetExport();
  el("start").value = start;
  el("end").value = end;
  message("reason", reason);
  updateRange();
  video.currentTime = start;
}

async function load(file) {
  if (state.busy) return;
  state.busy = true;
  state.file = null;
  state.duration = 0;
  state.sheet = "";
  state.sample = !file;
  state.previewEnd = null;
  video.pause();
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = "";
  video.removeAttribute("src");
  video.removeAttribute("poster");
  video.load();
  forgetExport();
  el("file").value = "";
  el("length").textContent = "";
  el("start").value = el("end").value = "";
  el("mute").checked = !file;
  el("brief").value = file ? "" : demoBrief;
  el("frames-wrap").hidden = true;
  el("frames").removeAttribute("src");
  message("reason", file ? "Request a suggestion or enter your own start and end times." : "Try the recorded coffee cut, ask your model, or enter your own times.");
  message("model-note", "");
  message("range-note", "");
  message("source-note", "Opening footage…");
  controls();
  try {
    if (!file) {
      const response = await fetch("media/coffee-source.mp4", { credentials: "omit" });
      if (!response.ok) throw new Error("The coffee footage could not be loaded. Choose a video to continue.");
      file = await response.blob();
    }
    state.url = URL.createObjectURL(file);
    const loaded = waitForMedia(video, "loadeddata");
    video.src = state.url;
    await loaded;
    if (!Number.isFinite(video.duration) || !video.videoWidth || video.duration <= 0 || video.duration > 120.001) {
      throw new Error("Choose a video with a readable duration of up to two minutes.");
    }
    state.file = file;
    state.duration = video.duration;
    el("length").textContent = `${state.duration.toFixed(2)} s`;
    el("start").max = el("end").max = String(state.duration);
    message("source-note", state.sample ? "Coffee pour · example footage" : `${file.name} · local file`);
  } catch (err) {
    state.sample = false;
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = "";
    video.removeAttribute("src");
    video.load();
    message("source-note", err.message, true);
  } finally {
    state.busy = false;
    controls();
  }
}

let lastOrigin = "";
el("base").addEventListener("input", () => {
  const url = endpoint();
  if (lastOrigin && lastOrigin !== url?.origin) el("key").value = "";
  lastOrigin = url?.origin || "";
  message("destination", url ? `Suggest a cut sends the frame sheet and brief directly to ${url.origin}.` :
    "Enter your provider’s HTTPS base URL. The full video stays in this tab.");
});

function parsePlan(content) {
  if (typeof content !== "string") throw new Error("The model returned no text. Check that the model accepts images and Chat Completions.");
  const text = content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, "");
  let plan;
  try { plan = JSON.parse(text); } catch { throw new Error("The model did not return a usable cut. Try again or set the times yourself."); }
  if (plan && typeof plan.reason === "string" && plan.start === null && plan.end === null) {
    return { reason: plan.reason.slice(0, 500) };
  }
  if (!plan || typeof plan.reason !== "string" || !validRange(plan.start, plan.end)) {
    throw new Error("The model returned an invalid range. Try again or enter times within this video.");
  }
  return { start: plan.start, end: plan.end, reason: plan.reason.slice(0, 500) };
}

async function suggest() {
  if (state.busy || !state.file) return;
  const url = endpoint(), model = el("model").value.trim(), key = el("key").value.trim(), brief = el("brief").value.trim();
  if (!url || !model || !key) {
    el("settings").open = true;
    el(!url ? "base" : !model ? "model" : "key").focus();
    message("model-note", "Enter the HTTPS base URL, vision model name and your own key.", true);
    return;
  }
  if (!brief) {
    el("brief").focus();
    message("model-note", "Describe the moment you want to keep.", true);
    return;
  }
  state.busy = true;
  forgetExport();
  video.pause();
  el("start").value = el("end").value = "";
  message("reason", "Review the new suggestion here when the model responds, or set your own times.");
  updateRange();
  message("model-note", "Sampling nine frames…");
  try {
    state.sheet ||= await contactSheet(state.url);
    el("frames").src = state.sheet;
    el("frames-wrap").hidden = false;
    message("model-note", `Waiting for ${url.host}…`);
    let response;
    try {
      response = await fetch(url, {
        method: "POST", mode: "cors", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(75000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: [
          { role: "system", content: 'Choose one continuous cut using only visible evidence in the timestamped frames. Do not infer audio. Return only a JSON object with numeric start and end in source seconds, and a short reason. If the requested event cannot be seen, use null for both times and explain. Never exceed the supplied duration.' },
          { role: "user", content: [
            { type: "text", text: `Source duration ${state.duration.toFixed(3)} seconds. Editing brief:\n${brief}` },
            { type: "image_url", image_url: { url: state.sheet } },
          ] },
        ] }),
      });
    } catch (err) {
      throw new Error(err.name === "TimeoutError" ? "The model took too long. Try again or enter a range." :
        "The browser could not reach this endpoint. Check the URL and that your provider allows cross-origin browser requests (CORS). You can still enter a range.");
    }
    if (!response.ok) {
      const hint = ({401: "Check your key.", 403: "Check the key and model permissions.", 404: "Check the base URL and model ID.",
        429: "Check the provider quota or try later."})[response.status] || "Check that the endpoint accepts images and the specified model.";
      throw new Error(`Provider returned HTTP ${response.status}. ${hint}`);
    }
    let result;
    try { result = await response.json(); } catch { throw new Error("The endpoint did not return a Chat Completions response."); }
    const plan = parsePlan(result?.choices?.[0]?.message?.content);
    if (plan.start === undefined) {
      forgetExport();
      el("start").value = el("end").value = "";
      message("reason", `Model could not verify the requested moment. ${plan.reason}`);
      updateRange();
      message("model-note", "No cut proposed. Change the brief or choose your own times.");
    } else {
      proposal(plan.start, plan.end, `Model suggestion · ${plan.reason}`);
      message("model-note", "Suggestion ready. Review its timing below.");
    }
  } catch (err) { message("model-note", err.message, true); }
  finally { state.busy = false; controls(); }
}

el("file").addEventListener("change", event => { if (event.target.files[0]) void load(event.target.files[0]); });
el("coffee").onclick = () => load(null);
el("example").onclick = () => proposal(7.04, 13.04, "Recorded coffee cut · Begin mid-pour and leave time for the foam after the spout exits.");
el("suggest").onclick = suggest;
for (const id of ["start", "end"]) el(id).oninput = () => {
  video.pause();
  forgetExport();
  message("reason", "Your timing · Preview this source interval before exporting.");
  updateRange();
};
el("mute").onchange = forgetExport;
el("preview").onclick = async () => {
  const selected = range();
  if (!selected) return;
  state.previewEnd = selected.end;
  video.currentTime = selected.start;
  try { await video.play(); } catch { message("range-note", "Use the source player to preview the selected range.", true); }
};
video.addEventListener("timeupdate", () => {
  if (state.previewEnd !== null && video.currentTime >= state.previewEnd) {
    video.pause();
    state.previewEnd = null;
  }
});
el("export").onclick = async () => {
  const selected = range();
  if (!selected || state.busy) return;
  state.busy = true;
  controls();
  video.pause();
  forgetExport();
  message("export-note", "Preparing your clip…");
  try {
    const result = await exportRange(state.file, selected, el("mute").checked, p => {
      message("export-note", `Exporting in this browser · ${Math.round(p * 100)}%`);
    });
    state.result = URL.createObjectURL(result.blob);
    el("output").src = state.result;
    const link = el("download");
    link.href = state.result;
    link.download = `agent-relay-${selected.start.toFixed(2)}-${selected.end.toFixed(2)}.${result.ext}`;
    link.textContent = `Download ${result.ext.toUpperCase()}`;
    el("result").hidden = false;
    message("export-note", `Your ${result.ext.toUpperCase()} is ready below.`);
  } catch (err) { message("export-note", err.message || "Export failed. Try a shorter range or a current desktop browser.", true); }
  finally { state.busy = false; controls(); }
};
window.addEventListener("pagehide", () => { el("key").value = ""; });
void load(null);
