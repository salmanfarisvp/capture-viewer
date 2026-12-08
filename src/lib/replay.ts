import { createMediaRecorder, mimeTypeOf, type RecordingResult } from "./recorder.ts";
import type { RecFormat } from "./settings.ts";

/**
 * Instant replay: always have the last N seconds ready to save.
 *
 * MediaRecorder output can't be trimmed (only the first chunk carries the file header), so
 * instead of one rolling buffer we keep a few overlapping recorders, a new one every N/2 seconds.
 * The oldest one that has run for at least N seconds is the clip: saving stops it and hands back
 * a complete, playable file of N to 1.5×N seconds. Costs about three extra encoders' worth of CPU.
 */

interface Segment {
  mr: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
  mimeType: string;
}

export class ReplayBuffer {
  private segs: Segment[] = [];
  private timer: number | undefined;
  private stream: MediaStream | null = null;
  private seconds = 0;
  private format: RecFormat = "auto";
  private videoMbps = 12;

  /** Ids of the tracks being buffered, to tell whether the source changed. */
  get trackKey(): string {
    return this.stream ? trackKey(this.stream) : "";
  }

  get bufferedSeconds(): number {
    return this.segs[0] ? (performance.now() - this.segs[0].startedAt) / 1000 : 0;
  }

  get running(): boolean {
    return this.stream !== null;
  }

  start(stream: MediaStream, seconds: number, format: RecFormat, videoMbps: number): void {
    this.stop();
    if (seconds <= 0 || stream.getTracks().length === 0) return;
    this.stream = stream;
    this.seconds = seconds;
    this.format = format;
    this.videoMbps = videoMbps;
    this.spawn();
    this.timer = window.setInterval(() => this.spawn(), (seconds / 2) * 1000);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    for (const seg of this.segs) discard(seg);
    this.segs = [];
    this.stream = null;
  }

  /** Stop the best segment and return it as a file, or null if nothing is buffered yet. */
  save(): Promise<RecordingResult | null> {
    this.prune();
    const seg = this.segs.shift();
    if (!seg) return Promise.resolve(null);
    return new Promise((resolve) => {
      seg.mr.onstop = () => {
        const blob = new Blob(seg.chunks, { type: seg.mimeType.split(";")[0] });
        resolve({ blob, mimeType: seg.mimeType, durationMs: performance.now() - seg.startedAt, bytes: blob.size });
      };
      seg.mr.stop();
    });
  }

  private spawn(): void {
    const stream = this.stream;
    if (!stream || stream.getTracks().every((t) => t.readyState === "ended")) return;
    let mr: MediaRecorder;
    try {
      mr = createMediaRecorder(stream, this.format, this.videoMbps);
    } catch {
      return;
    }
    const seg: Segment = { mr, chunks: [], startedAt: performance.now(), mimeType: mimeTypeOf(mr, stream) };
    mr.ondataavailable = (e) => {
      if (e.data.size > 0) seg.chunks.push(e.data);
    };
    mr.start(1000);
    this.segs.push(seg);
    this.prune();
  }

  /** Drop segments older than the youngest one that already covers the full window. */
  private prune(): void {
    const now = performance.now();
    let keepFrom = 0;
    this.segs.forEach((seg, i) => {
      if (now - seg.startedAt >= this.seconds * 1000) keepFrom = i;
    });
    for (const seg of this.segs.slice(0, keepFrom)) discard(seg);
    this.segs = this.segs.slice(keepFrom);
  }
}

function discard(seg: Segment): void {
  seg.mr.ondataavailable = null;
  seg.mr.onstop = null;
  if (seg.mr.state !== "inactive") seg.mr.stop();
  seg.chunks = [];
}

export function trackKey(stream: MediaStream): string {
  return stream
    .getTracks()
    .map((t) => t.id)
    .sort()
    .join(",");
}
