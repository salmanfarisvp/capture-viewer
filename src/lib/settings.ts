export type Aspect = "native" | "16:9" | "16:10" | "4:3" | "21:9" | "1:1" | "9:16" | "window";
export type Scale = "fit" | "crop" | "stretch" | "pixel";
export type Preset = "auto" | "2160p30" | "1080p60" | "1080p30" | "720p60" | "720p30" | "480p30";
export type RecFormat = "auto" | "mp4" | "webm";
export type ShotMode = "full" | "displayed";
export type Rotation = 0 | 90 | 180 | 270;
export type Theme = "auto" | "dark" | "light";
/** "auto" = pick the audio input that belongs to the capture card, "none" = no audio. */
export type AudioChoice = "auto" | "none" | (string & {});

export interface Settings {
  videoDeviceId: string | null;
  /** Audio only: keep the capture card's audio running but don't open its video. */
  videoOff: boolean;
  audio: AudioChoice;
  preset: Preset;
  aspect: Aspect;
  scale: Scale;
  rotation: Rotation;
  muted: boolean;
  volume: number;
  /** Delay the monitored sound so it lines up with the video (ms). */
  audioDelayMs: number;
  recFormat: RecFormat;
  recBitrateMbps: number;
  /** Write recordings straight to a chosen folder (Chromium) instead of downloading at the end. */
  recToFolder: boolean;
  /** Instant replay window in seconds; 0 = off. */
  replaySeconds: number;
  shotMode: ShotMode;
  /** Interval capture: seconds between frames. */
  lapseSeconds: number;
  nerdStats: boolean;
  /** Warn when the card is connected but there's no picture from the HDMI source. */
  signalWarn: boolean;
  theme: Theme;
}

export const DEFAULTS: Settings = {
  videoDeviceId: null,
  videoOff: false,
  audio: "auto",
  preset: "1080p60",
  aspect: "native",
  scale: "fit",
  rotation: 0,
  muted: false,
  volume: 0.8,
  audioDelayMs: 0,
  recFormat: "auto",
  recBitrateMbps: 12,
  recToFolder: false,
  replaySeconds: 0,
  shotMode: "full",
  lapseSeconds: 10,
  nerdStats: false,
  signalWarn: true,
  theme: "auto",
};

export const PRESETS: Record<Preset, { label: string; width?: number; height?: number; fps?: number }> = {
  auto: { label: "Auto (device default)" },
  "2160p30": { label: "4K 30 fps", width: 3840, height: 2160, fps: 30 },
  "1080p60": { label: "1080p 60 fps", width: 1920, height: 1080, fps: 60 },
  "1080p30": { label: "1080p 30 fps", width: 1920, height: 1080, fps: 30 },
  "720p60": { label: "720p 60 fps", width: 1280, height: 720, fps: 60 },
  "720p30": { label: "720p 30 fps", width: 1280, height: 720, fps: 30 },
  "480p30": { label: "480p 30 fps", width: 640, height: 480, fps: 30 },
};

export const ASPECTS: Record<Aspect, { label: string; ratio: number | null }> = {
  native: { label: "Native (source)", ratio: null },
  "16:9": { label: "16:9", ratio: 16 / 9 },
  "16:10": { label: "16:10", ratio: 16 / 10 },
  "4:3": { label: "4:3", ratio: 4 / 3 },
  "21:9": { label: "21:9", ratio: 21 / 9 },
  "1:1": { label: "1:1", ratio: 1 },
  "9:16": { label: "9:16 (portrait)", ratio: 9 / 16 },
  window: { label: "Fill window", ratio: null },
};

export const SCALES: Record<Scale, string> = {
  fit: "Fit (letterbox)",
  crop: "Crop (fill)",
  stretch: "Stretch",
  pixel: "1:1 pixels",
};

export const ROTATIONS: Record<Rotation, string> = {
  0: "0°",
  90: "90° ↻",
  180: "180°",
  270: "90° ↺",
};

export const REC_FORMATS: Record<RecFormat, string> = {
  auto: "Auto (MP4 if supported)",
  mp4: "MP4 (H.264)",
  webm: "WebM (VP9/VP8)",
};

export const THEMES: Record<Theme, string> = {
  auto: "Auto",
  dark: "Dark",
  light: "Light",
};

/** Interval capture choices (seconds between frames). */
export const LAPSE_SECONDS = [2, 5, 10, 30, 60, 300];

/** Instant replay choices (seconds); 0 = off. */
export const REPLAY_SECONDS = [0, 15, 30, 60];

export const BITRATES = [4, 8, 12, 20, 30] as const;

const KEY = "capture-viewer:settings:v1";

function isKeyOf<T extends object>(obj: T, k: unknown): k is keyof T {
  return typeof k === "string" && k in obj;
}

export function loadSettings(): Settings {
  const s: Settings = { ...DEFAULTS };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return s;
    const p = JSON.parse(raw) as Partial<Record<keyof Settings, unknown>>;
    if (typeof p.videoDeviceId === "string") s.videoDeviceId = p.videoDeviceId;
    if (typeof p.videoOff === "boolean") s.videoOff = p.videoOff;
    if (typeof p.audio === "string") s.audio = p.audio;
    if (isKeyOf(PRESETS, p.preset)) s.preset = p.preset;
    if (isKeyOf(ASPECTS, p.aspect)) s.aspect = p.aspect;
    if (isKeyOf(SCALES, p.scale)) s.scale = p.scale;
    if (p.rotation === 0 || p.rotation === 90 || p.rotation === 180 || p.rotation === 270) s.rotation = p.rotation;
    if (typeof p.muted === "boolean") s.muted = p.muted;
    if (typeof p.volume === "number" && p.volume >= 0 && p.volume <= 1) s.volume = p.volume;
    if (typeof p.audioDelayMs === "number" && p.audioDelayMs >= 0 && p.audioDelayMs <= 500) s.audioDelayMs = p.audioDelayMs;
    if (isKeyOf(REC_FORMATS, p.recFormat)) s.recFormat = p.recFormat;
    if (typeof p.recBitrateMbps === "number" && p.recBitrateMbps > 0) s.recBitrateMbps = p.recBitrateMbps;
    if (typeof p.recToFolder === "boolean") s.recToFolder = p.recToFolder;
    if (typeof p.replaySeconds === "number" && REPLAY_SECONDS.includes(p.replaySeconds)) s.replaySeconds = p.replaySeconds;
    if (p.shotMode === "full" || p.shotMode === "displayed") s.shotMode = p.shotMode;
    if (typeof p.lapseSeconds === "number" && LAPSE_SECONDS.includes(p.lapseSeconds)) s.lapseSeconds = p.lapseSeconds;
    if (typeof p.nerdStats === "boolean") s.nerdStats = p.nerdStats;
    if (typeof p.signalWarn === "boolean") s.signalWarn = p.signalWarn;
    if (isKeyOf(THEMES, p.theme)) s.theme = p.theme;
  } catch {
    // Storage unavailable or corrupt: fall back to defaults.
  }
  return s;
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Ignore (private mode, quota, sandboxed iframe).
  }
}
