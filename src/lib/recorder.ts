import type { RecFormat } from "./settings.ts";

/** H.264 + AAC in MP4: plays everywhere (QuickTime, Keynote, phones, editors). */
const MP4_H264 = [
  "video/mp4;codecs=avc1.640028,mp4a.40.2",
  "video/mp4;codecs=avc1.4d0028,mp4a.40.2",
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a",
];
/** Generic MP4: some browsers put VP9/Opus inside it, which QuickTime can't open. Only used when MP4 is forced. */
const MP4_ANY = ["video/mp4"];
/** Audio-only recordings (video turned off): AAC in M4A, else Opus in WebM. */
const AUDIO_TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"];
const WEBM_TYPES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm;codecs=h264,opus", "video/webm"];

export function recordingSupported(): boolean {
  return typeof MediaRecorder !== "undefined";
}

export function pickMimeType(format: RecFormat, audioOnly = false): string | undefined {
  if (!recordingSupported()) return undefined;
  if (audioOnly) {
    const audioOrder = format === "webm" ? [...AUDIO_TYPES.slice(2), ...AUDIO_TYPES.slice(0, 2)] : AUDIO_TYPES;
    return audioOrder.find((t) => MediaRecorder.isTypeSupported(t));
  }
  const order =
    format === "webm"
      ? [...WEBM_TYPES, ...MP4_H264, ...MP4_ANY]
      : format === "mp4"
        ? [...MP4_H264, ...MP4_ANY, ...WEBM_TYPES]
        : [...MP4_H264, ...WEBM_TYPES, ...MP4_ANY];
  return order.find((t) => MediaRecorder.isTypeSupported(t));
}

export function extensionFor(mime: string): string {
  if (mime.startsWith("audio/mp4")) return "m4a";
  return mime.startsWith("video/mp4") ? "mp4" : "webm";
}

export interface RecordingResult {
  /** The recording, when it was kept in memory. Null when it was written to a file as it went. */
  blob: Blob | null;
  mimeType: string;
  durationMs: number;
  bytes: number;
  /** Set when writing to the file failed part-way; the file holds what was written before. */
  writeError?: unknown;
}

export interface RecorderOptions {
  format: RecFormat;
  videoMbps: number;
  /**
   * Write each chunk here as it arrives instead of keeping it in memory, so a long recording
   * doesn't grow the tab's memory. Closed when the recording stops.
   */
  sink?: FileSystemWritableFileStream;
}

/** A MediaRecorder for the stream, with the preferred container and bitrates. */
export function createMediaRecorder(stream: MediaStream, format: RecFormat, videoMbps: number): MediaRecorder {
  const audioOnly = stream.getVideoTracks().length === 0;
  if (audioOnly && stream.getAudioTracks().length === 0) throw new Error("Nothing to record");
  const mimeType = pickMimeType(format, audioOnly);
  return new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    ...(audioOnly ? {} : { videoBitsPerSecond: Math.round(videoMbps * 1_000_000) }),
    audioBitsPerSecond: 192_000,
  });
}

export function mimeTypeOf(mr: MediaRecorder, stream: MediaStream): string {
  return mr.mimeType || (stream.getVideoTracks().length ? "video/webm" : "audio/webm");
}

export class Recorder {
  private mr: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private sink: FileSystemWritableFileStream | null = null;
  private writing: Promise<void> = Promise.resolve();
  private writeError: unknown = undefined;
  private startedAt = 0;
  private done: ((r: RecordingResult) => void) | null = null;
  bytes = 0;
  mimeType = "";

  get active(): boolean {
    return this.mr !== null && this.mr.state !== "inactive";
  }

  /** Recording straight to a file (not in memory). */
  get toFile(): boolean {
    return this.sink !== null;
  }

  get elapsedMs(): number {
    return this.active ? performance.now() - this.startedAt : 0;
  }

  start(stream: MediaStream, opts: RecorderOptions): void {
    if (this.active) throw new Error("Already recording");
    const mr = createMediaRecorder(stream, opts.format, opts.videoMbps);
    this.mimeType = mimeTypeOf(mr, stream);
    this.chunks = [];
    this.bytes = 0;
    this.sink = opts.sink ?? null;
    this.writing = Promise.resolve();
    this.writeError = undefined;
    mr.ondataavailable = (e) => {
      if (e.data.size === 0) return;
      this.bytes += e.data.size;
      const sink = this.sink;
      if (!sink) {
        this.chunks.push(e.data);
        return;
      }
      // Writes must land in order; chain them. After a failure, drop the rest.
      const data = e.data;
      this.writing = this.writing.then(async () => {
        if (this.writeError === undefined) await sink.write(data);
      }).catch((err) => {
        this.writeError ??= err;
      });
    };
    mr.onstop = async () => {
      const durationMs = performance.now() - this.startedAt;
      let blob: Blob | null = null;
      if (this.sink) {
        await this.writing;
        await this.sink.close().catch((err) => {
          this.writeError ??= err;
        });
      } else {
        blob = new Blob(this.chunks, { type: this.mimeType.split(";")[0] });
      }
      const result: RecordingResult = { blob, mimeType: this.mimeType, durationMs, bytes: this.bytes, writeError: this.writeError };
      this.chunks = [];
      this.sink = null;
      this.mr = null;
      this.done?.(result);
      this.done = null;
    };
    this.mr = mr;
    this.startedAt = performance.now();
    mr.start(1000); // 1 s chunks so a crash loses at most a second and the size counter updates.
  }

  stop(): Promise<RecordingResult> {
    const mr = this.mr;
    if (!mr || mr.state === "inactive") return Promise.reject(new Error("Not recording"));
    return new Promise((resolve) => {
      this.done = resolve;
      mr.stop();
    });
  }
}
