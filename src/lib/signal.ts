/**
 * "Is there actually a picture?" Most capture cards keep sending frames when nothing is
 * plugged into HDMI IN (or the source is off): plain black, or a flat blue "No signal" screen.
 * We sample a small copy of the frame once a second and call it blank when almost every pixel
 * is the same colour. The thresholds are tight on purpose, so a dark terminal with a single
 * prompt line still counts as a picture.
 */

// Big enough that a single line of small console text survives the downscale.
const W = 640;
const H = 360;
/** A pixel this far (per channel, 0-255) from the frame's average colour counts as "different". */
const PIXEL_TOLERANCE = 16;
/** Blank: fewer than this share of pixels differ from the average (~20 pixels: compression noise, not content). */
const BLANK_MAX_DIFFERENT = 0.0001;
/** Flat blue "No signal" screens often carry a small logo / text: allow more when the colour is strong blue. */
const BLUE_MAX_DIFFERENT = 0.1;

export interface FrameCheck {
  blank: boolean;
  /** Average colour, e.g. "rgb(0, 0, 0)". */
  color: string;
}

export class SignalProbe {
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D | null;

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
  }

  check(video: HTMLVideoElement): FrameCheck | null {
    if (!this.ctx || !video.videoWidth || video.readyState < 2) return null;
    this.ctx.drawImage(video, 0, 0, W, H);
    const px = this.ctx.getImageData(0, 0, W, H).data;
    const n = W * H;

    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < px.length; i += 4) {
      r += px[i]!;
      g += px[i + 1]!;
      b += px[i + 2]!;
    }
    r /= n;
    g /= n;
    b /= n;

    let different = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (
        Math.abs(px[i]! - r) > PIXEL_TOLERANCE ||
        Math.abs(px[i + 1]! - g) > PIXEL_TOLERANCE ||
        Math.abs(px[i + 2]! - b) > PIXEL_TOLERANCE
      ) {
        different++;
      }
    }
    const share = different / n;
    const strongBlue = b > 120 && b > r * 2 && b > g * 1.5;
    return {
      blank: share < BLANK_MAX_DIFFERENT || (strongBlue && share < BLUE_MAX_DIFFERENT),
      color: `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`,
    };
  }
}
