// Work entirely on the selected Blob. A model receives a still image, never this file.
export function waitForMedia(video, eventName) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(eventName, ready);
      video.removeEventListener("error", failed);
    };
    const ready = () => { cleanup(); resolve(); };
    const failed = () => {
      cleanup();
      reject(new Error("This browser could not read the footage. Try an H.264 MP4 or a WebM file."));
    };
    const timer = setTimeout(failed, 12000);
    video.addEventListener(eventName, ready, { once: true });
    video.addEventListener("error", failed, { once: true });
  });
}

export async function contactSheet(sourceURL) {
  const reader = document.createElement("video");
  reader.muted = true;
  reader.playsInline = true;
  reader.preload = "auto";
  const loaded = waitForMedia(reader, "loadeddata");
  reader.src = sourceURL;
  try {
    await loaded;
    const canvas = document.createElement("canvas");
    const width = 288, height = 168, caption = 22;
    canvas.width = width * 3;
    canvas.height = height * 3;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#182323";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = "15px monospace";
    const scale = Math.min((width - 4) / reader.videoWidth, (height - caption) / reader.videoHeight);
    const w = reader.videoWidth * scale, h = reader.videoHeight * scale;
    // Sampling just inside the last frame avoids the blank end state some decoders return.
    const last = Math.max(0, reader.duration - Math.min(.05, reader.duration / 4));
    const times = [];
    for (let i = 0; i < 9; i++) {
      const at = last * i / 8;
      times.push(Number(at.toFixed(2)));
      if (Math.abs(reader.currentTime - at) > .0001) {
        const seeked = waitForMedia(reader, "seeked");
        reader.currentTime = at;
        await seeked;
      }
      const x = i % 3 * width, y = Math.floor(i / 3) * height;
      ctx.drawImage(reader, x + (width - w) / 2, y + (height - caption - h) / 2, w, h);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`#${i + 1}   ${at.toFixed(2)} s`, x + 8, y + height - 5);
    }
    return { image: canvas.toDataURL("image/jpeg", .8), times };
  } finally {
    reader.removeAttribute("src");
    reader.load();
  }
}

export async function exportRange(file, range, mute, onProgress) {
  const { Input, BlobSource, MP4, WEBM, MATROSKA, QTFF, Output, Mp4OutputFormat, WebMOutputFormat,
    BufferTarget, Conversion } = await import("./vendor/mediabunny.min.js");
  const input = new Input({ source: new BlobSource(file), formats: [MP4, WEBM, MATROSKA, QTFF] });
  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) throw new Error("No readable video track. Try an MP4 or WebM file.");
    const audioTrack = mute ? null : await input.getPrimaryAudioTrack();
    const width = await videoTrack.getDisplayWidth(), height = await videoTrack.getDisplayHeight();
    const scale = Math.min(1, 1280 / Math.max(width, height));
    const size = { width: Math.max(2, 2 * Math.round(width * scale / 2)), height: Math.max(2, 2 * Math.round(height * scale / 2)) };
    const formats = [
      { format: new Mp4OutputFormat(), video: "avc", audio: "aac", ext: "mp4" },
      { format: new WebMOutputFormat(), video: "vp9", audio: "opus", ext: "webm" },
    ];
    for (const config of formats) {
      const output = new Output({ target: new BufferTarget(), format: config.format });
      const conversion = await Conversion.init({
        input, output, tracks: "primary", trim: range, tags: {}, showWarnings: false,
        video: { codec: config.video, forceTranscode: true, fit: "contain", ...size },
        audio: audioTrack ? { codec: config.audio } : { discard: true },
      });
      const missing = conversion.discardedTracks.some(({ track }) => track === videoTrack || track === audioTrack);
      if (!conversion.isValid || missing) continue;
      conversion.onProgress = onProgress;
      await conversion.execute();
      const blob = new Blob([output.target.buffer], { type: `video/${config.ext}` });
      return { blob, ext: config.ext };
    }
    throw new Error("This browser cannot encode the selected tracks. Try a current desktop Chrome or Edge, or select “Mute the exported clip”.");
  } finally {
    input.dispose();
  }
}
