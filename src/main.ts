import { AudioMonitor } from "./lib/audio-monitor.ts";
import { CaptureSession, describeMediaError, errName } from "./lib/capture.ts";
import { guessCaptureDevice, listDevices, matchAudioForVideo, shortLabel, unlockAudioDevices, type DeviceLists } from "./lib/devices.ts";
import { extensionFor, pickMimeType, Recorder, recordingSupported } from "./lib/recorder.ts";
import { ReplayBuffer, trackKey } from "./lib/replay.ts";
import { chooseFolder, createFile, ensureWritable, folderSaveSupported, loadFolder } from "./lib/save-folder.ts";
import {
  ASPECTS,
  BITRATES,
  loadSettings,
  PRESETS,
  REC_FORMATS,
  REPLAY_SECONDS,
  LAPSE_SECONDS,
  ROTATIONS,
  saveSettings,
  SCALES,
  THEMES,
  type Aspect,
  type Preset,
  type RecFormat,
  type Rotation,
  type Scale,
  type Theme,
} from "./lib/settings.ts";
import { SignalProbe } from "./lib/signal.ts";
import { db, FrameTiming, ms, renderStats, type FrameMeta, type StatSection } from "./lib/nerd-stats.ts";
import { canvasToPng, copyPngToClipboard, renderFrame } from "./lib/snapshot.ts";
import { $, download, fillSelect, formatBytes, formatDuration, timestamp } from "./lib/util.ts";

const VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev";

// ---------- Elements ----------
const app = $("app");
const video = $<HTMLVideoElement>("video");
const stage = $("stage");
const zoomEl = $("zoom");
const overlay = $("overlay");
const overlayMsg = $("overlayMsg");
const startBtn = $<HTMLButtonElement>("startBtn");
const setupDiagram = $("setupDiagram");
const videoOffNote = $("videoOffNote");
/** Source select value for "no video, audio only". */
const NO_VIDEO = "__none__";
const videoSelect = $<HTMLSelectElement>("videoSelect");
const audioSelect = $<HTMLSelectElement>("audioSelect");
const presetSelect = $<HTMLSelectElement>("presetSelect");
const aspectSelect = $<HTMLSelectElement>("aspectSelect");
const scaleSelect = $<HTMLSelectElement>("scaleSelect");
const rotateSelect = $<HTMLSelectElement>("rotateSelect");
const muteBtn = $<HTMLButtonElement>("muteBtn");
const muteIcon = document.getElementById("muteIcon") as SVGPathElement | null;
const volume = $<HTMLInputElement>("volume");
const meterFill = $("meterFill");
const audioCtl = muteBtn.parentElement as HTMLElement;
const shotBtn = $<HTMLButtonElement>("shotBtn");
const clipBtn = $<HTMLButtonElement>("clipBtn");
const replaySelect = $<HTMLSelectElement>("replaySelect");
const recBtn = $<HTMLButtonElement>("recBtn");
const recLabel = $("recLabel");
const recBadge = $("recBadge");
const recTime = $("recTime");
const recSize = $("recSize");
const fsBtn = $<HTMLButtonElement>("fsBtn");
const pipBtn = $<HTMLButtonElement>("pipBtn");
const pipSupported = document.pictureInPictureEnabled === true && typeof video.requestPictureInPicture === "function";
const settingsBtn = $<HTMLButtonElement>("settingsBtn");
const settingsDialog = $<HTMLDialogElement>("settingsDialog");
const recFormatSelect = $<HTMLSelectElement>("recFormatSelect");
const bitrateSelect = $<HTMLSelectElement>("bitrateSelect");
const shotModeSelect = $<HTMLSelectElement>("shotModeSelect");
const lapseSelect = $<HTMLSelectElement>("lapseSelect");
const lapseBtn = $<HTMLButtonElement>("lapseBtn");
const lapseBadge = $<HTMLButtonElement>("lapseBadge");
const lapseText = $("lapseText");
const recSupport = $("recSupport");
const folderToggle = $<HTMLInputElement>("folderToggle");
const folderRow = folderToggle.closest("label")!.nextElementSibling as HTMLElement;
const folderName = $("folderName");
const folderBtn = $<HTMLButtonElement>("folderBtn");
const statusText = $("statusText");
const statsText = $("statsText");
const liveDot = $("liveDot");
const flash = $("flash");
const toastEl = $("toast");
const nerdPanel = $("nerdPanel");
const nerdBody = $("nerdBody");
const nerdToggle = $<HTMLInputElement>("nerdToggle");
const delayRange = $<HTMLInputElement>("delayRange");
const delayValue = $<HTMLOutputElement>("delayValue");
const themeSelect = $<HTMLSelectElement>("themeSelect");
const signalToggle = $<HTMLInputElement>("signalToggle");
const signalNote = $("signalNote");
const signalTitle = $("signalTitle");
const signalText = $("signalText");
$("versionText").textContent = VERSION === "dev" ? "dev build" : `v${VERSION}`;

// ---------- State ----------
const s = loadSettings();
const session = new CaptureSession();
const monitor = new AudioMonitor();
const recorder = new Recorder();
const replay = new ReplayBuffer();
let devices: DeviceLists = { video: [], audio: [], audioLocked: false };
let running = false;
let openToken = 0;
/** The capture card is unplugged / not found: reconnect as soon as it shows up. */
let waitingForDevice = false;
let audioNote = "";
let recTimer: number | undefined;
let recStamp = "";
/** Where the current recording is being written ("folder/file"), or "" when it's in memory. */
let recSavedTo = "";
let recStarting = false;
let saveFolder: FileSystemDirectoryHandle | null = null;
let hideControls = false;

const ICON_SOUND = "M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z";
const ICON_MUTED = "M4 9v6h4l5 4V5L8 9H4zm15.6 3 2.1-2.1-1.4-1.4-2.1 2.1-2.1-2.1-1.4 1.4 2.1 2.1-2.1 2.1 1.4 1.4 2.1-2.1 2.1 2.1 1.4-1.4z";

// ---------- Small UI helpers ----------
let toastTimer: number | undefined;
function toast(msg: string, isError = false): void {
  toastEl.textContent = msg;
  toastEl.classList.toggle("error", isError);
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), isError ? 6000 : 2500);
}

function setStatus(text: string): void {
  statusText.textContent = text;
}

/** `showSetup` adds the "device → HDMI → capture card → USB → computer" diagram; leave it off for errors it can't help with. */
function showOverlay(msg: string, buttonLabel: string | null, showSetup = false): void {
  overlayMsg.textContent = msg;
  setupDiagram.hidden = !showSetup;
  startBtn.hidden = buttonLabel === null;
  if (buttonLabel) startBtn.textContent = buttonLabel;
  overlay.hidden = false;
}

function hideOverlay(): void {
  overlay.hidden = true;
}

function updateControls(): void {
  const rec = recorder.active;
  liveDot.classList.toggle("live", running);
  shotBtn.disabled = !running || !session.videoTrack;
  recBtn.disabled = recStarting || !running || !recordingSupported() || (!rec && !session.videoTrack && !session.audioTrack);
  recBtn.classList.toggle("recording", rec);
  recLabel.textContent = rec ? "Stop" : "Record";
  // Changing devices mid-recording would end the recorded tracks.
  videoSelect.disabled = rec || devices.video.length === 0;
  audioSelect.disabled = rec || devices.video.length === 0;
  presetSelect.disabled = rec;
  audioCtl.classList.toggle("no-audio", !monitor.attached);
  muteIcon?.setAttribute("d", s.muted ? ICON_MUTED : ICON_SOUND);
  muteBtn.title = s.muted ? "Unmute monitor (M)" : "Mute monitor (M)";
  videoOffNote.hidden = !(running && s.videoOff);
  pipBtn.disabled = !running || !session.videoTrack;
  pipBtn.classList.toggle("active", inPip());
  syncReplay();
  clipBtn.hidden = s.replaySeconds === 0;
  clipBtn.disabled = !replay.running;
  clipBtn.title = `Save the last ${s.replaySeconds} s (B)`;
}

function persist(): void {
  saveSettings(s);
}

// ---------- Selects ----------
function populateStaticSelects(): void {
  fillSelect(presetSelect, Object.entries(PRESETS).map(([k, v]) => [k, v.label]), s.preset);
  fillSelect(aspectSelect, Object.entries(ASPECTS).map(([k, v]) => [k, v.label]), s.aspect);
  fillSelect(scaleSelect, Object.entries(SCALES), s.scale);
  fillSelect(rotateSelect, Object.entries(ROTATIONS), String(s.rotation));
  fillSelect(recFormatSelect, Object.entries(REC_FORMATS), s.recFormat);
  fillSelect(bitrateSelect, BITRATES.map((b) => [String(b), `${b} Mbps`]), String(s.recBitrateMbps));
  fillSelect(replaySelect, REPLAY_SECONDS.map((n) => [String(n), n ? `Last ${n} s` : "Off"]), String(s.replaySeconds));
  fillSelect(themeSelect, Object.entries(THEMES), s.theme);
  shotModeSelect.value = s.shotMode;
  fillSelect(lapseSelect, LAPSE_SECONDS.map((n) => [String(n), n < 60 ? `${n} s` : `${n / 60} min`]), String(s.lapseSeconds));
  signalToggle.checked = s.signalWarn;
  volume.value = String(s.volume);
  delayRange.value = String(s.audioDelayMs);
  delayValue.textContent = `${s.audioDelayMs} ms`;
  updateRecSupport();
}

function updateRecSupport(): void {
  if (!recordingSupported()) {
    recSupport.textContent = "Recording is not supported in this browser.";
    return;
  }
  const mime = pickMimeType(s.recFormat, s.videoOff);
  recSupport.textContent = mime ? `Will record as ${mime}` : "No supported recording format found.";
}

function refreshDeviceSelects(): void {
  const activeId = s.videoOff ? NO_VIDEO : (session.videoTrack?.getSettings().deviceId ?? s.videoDeviceId ?? "");
  fillSelect(
    videoSelect,
    [
      ...devices.video.map((d, i): [string, string] => [d.deviceId, shortLabel(d, i, "Video")]),
      [NO_VIDEO, "No video (audio only)"],
    ],
    activeId,
  );
  const matched = matchAudioForVideo(currentVideoInfo(), devices.audio);
  fillSelect(
    audioSelect,
    [
      ["auto", matched ? `Auto: ${shortLabel(matched, 0, "Audio")}` : "Auto (no match found)"],
      ["none", "No audio"],
      ...devices.audio.map((d, i): [string, string] => [d.deviceId, shortLabel(d, i, "Audio")]),
    ],
    s.audio,
  );
  updateControls();
}

function currentVideoInfo(): MediaDeviceInfo | undefined {
  const id = session.videoTrack?.getSettings().deviceId ?? s.videoDeviceId;
  return devices.video.find((d) => d.deviceId === id);
}

// ---------- Capture lifecycle ----------
async function start(): Promise<void> {
  try {
    await monitor.resume();
  } catch {
    // Audio monitor will be retried on the next user gesture.
  }
  await open(true);
}

async function open(allowGuess: boolean): Promise<void> {
  const token = ++openToken;
  running = false;
  updateControls();
  setStatus("Opening capture device…");

  if (s.videoOff) return openAudioOnly(token);

  try {
    await session.openVideo(s.videoDeviceId, s.preset);
  } catch (e) {
    if (token !== openToken) return;
    if (errName(e) === "NotFoundError") {
      // Saved card is gone. If another capture card is plugged in (or the saved id went stale), use that.
      devices = await listDevices().catch(() => devices);
      if (token !== openToken) return;
      const guess = guessCaptureDevice(devices.video, true);
      if (allowGuess && guess && guess.deviceId !== s.videoDeviceId) {
        s.videoDeviceId = guess.deviceId;
        persist();
        return open(false);
      }
      waitForDevice();
      return;
    }
    setStatus("Not connected");
    showOverlay(describeMediaError(e), "Retry");
    return;
  }
  if (token !== openToken) return;

  devices = await listDevices();
  if (devices.audioLocked && s.audio !== "none") {
    try {
      await unlockAudioDevices();
      devices = await listDevices();
    } catch (e) {
      toast(`Audio: ${describeMediaError(e)}`, true);
    }
    if (token !== openToken) return;
  }
  const activeId = session.videoTrack?.getSettings().deviceId ?? null;

  // First run (or stale saved id): steer away from the built-in FaceTime camera towards the capture card.
  if (allowGuess && activeId !== s.videoDeviceId) {
    const guess = guessCaptureDevice(devices.video);
    if (guess && guess.deviceId !== activeId) {
      s.videoDeviceId = guess.deviceId;
      persist();
      return open(false);
    }
  }
  if (activeId) {
    s.videoDeviceId = activeId;
    persist();
  }

  const track = session.videoTrack;
  if (!track) return;
  track.addEventListener("ended", onVideoEnded, { once: true });
  timing.reset();
  blankSecs = stalledSecs = 0;
  video.srcObject = session.videoStream;
  await video.play().catch(() => undefined);

  await openAudio();
  if (token !== openToken) return;

  running = true;
  waitingForDevice = false;
  hideOverlay();
  refreshDeviceSelects();
  applyLayout();
  const label = currentVideoInfo()?.label || "capture device";
  setStatus(`Live: ${label}`);
  updateStats();
}

/** Video turned off: release the video device and run just the capture card's audio. */
async function openAudioOnly(token: number): Promise<void> {
  if (recorder.active) await stopRecording();
  session.closeVideo();
  video.srcObject = null;
  waitingForDevice = false;
  try {
    devices = await listDevices();
    if (devices.audioLocked && s.audio !== "none") {
      await unlockAudioDevices();
      devices = await listDevices();
    }
  } catch (e) {
    if (token !== openToken) return;
    setStatus("Not connected");
    showOverlay(describeMediaError(e), "Retry");
    return;
  }
  if (token !== openToken) return;

  await openAudio();
  if (token !== openToken) return;

  running = true;
  hideOverlay();
  refreshDeviceSelects();
  applyLayout();
  setStatus(`Audio only${session.audioTrack ? "" : " (no audio input)"}`);
  updateStats();
}

function setVideoOff(off: boolean): void {
  if (recorder.active) {
    toast("Stop recording before turning video on or off", true);
    refreshDeviceSelects();
    return;
  }
  s.videoOff = off;
  persist();
  updateRecSupport();
  toast(off ? "Video off (audio only)" : "Video on");
  void open(false);
}

async function openAudio(): Promise<void> {
  session.closeAudio();
  monitor.attach(null);
  audioNote = "";

  let id: string | undefined;
  if (s.audio === "none") {
    audioNote = "audio off";
  } else if (s.audio === "auto" || !devices.audio.some((d) => d.deviceId === s.audio)) {
    id = matchAudioForVideo(currentVideoInfo(), devices.audio)?.deviceId;
    if (!id && devices.audioLocked) {
      audioNote = "microphone permission needed for audio";
    } else if (!id) {
      audioNote = "no matching audio input";
      if (devices.audio.length) toast("Couldn't match an audio input to this capture card. Pick it manually under Audio.");
    }
  } else {
    id = s.audio;
  }

  if (id) {
    try {
      const stream = await session.openAudio(id);
      monitor.attach(stream);
      stream.getAudioTracks()[0]?.addEventListener("ended", () => {
        monitor.attach(null);
        updateControls();
      });
      const label = devices.audio.find((d) => d.deviceId === id)?.label;
      audioNote = label ? `audio: ${label}` : "audio on";
      // Only worth saying when a click would actually make sound (not muted / volume 0).
      if (monitor.needsGesture && !s.muted && s.volume > 0) toast("Click anywhere to turn on sound");
    } catch (e) {
      audioNote = "audio failed";
      toast(`Audio: ${describeMediaError(e)}`, true);
    }
  }
  updateControls();
  updateStats();
}

function waitForDevice(message = "No capture card detected. Plug it in and it will connect automatically."): void {
  running = false;
  waitingForDevice = true;
  setStatus("Waiting for capture card");
  showOverlay(message, "Retry now", true);
  refreshDeviceSelects();
}

function onVideoEnded(): void {
  if (!running) return;
  if (recorder.active) void stopRecording();
  session.close();
  monitor.attach(null);
  video.srcObject = null;
  waitForDevice("The capture card was disconnected. It will reconnect automatically when plugged back in.");
}

async function onDeviceChange(): Promise<void> {
  try {
    devices = await listDevices();
  } catch {
    return;
  }
  refreshDeviceSelects();
  const target = waitingForDevice
    ? (devices.video.find((d) => d.deviceId === s.videoDeviceId) ?? guessCaptureDevice(devices.video, true))
    : undefined;
  if (!running && target) {
    s.videoDeviceId = target.deviceId;
    persist();
    toast("Capture card connected");
    await open(false);
  } else if (running && !session.audioTrack && s.audio === "auto" && !recorder.active) {
    await openAudio();
    refreshDeviceSelects();
  }
}

// ---------- Layout / aspect ----------
function isSideways(): boolean {
  return s.rotation === 90 || s.rotation === 270;
}

/** Aspect ratio of the source as shown, i.e. after rotation. */
function sourceRatio(): number {
  const r = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
  return isSideways() ? 1 / r : r;
}

function frameRatio(): number | null {
  if (s.aspect === "window") return null;
  if (s.aspect === "native") return sourceRatio();
  return ASPECTS[s.aspect].ratio;
}

function applyLayout(): void {
  const r = frameRatio();
  stage.classList.toggle("window", r === null);
  if (r !== null) stage.style.setProperty("--ar", r.toFixed(5));
  stage.classList.toggle("sideways", isSideways());
  stage.style.setProperty("--rot", `${s.rotation}deg`);
  video.style.objectFit = s.scale === "crop" ? "cover" : s.scale === "stretch" ? "fill" : "contain";
  stage.classList.toggle("pixel", s.scale === "pixel");
  const dpr = window.devicePixelRatio || 1;
  if (video.videoWidth) {
    stage.style.setProperty("--nw", `${video.videoWidth / dpr}px`);
    stage.style.setProperty("--nh", `${video.videoHeight / dpr}px`);
  }
  applyZoom();
}

// ---------- Zoom / pan ----------
const ZOOM_MAX = 16;
let zoom = 1;
let panX = 0;
let panY = 0;

/** Size (css px) of the picture at zoom 1, after rotation. */
function contentSize(): { w: number; h: number } {
  if (s.scale === "pixel" && video.videoWidth) {
    const dpr = window.devicePixelRatio || 1;
    const w = video.videoWidth / dpr;
    const h = video.videoHeight / dpr;
    return isSideways() ? { w: h, h: w } : { w, h };
  }
  return { w: stage.clientWidth, h: stage.clientHeight };
}

function applyZoom(): void {
  const { w, h } = contentSize();
  // Keep the picture covering the stage: no panning past its edges.
  const maxX = Math.max(0, (w * zoom - stage.clientWidth) / 2);
  const maxY = Math.max(0, (h * zoom - stage.clientHeight) / 2);
  panX = Math.min(maxX, Math.max(-maxX, panX));
  panY = Math.min(maxY, Math.max(-maxY, panY));
  zoomEl.style.setProperty("--z", String(zoom));
  zoomEl.style.setProperty("--px", `${panX}px`);
  zoomEl.style.setProperty("--py", `${panY}px`);
  stage.classList.toggle("pannable", maxX > 0 || maxY > 0);
  stage.classList.toggle("crisp", zoom >= 2);
}

/** Zoom by `factor`, keeping the point under (clientX, clientY) still; default the stage centre. */
function zoomBy(factor: number, clientX?: number, clientY?: number): void {
  const r = stage.getBoundingClientRect();
  const cx = clientX === undefined ? 0 : clientX - (r.left + r.width / 2);
  const cy = clientY === undefined ? 0 : clientY - (r.top + r.height / 2);
  const next = Math.min(ZOOM_MAX, Math.max(1, zoom * factor));
  const k = next / zoom;
  panX = cx - (cx - panX) * k;
  panY = cy - (cy - panY) * k;
  zoom = next;
  applyZoom();
  updateStats();
}

function resetZoom(): void {
  zoom = 1;
  panX = panY = 0;
  applyZoom();
  updateStats();
}

stage.addEventListener(
  "wheel",
  (e) => {
    if (!running || !session.videoTrack) return;
    e.preventDefault();
    // Trackpad pinch arrives as ctrl+wheel with small deltas; mouse wheels with large ones.
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomBy(Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY);
  },
  { passive: false },
);

let drag: { id: number; x: number; y: number; px: number; py: number } | null = null;
stage.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || !stage.classList.contains("pannable")) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: panX, py: panY };
  stage.setPointerCapture(e.pointerId);
  stage.classList.add("panning");
});
stage.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  panX = drag.px + (e.clientX - drag.x);
  panY = drag.py + (e.clientY - drag.y);
  applyZoom();
});
const endDrag = (e: PointerEvent) => {
  if (!drag || e.pointerId !== drag.id) return;
  drag = null;
  stage.classList.remove("panning");
};
stage.addEventListener("pointerup", endDrag);
stage.addEventListener("pointercancel", endDrag);
window.addEventListener("resize", applyZoom);

// ---------- Stats ----------
let frameCount = 0;
let frameWindowStart = performance.now();
let measuredFps = 0;

const timing = new FrameTiming();

type RVFCVideo = HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: FrameMeta) => void) => number };
function countFrames(now: number, meta: FrameMeta): void {
  frameCount++;
  timing.add(now, meta);
  (video as RVFCVideo).requestVideoFrameCallback?.(countFrames);
}
(video as RVFCVideo).requestVideoFrameCallback?.(countFrames);

function updateStats(): void {
  if (!running) {
    statsText.textContent = "";
    return;
  }
  const parts: string[] = [];
  if (s.videoOff) parts.push("video off");
  else if (video.videoWidth) parts.push(`${video.videoWidth}×${video.videoHeight}`);
  const declared = session.videoTrack?.getSettings().frameRate;
  if (measuredFps > 0) parts.push(`${measuredFps.toFixed(0)} fps`);
  else if (declared) parts.push(`${Math.round(declared)} fps`);
  if (zoom > 1.001) parts.push(`zoom ${Math.round(zoom * 100)}%`);
  if (signalProblem === "blank") parts.push("no HDMI signal");
  else if (signalProblem === "stalled") parts.push("no frames");
  if (audioNote) parts.push(audioNote);
  statsText.textContent = parts.join("  ·  ");
}

setInterval(() => {
  const now = performance.now();
  measuredFps = (frameCount * 1000) / (now - frameWindowStart);
  frameCount = 0;
  frameWindowStart = now;
  checkSignal();
  updateStats();
}, 1000);

// ---------- No-signal warning ----------
const probe = new SignalProbe();
const hasFrameCallback = typeof (video as RVFCVideo).requestVideoFrameCallback === "function";
/** Seconds in a row with a flat, single-colour picture / with no new frames. */
let blankSecs = 0;
let stalledSecs = 0;
type SignalProblem = "" | "blank" | "stalled";
let signalProblem: SignalProblem = "";
const SIGNAL_DELAY_S = 3;

function checkSignal(): void {
  // Hidden tabs get no frame callbacks, so they'd look stalled; just hold the current state.
  if (document.hidden) return;
  if (!running || !session.videoTrack || !s.signalWarn) {
    blankSecs = stalledSecs = 0;
    setSignalProblem("");
    return;
  }
  stalledSecs = hasFrameCallback && measuredFps < 0.5 ? stalledSecs + 1 : 0;
  let blank = false;
  try {
    blank = probe.check(video)?.blank ?? false;
  } catch {
    // Frame not readable right now: treat as fine.
  }
  blankSecs = blank ? blankSecs + 1 : 0;
  setSignalProblem(stalledSecs >= SIGNAL_DELAY_S ? "stalled" : blankSecs >= SIGNAL_DELAY_S ? "blank" : "");
}

function setSignalProblem(p: SignalProblem): void {
  if (p === signalProblem) return;
  signalProblem = p;
  signalNote.hidden = p === "";
  if (p === "blank") {
    signalTitle.textContent = "No HDMI signal";
    signalText.textContent =
      "The capture card is connected but isn't getting a picture. Check the device is on and awake, and that its cable is in the card's HDMI IN port.";
  } else if (p === "stalled") {
    signalTitle.textContent = "No frames from the capture card";
    signalText.textContent = "The card is connected but stopped sending video. Check the HDMI source, or unplug the card and plug it back in.";
  }
  updateStats();
}

function meterLoop(): void {
  meterFill.style.width = `${Math.round(monitor.level() * 100)}%`;
  requestAnimationFrame(meterLoop);
}
requestAnimationFrame(meterLoop);

// ---------- Stats for nerds ----------
function round(v: number | undefined, digits = 0): string | null {
  return v === undefined || !Number.isFinite(v) ? null : v.toFixed(digits);
}

function shortId(id: string | undefined): string | null {
  return id ? `${id.slice(0, 8)}…` : null;
}

function collectStats(): StatSection[] {
  const sections: StatSection[] = [];
  const vt = session.videoTrack;
  const vs = vt?.getSettings();
  const caps = vt?.getCapabilities?.();
  const preset = PRESETS[s.preset];
  const q = video.getVideoPlaybackQuality?.();
  const iv = timing.interval;

  sections.push([
    "Video",
    [
      ["Device", currentVideoInfo()?.label],
      ["Device id", shortId(vs?.deviceId)],
      ["Track", vt ? `${vt.readyState}${vt.muted ? " (muted)" : ""}` : null],
      ["Requested", preset.width ? `${preset.width}×${preset.height} @ ${preset.fps}` : "device default"],
      ["Negotiated", vs?.width ? `${vs.width}×${vs.height} @ ${round(vs.frameRate, 2)}` : null],
      ["Decoded", video.videoWidth ? `${video.videoWidth}×${video.videoHeight}` : null],
      ["Aspect", vs?.aspectRatio ? round(vs.aspectRatio, 4) : video.videoHeight ? round(sourceRatio(), 4) : null],
      ["Resize mode", (vs as { resizeMode?: string } | undefined)?.resizeMode],
      [
        "Device max",
        caps?.width?.max ? `${caps.width.max}×${caps.height?.max ?? "?"} @ ${round(caps.frameRate?.max, 0) ?? "?"}` : null,
      ],
    ],
  ]);

  const dpr = window.devicePixelRatio || 1;
  const sw = stage.clientWidth;
  const sh = stage.clientHeight;
  sections.push([
    "Display",
    [
      ["Viewport", sw ? `${sw}×${sh} css · ${Math.round(sw * dpr)}×${Math.round(sh * dpr)} px` : null],
      ["Pixel ratio", round(dpr, 2)],
      ["Scale", video.videoHeight && sh ? `${((sh * dpr) / video.videoHeight).toFixed(2)}× (${s.scale})` : s.scale],
      ["Frame", ASPECTS[s.aspect].label],
      ["Rotation", `${s.rotation}°`],
    ],
  ]);

  sections.push([
    "Timing",
    [
      ["Measured fps", measuredFps ? measuredFps.toFixed(1) : null],
      ["Frame interval", iv.avg ? `${ms(iv.avg)} (max ${ms(iv.max)})` : null],
      ["Jitter", ms(iv.jitter, 2)],
      ["Latency", ms(timing.latency) ?? "n/a in this browser"],
      ["Presented", timing.presentedFrames || null],
      ["Skipped", timing.presentedFrames ? timing.skipped : null],
      ["Dropped", q ? `${q.droppedVideoFrames} / ${q.totalVideoFrames}` : null],
    ],
  ]);

  const at = session.audioTrack;
  const as = at?.getSettings() as (MediaTrackSettings & { latency?: number }) | undefined;
  const out = monitor.info();
  const audioDev = devices.audio.find((d) => d.deviceId === as?.deviceId);
  sections.push([
    "Audio",
    at
      ? [
          ["Device", audioDev?.label],
          ["Track", `${at.readyState}${at.muted ? " (muted)" : ""}`],
          ["Format", `${as?.sampleRate ? `${as.sampleRate} Hz` : "? Hz"} · ${as?.channelCount ?? "?"} ch${as?.sampleSize ? ` · ${as.sampleSize}-bit` : ""}`],
          ["Input latency", ms(as?.latency !== undefined ? as.latency * 1000 : undefined)],
          ["Processing", `AEC ${as?.echoCancellation ? "on" : "off"} · NS ${as?.noiseSuppression ? "on" : "off"} · AGC ${as?.autoGainControl ? "on" : "off"}`],
          ["Output", out ? `${out.sampleRate} Hz · ${out.state}` : "not started"],
          ["Output latency", out ? `${ms(out.baseLatency * 1000)} base + ${ms(out.outputLatency * 1000)} device` : null],
          ["Peak", db(monitor.level())],
          ["Monitor", s.muted ? "muted" : `${Math.round(s.volume * 100)}%`],
          ["Delay", s.audioDelayMs ? `${s.audioDelayMs} ms` : "none"],
        ]
      : [["Status", audioNote || "no audio"]],
  ]);

  const recRows: Array<[string, string | null]> = [["Format", recorder.active ? recorder.mimeType : (pickMimeType(s.recFormat, s.videoOff) ?? null)]];
  if (recorder.active) {
    const secs = recorder.elapsedMs / 1000;
    recRows.push(["Elapsed", formatDuration(recorder.elapsedMs)]);
    recRows.push(["Size", formatBytes(recorder.bytes)]);
    recRows.push(["Actual rate", secs > 1 ? `${((recorder.bytes * 8) / secs / 1e6).toFixed(2)} Mbps` : null]);
  }
  recRows.push(["Instant replay", replay.running ? `${Math.min(s.replaySeconds, Math.floor(replay.bufferedSeconds))} / ${s.replaySeconds} s buffered` : "off"]);
  recRows.push(["Target rate", `${s.recBitrateMbps} Mbps video · 192 kbps audio`]);
  sections.push(["Recording", recRows]);

  return sections;
}

let nerdTimer: number | undefined;
function setNerdStats(on: boolean): void {
  s.nerdStats = on;
  nerdToggle.checked = on;
  nerdPanel.hidden = !on;
  clearInterval(nerdTimer);
  if (on) {
    const tick = () => renderStats(nerdBody, collectStats());
    tick();
    nerdTimer = window.setInterval(tick, 500);
  }
  persist();
}

// ---------- Screenshot ----------
/** The current frame, as set under Settings > Screenshot (full frame or as displayed). */
function captureCanvas(): HTMLCanvasElement {
  let ratio: number | null = null;
  if (s.shotMode === "displayed") {
    ratio = s.aspect === "window" ? stage.clientWidth / Math.max(1, stage.clientHeight) : frameRatio();
  }
  return renderFrame(video, ratio, s.scale, s.rotation);
}

async function screenshot(toClipboard: boolean): Promise<void> {
  if (!running) return;
  if (!session.videoTrack) {
    toast("Video is off: nothing to screenshot");
    return;
  }
  try {
    const canvas = captureCanvas();
    flash.classList.remove("go");
    void flash.offsetWidth; // restart animation
    flash.classList.add("go");
    const name = `capture-${timestamp()}.png`;
    if (toClipboard) {
      await copyPngToClipboard(canvasToPng(canvas));
      toast(`Screenshot copied (${canvas.width}×${canvas.height})`);
    } else {
      download(await canvasToPng(canvas), name);
      toast(`Saved ${name}`);
    }
  } catch (e) {
    toast(`Screenshot failed: ${e instanceof Error ? e.message : String(e)}`, true);
  }
}

// ---------- Interval capture (timelapse) ----------
interface Lapse {
  timer: number;
  count: number;
  stamp: string;
  /** Subfolder in the save folder, or null when frames download one by one. */
  dir: FileSystemDirectoryHandle | null;
  busy: boolean;
}
let lapse: Lapse | null = null;

async function startLapse(): Promise<void> {
  if (lapse) return;
  if (!running || !session.videoTrack) {
    toast("Start the video first", true);
    return;
  }
  const stamp = timestamp();
  let dir: FileSystemDirectoryHandle | null = null;
  if (s.recToFolder && folderSaveSupported()) {
    const root = await writableFolder();
    if (!root) return;
    try {
      dir = await root.getDirectoryHandle(`timelapse-${stamp}`, { create: true });
    } catch (e) {
      toast(`Couldn't create the timelapse folder: ${e instanceof Error ? e.message : String(e)}`, true);
      return;
    }
  }
  if (lapse) return; // started twice while waiting for the folder
  lapse = { timer: window.setInterval(() => void lapseFrame(), s.lapseSeconds * 1000), count: 0, stamp, dir, busy: false };
  toast(dir ? `Interval capture: saving to ${dir.name}` : "Interval capture: each frame downloads as a PNG (turn on Save to a folder to keep them together)");
  updateLapseUi();
  void lapseFrame();
}

async function lapseFrame(): Promise<void> {
  const l = lapse;
  // No picture right now (video off, card unplugged): skip this tick and keep going.
  if (!l || l.busy || !running || !session.videoTrack || !video.videoWidth) return;
  l.busy = true;
  try {
    const blob = await canvasToPng(captureCanvas());
    const n = String(l.count + 1).padStart(4, "0");
    if (l.dir) {
      const out = await createFile(l.dir, `frame-${n}.png`);
      await out.write(blob);
      await out.close();
    } else {
      download(blob, `timelapse-${l.stamp}-${n}.png`);
    }
    l.count++;
    updateLapseUi();
  } catch (e) {
    toast(`Interval capture: ${e instanceof Error ? e.message : String(e)}`, true);
  } finally {
    l.busy = false;
  }
}

function stopLapse(): void {
  const l = lapse;
  if (!l) return;
  clearInterval(l.timer);
  lapse = null;
  const where = l.dir ? ` in ${l.dir.name}` : "";
  toast(`Interval capture stopped: ${l.count} frame${l.count === 1 ? "" : "s"} saved${where}`);
  updateLapseUi();
}

function toggleLapse(): void {
  if (lapse) stopLapse();
  else void startLapse();
}

function updateLapseUi(): void {
  lapseBadge.hidden = !lapse;
  lapseBtn.textContent = lapse ? "Stop interval capture" : "Start interval capture";
  if (lapse) {
    const every = s.lapseSeconds < 60 ? `${s.lapseSeconds} s` : `${s.lapseSeconds / 60} min`;
    lapseText.textContent = `${lapse.count} frame${lapse.count === 1 ? "" : "s"} · every ${every}`;
  }
}

// ---------- Recording ----------
function updateFolderUi(): void {
  const supported = folderSaveSupported();
  folderToggle.disabled = !supported;
  folderToggle.checked = supported && s.recToFolder;
  folderRow.hidden = !folderToggle.checked;
  folderName.textContent = saveFolder ? `Folder: ${saveFolder.name}` : "No folder chosen";
  folderName.title = folderName.textContent;
  if (!supported) {
    folderToggle.closest("label")!.title = "Needs Chrome, Edge or another Chromium browser. Elsewhere the file downloads when you stop.";
  }
}

async function pickSaveFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    saveFolder = await chooseFolder();
    return saveFolder;
  } catch (e) {
    if (errName(e) !== "AbortError") toast(`Couldn't use that folder: ${e instanceof Error ? e.message : String(e)}`, true);
    return null;
  } finally {
    updateFolderUi();
  }
}

/** The save folder, ready to write to (asks for one / for permission if needed). Null = keep in memory. */
async function writableFolder(): Promise<FileSystemDirectoryHandle | null> {
  saveFolder ??= await loadFolder();
  const dir = saveFolder ?? (await pickSaveFolder());
  if (!dir) return null;
  if (await ensureWritable(dir)) return dir;
  toast(`No permission to write to "${dir.name}"`, true);
  return null;
}

async function startRecording(): Promise<void> {
  if (!running || recorder.active || recStarting) return;
  const stream = session.combined();
  const stamp = timestamp();
  let sink: FileSystemWritableFileStream | undefined;
  recSavedTo = "";
  recStarting = true;
  updateControls();
  try {
    if (s.recToFolder && folderSaveSupported()) {
      const dir = await writableFolder();
      if (!dir) {
        toast("Recording not started: choose a folder, or turn off Save to a folder in Settings", true);
        return;
      }
      const mime = pickMimeType(s.recFormat, !session.videoTrack) ?? "video/webm";
      const name = `capture-${stamp}.${extensionFor(mime)}`;
      sink = await createFile(dir, name);
      recSavedTo = `${dir.name}/${name}`;
    }
    recorder.start(stream, { format: s.recFormat, videoMbps: s.recBitrateMbps, sink });
  } catch (e) {
    void sink?.abort().catch(() => undefined);
    toast(`Recording failed: ${e instanceof Error ? e.message : String(e)}`, true);
    return;
  } finally {
    recStarting = false;
    updateControls();
  }
  recStamp = stamp;
  recBadge.hidden = false;
  recTime.textContent = "00:00";
  recSize.textContent = "";
  recTimer = window.setInterval(() => {
    recTime.textContent = formatDuration(recorder.elapsedMs);
    recSize.textContent = recorder.bytes ? formatBytes(recorder.bytes) : "";
  }, 250);
  if (!session.videoTrack) toast("Recording audio only");
  else if (!session.audioTrack) toast("Recording video only (no audio input)");
  else if (recSavedTo) toast(`Recording to ${recSavedTo}`);
  updateControls();
}

async function stopRecording(): Promise<void> {
  if (!recorder.active) return;
  clearInterval(recTimer);
  recBadge.hidden = true;
  const result = await recorder.stop();
  updateControls();
  const info = `${formatDuration(result.durationMs)}, ${formatBytes(result.bytes)}`;
  if (result.writeError !== undefined) {
    toast(`Writing ${recSavedTo} failed part-way: ${result.writeError instanceof Error ? result.writeError.message : String(result.writeError)}`, true);
  } else if (result.blob) {
    const name = `capture-${recStamp}.${extensionFor(result.mimeType)}`;
    download(result.blob, name);
    toast(`Saved ${name} (${info})`);
  } else {
    toast(`Saved ${recSavedTo} (${info})`);
  }
}

function toggleRecording(): void {
  if (recorder.active) void stopRecording();
  else void startRecording();
}

// ---------- Instant replay ----------
/** Keep the replay buffer on the current tracks: (re)start it when they change, stop it when idle. */
function syncReplay(): void {
  const stream = session.combined();
  if (!running || s.replaySeconds === 0 || stream.getTracks().length === 0) {
    if (replay.running) replay.stop();
    return;
  }
  if (replay.trackKey !== trackKey(stream)) replay.start(stream, s.replaySeconds, s.recFormat, s.recBitrateMbps);
}

function restartReplay(): void {
  replay.stop();
  syncReplay();
}

/** Save a finished file: to the save folder when that's on, else as a download. Returns where it went. */
async function saveFile(blob: Blob, name: string): Promise<string> {
  if (s.recToFolder && folderSaveSupported()) {
    const dir = await writableFolder();
    if (dir) {
      const out = await createFile(dir, name);
      await out.write(blob);
      await out.close();
      return `${dir.name}/${name}`;
    }
  }
  download(blob, name);
  return name;
}

async function saveClip(): Promise<void> {
  if (s.replaySeconds === 0) {
    toast("Turn on Instant replay in Settings > Recording first");
    return;
  }
  if (!replay.running) return;
  if (replay.bufferedSeconds < 2) {
    toast("Instant replay is still filling up");
    return;
  }
  try {
    const clip = await replay.save();
    if (!clip?.blob) return;
    const where = await saveFile(clip.blob, `replay-${timestamp()}.${extensionFor(clip.mimeType)}`);
    toast(`Saved ${where} (${formatDuration(clip.durationMs)}, ${formatBytes(clip.bytes)})`);
  } catch (e) {
    toast(`Saving the clip failed: ${e instanceof Error ? e.message : String(e)}`, true);
  }
}

// ---------- Picture-in-picture ----------
// Keeps the source in a small always-on-top window while you work elsewhere. Audio keeps playing
// through the monitor. The PiP window shows the raw frame (no frame / rotation settings).
pipBtn.hidden = !pipSupported;

function inPip(): boolean {
  return pipSupported && document.pictureInPictureElement === video;
}

async function togglePip(): Promise<void> {
  if (!pipSupported) {
    toast("Picture-in-picture isn't supported in this browser", true);
    return;
  }
  try {
    if (inPip()) await document.exitPictureInPicture();
    else if (running && session.videoTrack) await video.requestPictureInPicture();
  } catch (e) {
    toast(`Picture-in-picture: ${e instanceof Error ? e.message : String(e)}`, true);
  }
}

video.addEventListener("enterpictureinpicture", updateControls);
video.addEventListener("leavepictureinpicture", updateControls);

// ---------- Fullscreen / immersive ----------
function isFullscreen(): boolean {
  return document.fullscreenElement !== null;
}

async function toggleFullscreen(): Promise<void> {
  try {
    if (isFullscreen()) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    toast("Fullscreen is not available here", true);
  }
}

function updateImmersive(): void {
  app.classList.toggle("immersive", isFullscreen() || hideControls);
  poke();
}

let idleTimer: number | undefined;
function poke(): void {
  app.classList.remove("idle");
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    if (app.classList.contains("immersive") && !settingsDialog.open && !app.querySelector("select:focus")) {
      app.classList.add("idle");
    }
  }, 2500);
}

// ---------- Cycling helpers ----------
function cycle<T extends string>(keys: T[], current: T): T {
  const i = keys.indexOf(current);
  return keys[(i + 1) % keys.length] ?? current;
}

// ---------- Events ----------
startBtn.addEventListener("click", () => void start());

videoSelect.addEventListener("change", () => {
  if (videoSelect.value === NO_VIDEO) {
    setVideoOff(true);
    return;
  }
  s.videoOff = false;
  s.videoDeviceId = videoSelect.value;
  s.audio = "auto"; // follow the new card's own audio
  persist();
  void open(false);
});

audioSelect.addEventListener("change", () => {
  s.audio = audioSelect.value;
  persist();
  void openAudio().then(refreshDeviceSelects);
});

presetSelect.addEventListener("change", () => {
  s.preset = presetSelect.value as Preset;
  persist();
  if (!s.videoOff && (running || session.videoStream)) void open(false);
});

aspectSelect.addEventListener("change", () => {
  s.aspect = aspectSelect.value as Aspect;
  persist();
  applyLayout();
});

function setRotation(r: Rotation): void {
  s.rotation = r;
  rotateSelect.value = String(r);
  persist();
  applyLayout();
}

rotateSelect.addEventListener("change", () => setRotation(Number(rotateSelect.value) as Rotation));

scaleSelect.addEventListener("change", () => {
  s.scale = scaleSelect.value as Scale;
  persist();
  applyLayout();
});

recFormatSelect.addEventListener("change", () => {
  s.recFormat = recFormatSelect.value as RecFormat;
  persist();
  updateRecSupport();
  restartReplay();
});

replaySelect.addEventListener("change", () => {
  s.replaySeconds = Number(replaySelect.value);
  persist();
  restartReplay();
  updateControls();
  if (s.replaySeconds) toast(`Instant replay on: press B or Save clip to keep the last ${s.replaySeconds} s`);
});

folderToggle.addEventListener("change", () => {
  s.recToFolder = folderToggle.checked;
  persist();
  updateFolderUi();
  if (s.recToFolder && !saveFolder) void pickSaveFolder();
});
folderBtn.addEventListener("click", () => void pickSaveFolder());

bitrateSelect.addEventListener("change", () => {
  s.recBitrateMbps = Number(bitrateSelect.value);
  persist();
  restartReplay();
});

lapseSelect.addEventListener("change", () => {
  s.lapseSeconds = Number(lapseSelect.value);
  persist();
  if (lapse) {
    clearInterval(lapse.timer);
    lapse.timer = window.setInterval(() => void lapseFrame(), s.lapseSeconds * 1000);
    updateLapseUi();
  }
});
lapseBtn.addEventListener("click", toggleLapse);
lapseBadge.addEventListener("click", stopLapse);

shotModeSelect.addEventListener("change", () => {
  s.shotMode = shotModeSelect.value === "displayed" ? "displayed" : "full";
  persist();
});

volume.addEventListener("input", () => {
  s.volume = Number(volume.value);
  monitor.setVolume(s.volume);
  if (s.muted && s.volume > 0) {
    s.muted = false;
    monitor.setMuted(false);
    updateControls();
  }
  persist();
});

delayRange.addEventListener("input", () => {
  s.audioDelayMs = Number(delayRange.value);
  delayValue.textContent = `${s.audioDelayMs} ms`;
  monitor.setDelay(s.audioDelayMs);
  persist();
});

function toggleMute(): void {
  s.muted = !s.muted;
  monitor.setMuted(s.muted);
  persist();
  updateControls();
}

themeSelect.addEventListener("change", () => {
  s.theme = themeSelect.value as Theme;
  document.documentElement.dataset.theme = s.theme;
  persist();
});

nerdToggle.addEventListener("change", () => setNerdStats(nerdToggle.checked));
signalToggle.addEventListener("change", () => {
  s.signalWarn = signalToggle.checked;
  persist();
  checkSignal();
});
$("nerdClose").addEventListener("click", () => setNerdStats(false));

muteBtn.addEventListener("click", toggleMute);
shotBtn.addEventListener("click", (e) => void screenshot(e.shiftKey));
recBtn.addEventListener("click", toggleRecording);
clipBtn.addEventListener("click", () => void saveClip());
fsBtn.addEventListener("click", () => void toggleFullscreen());
pipBtn.addEventListener("click", () => void togglePip());
settingsBtn.addEventListener("click", () => openSettings());

// ---------- Settings tabs ----------
const tabs = [...settingsDialog.querySelectorAll<HTMLButtonElement>(".tab")];
let settingsTab = "recording";

function showTab(name: string, focus = false): void {
  settingsTab = name;
  for (const t of tabs) {
    const on = t.dataset.tab === name;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    $(`panel-${t.dataset.tab}`).hidden = !on;
    if (on && focus) t.focus();
  }
}

/** Open settings on the last section used, or on a given one ("?" opens the shortcuts). */
function openSettings(tab = settingsTab): void {
  showTab(tab);
  settingsDialog.showModal();
}

for (const t of tabs) t.addEventListener("click", () => showTab(t.dataset.tab!));
settingsDialog.querySelector(".tabs")!.addEventListener("keydown", (e) => {
  const k = (e as KeyboardEvent).key;
  const step = k === "ArrowDown" || k === "ArrowRight" ? 1 : k === "ArrowUp" || k === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  e.preventDefault();
  const i = tabs.findIndex((t) => t.dataset.tab === settingsTab);
  showTab(tabs[(i + step + tabs.length) % tabs.length]!.dataset.tab!, true);
});
showTab(settingsTab);

video.addEventListener("resize", () => {
  applyLayout();
  updateStats();
});
// On the stage, not the video: while panning, the stage holds the pointer.
stage.addEventListener("dblclick", () => void toggleFullscreen());

document.addEventListener("fullscreenchange", updateImmersive);
document.addEventListener("mousemove", poke);
navigator.mediaDevices?.addEventListener?.("devicechange", () => void onDeviceChange());

// Browsers only allow audio playback after a user gesture; resume on the first one.
const resumeAudio = () =>
  void monitor
    .resume()
    .catch(() => undefined)
    .then(updateControls);
document.addEventListener("pointerdown", resumeAudio);
document.addEventListener("keydown", resumeAudio);

document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return; // keep Cmd+R, Cmd+S etc. for the browser
  const target = e.target as HTMLElement | null;
  if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
  if (settingsDialog.open && e.key !== "?") return;

  switch (e.key.toLowerCase()) {
    case "s":
      void screenshot(e.shiftKey);
      break;
    case "r":
      toggleRecording();
      break;
    case "b":
      void saveClip();
      break;
    case "t":
      toggleLapse();
      break;
    case "f":
      void toggleFullscreen();
      break;
    case "p":
      void togglePip();
      break;
    case "m":
      toggleMute();
      break;
    case "v":
      setVideoOff(!s.videoOff);
      break;
    case "a":
      s.aspect = cycle(Object.keys(ASPECTS) as Aspect[], s.aspect);
      aspectSelect.value = s.aspect;
      persist();
      applyLayout();
      toast(`Frame: ${ASPECTS[s.aspect].label}`);
      break;
    case "c":
      s.scale = cycle(Object.keys(SCALES) as Scale[], s.scale);
      scaleSelect.value = s.scale;
      persist();
      applyLayout();
      toast(`Scale: ${SCALES[s.scale]}`);
      break;
    case "+":
    case "=":
      zoomBy(1.25);
      toast(`Zoom ${Math.round(zoom * 100)}%`);
      break;
    case "-":
    case "_":
      zoomBy(1 / 1.25);
      toast(zoom > 1.001 ? `Zoom ${Math.round(zoom * 100)}%` : "Zoom 100%");
      break;
    case "0":
      resetZoom();
      toast("Zoom reset");
      break;
    case "o":
      setRotation(((s.rotation + 90) % 360) as Rotation);
      toast(`Rotate: ${ROTATIONS[s.rotation]}`);
      break;
    case "i":
      setNerdStats(!s.nerdStats);
      break;
    case "h":
      hideControls = !hideControls;
      updateImmersive();
      break;
    case "?":
      if (settingsDialog.open) settingsDialog.close();
      else openSettings("shortcuts");
      break;
    default:
      return;
  }
  e.preventDefault();
});

window.addEventListener("beforeunload", (e) => {
  if (recorder.active) {
    e.preventDefault();
    e.returnValue = "";
  }
});

// ---------- Install as an app ----------
type InstallPromptEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
const installBtn = $<HTMLButtonElement>("installBtn");
const installNote = $("installNote");
let installPrompt: InstallPromptEvent | null = null;

function updateInstallUi(): void {
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  installBtn.hidden = standalone || !installPrompt;
  if (VERSION === "dev") {
    installNote.textContent = "Installing isn't available on the dev server. Run `bun run build && bun run preview` and open http://localhost:4173, or use the hosted site.";
  } else if (standalone) {
    installNote.textContent = "Running as an installed app.";
  } else if (installPrompt) {
    installNote.textContent = "Install Capture Viewer to open it in its own window, without browser tabs. Works offline.";
  } else if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent)) {
    installNote.textContent = "To install: in Safari choose File > Add to Dock.";
  } else {
    installNote.textContent = "To install: use the install icon in the address bar (Chrome, Edge). Not available in Firefox.";
  }
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); // show our own button instead of the mini-infobar
  installPrompt = e as InstallPromptEvent;
  updateInstallUi();
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  updateInstallUi();
  toast("Installed. Open Capture Viewer from your apps.");
});
installBtn.addEventListener("click", async () => {
  if (!installPrompt) return;
  await installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  updateInstallUi();
});

// Offline cache for the installed app. Production builds only: the dev server has no sw.js.
if ("serviceWorker" in navigator && VERSION !== "dev") {
  navigator.serviceWorker.register("./sw.js").catch(() => undefined);
}

// ---------- Boot ----------
async function boot(): Promise<void> {
  document.documentElement.dataset.theme = s.theme;
  populateStaticSelects();
  applyLayout();
  monitor.setVolume(s.volume);
  monitor.setMuted(s.muted);
  monitor.setDelay(s.audioDelayMs);
  setNerdStats(s.nerdStats);
  updateControls();
  updateFolderUi();
  updateInstallUi();
  if (folderSaveSupported()) {
    void loadFolder().then((h) => {
      saveFolder = h;
      updateFolderUi();
    });
  }

  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    setStatus("Unavailable");
    showOverlay(
      "This browser can't access capture devices on this page. Open it over https:// or from http://localhost (run `bun run dev`).",
      null,
    );
    return;
  }

  // If camera permission was granted before, start straight away (no click needed).
  try {
    const perm = await navigator.permissions.query({ name: "camera" as PermissionName });
    if (perm.state === "granted") {
      await open(true);
      return;
    }
  } catch {
    // Permissions API doesn't know "camera" in this browser: wait for the click.
  }
  setStatus("Idle");
}

void boot();
