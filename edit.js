import { contactSheet, exportRange, waitForMedia } from "./media-engine.js";
import { setupArchive, beginTrace, isTrace, addEvent, addFrameNotes } from "./run-trace.js";

const el = id => document.getElementById(id);
const video = el("source");
const demoBrief = "Cut six silent seconds. Start mid-pour, then show the water stop and hold on the foam.";
const state = { file: null, url: "", duration: 0, sample: false, sheet: null, result: "", busy: false, previewEnd: null, editedTiming: false };

function inspectFrame(seconds) {
  if (!state.file || state.busy) return;
  state.previewEnd = null;
  video.pause();
  video.currentTime = seconds;
  video.scrollIntoView({ block: "center" });
  message("range-note", `Viewing source frame at ${seconds.toFixed(2)} s.`);
}
setupArchive(inspectFrame);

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
  el("watch-result").hidden = true;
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
  state.editedTiming = false;
  forgetExport();
  el("start").value = start;
  el("end").value = end;
  message("reason", reason);
  updateRange();
  video.currentTime = start;
}

async function load(file) {
  if (state.busy) return;
  beginTrace("idle");
  state.busy = true;
  state.file = null;
  state.duration = 0;
  state.sheet = null;
  state.editedTiming = false;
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
    return { reason: plan.reason.slice(0, 500), evidence: plan.evidence };
  }
  if (!plan || typeof plan.reason !== "string" || !validRange(plan.start, plan.end)) {
    throw new Error("The model returned an invalid range. Try again or enter times within this video.");
  }
  return { start: plan.start, end: plan.end, reason: plan.reason.slice(0, 500), evidence: plan.evidence };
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
  beginTrace("live");
  addEvent("Editing brief", brief);
  forgetExport();
  video.pause();
  el("start").value = el("end").value = "";
  message("reason", "Review the new suggestion here when the model responds, or set your own times.");
  updateRange();
  message("model-note", "Sampling nine frames…");
  try {
    state.sheet ||= await contactSheet(state.url);
    el("frames").src = state.sheet.image;
    el("frames-wrap").hidden = false;
    addEvent("Visual input ready", `Nine numbered frames cover ${state.sheet.times[0].toFixed(2)}–${state.sheet.times[8].toFixed(2)} s. Open “Frames shared with the model” to inspect them.`);
    message("model-note", `Waiting for ${url.host}…`);
    addEvent("Vision request sent", `Sent the frame sheet and brief to ${url.host}.`);
    let response;
    try {
      response = await fetch(url, {
        method: "POST", mode: "cors", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(75000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: [
          { role: "system", content: 'Choose one continuous cut using only visible evidence in the nine numbered frames. Audio is unavailable. Return one JSON object with numeric start and end in source seconds, a short editorial reason, and evidence (up to three objects with frame, an integer from 1 to 9, and observation describing a visible detail). If an essential requested event is unverified or needs audio, return null for both times and explain what is missing. Respect the source duration.' },
          { role: "user", content: [
            { type: "text", text: `Source duration ${state.duration.toFixed(3)} seconds. Editing brief:\n${brief}` },
            { type: "image_url", image_url: { url: state.sheet.image } },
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
      const row = addEvent("No cut proposed", plan.reason, "issue");
      addFrameNotes(row, plan.evidence, state.sheet.times, inspectFrame);
    } else {
      proposal(plan.start, plan.end, `Model suggestion · ${plan.reason}`);
      const row = addEvent("Cut proposed", `${plan.start.toFixed(2)}–${plan.end.toFixed(2)} s. ${plan.reason}`);
      addFrameNotes(row, plan.evidence, state.sheet.times, inspectFrame);
      message("model-note", "Suggestion ready. Review its timing below.");
    }
  } catch (err) {
    message("model-note", err.message, true);
    addEvent("Suggestion stopped", err.message, "issue");
  }
  finally { state.busy = false; controls(); }
}

el("file").addEventListener("change", event => { if (event.target.files[0]) void load(event.target.files[0]); });
el("coffee").onclick = () => load(null);
el("example").onclick = () => {
  beginTrace("recorded");
  el("brief").value = demoBrief;
  el("mute").checked = true;
  el("frames-wrap").hidden = true;
  message("model-note", "");
  proposal(7.04, 13.04, "Recorded coffee cut · Begin mid-pour and leave time for the foam after the spout exits.");
  addEvent("Saved interval loaded", "7.04–13.04 s from the original coffee session. Preview it before approval.");
};
el("suggest").onclick = suggest;
for (const id of ["start", "end"]) el(id).oninput = () => {
  video.pause();
  forgetExport();
  if (!isTrace("manual")) {
    if (isTrace("idle")) beginTrace("manual");
    else if (!state.editedTiming) addEvent("Manual adjustment", "You are editing the proposed interval. The final export uses the times you approve.");
  }
  state.editedTiming = true;
  message("reason", "Your timing · Preview this source interval before exporting.");
  updateRange();
};
for (const id of ["start", "end"]) el(id).onchange = () => {
  const selected = range();
  if (selected) addEvent("Timing set", `${selected.start.toFixed(2)}–${selected.end.toFixed(2)} s in the source.`);
};
el("brief").oninput = () => {
  if (isTrace("idle")) return;
  forgetExport();
  el("start").value = el("end").value = "";
  beginTrace("idle");
  message("reason", "The brief changed. Request a fresh suggestion or enter your times.");
  message("model-note", "");
  el("frames-wrap").hidden = true;
  updateRange();
};
el("mute").onchange = forgetExport;
el("preview").onclick = async () => {
  const selected = range();
  if (!selected) return;
  state.previewEnd = selected.end;
  video.currentTime = selected.start;
  try {
    await video.play();
    addEvent("Preview started", `${selected.start.toFixed(2)}–${selected.end.toFixed(2)} s in the source player.`);
  } catch { message("range-note", "Use the source player to preview the selected range.", true); }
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
  addEvent("Human approval", `Approved ${selected.start.toFixed(2)}–${selected.end.toFixed(2)} s with ${el("mute").checked ? "audio muted" : "source audio if available"}.`);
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
    el("watch-result").hidden = false;
    addEvent("Export ready", `${result.ext.toUpperCase()} rendered in this browser. Play or download the ${(selected.end - selected.start).toFixed(2)} s clip below.`);
    message("export-note", `Your ${result.ext.toUpperCase()} is ready below.`);
  } catch (err) {
    const detail = err.message || "Export failed. Try a shorter range or a current desktop browser.";
    message("export-note", detail, true);
    addEvent("Export stopped", detail, "issue");
  }
  finally { state.busy = false; controls(); }
};
window.addEventListener("pagehide", () => { el("key").value = ""; });
void load(null);
