# Capture Viewer

View a USB capture card (HDMI, DisplayPort, SDI…) in the browser, with audio, aspect ratio and rotation control, screenshots and recording. A lightweight replacement for opening OBS just to see a Raspberry Pi (or any video source) on your laptop.

**Use it:** https://salmanfarisvp.github.io/capture-viewer/

Runs entirely in the browser. No server, nothing leaves your machine. Optionally install it as an app (Settings > App) to get its own window and offline use.

## Features

- **Live video** from any UVC capture card (MS2109 / MS2130 dongles, Cam Link, etc.), up to 4K30 / 1080p60
- **Live audio** from the card, with voice processing turned off (no echo cancellation, noise suppression or auto gain), volume, mute and a level meter
- **Audio delay**: hold the sound back (0 to 500 ms) when it arrives before the picture
- **Auto pairing**: picks the capture card over the built-in FaceTime camera and matches the card's own audio input (never falls back to the laptop mic)
- **Frame aspect**: Native, 16:9, 16:10, 4:3, 21:9, 1:1, 9:16, Fill window
- **Scale**: Fit (letterbox), Crop (fill), Stretch, 1:1 pixels (one source pixel per screen pixel, sharp edges)
- **Zoom and pan**: scroll or pinch to zoom towards the cursor, drag to pan, `0` to reset. Handy for reading small console text
- **Rotate**: 0°, 90°, 180°, 270° for portrait or upside-down sources (also applied to screenshots)
- **Screenshot**: full-resolution PNG download, or copy to clipboard. Full source frame or "as displayed" (with the chosen frame and scale)
- **Interval capture**: a screenshot every 2 s to 5 min, for watching a long boot or install (into its own folder with Save to a folder)
- **Recording**: MP4 (H.264/AAC) when the browser supports it, otherwise WebM. Selectable bitrate
- **Instant replay**: keeps the last 15 / 30 / 60 s ready; press `B` (or Save clip) to save it after something happens. Uses extra CPU while on
- **Save to a folder** (Chrome / Edge): recordings are written to disk as they record, so hour-long sessions don't fill up memory
- **Picture-in-picture**: keep the source in a small always-on-top window while you work in other apps (Chrome, Edge, Safari)
- **Fullscreen / hide controls** with auto-hiding toolbar, for a second monitor or projector
- **Stats for nerds**: live overlay with negotiated resolution/fps, frame timing and jitter, dropped frames, latency, audio format and levels, recording bitrate
- **No-signal warning**: tells you when the card is connected but there's no picture from the HDMI source (black or "No signal" screen, or frames stopped)
- **Hot-plug**: reconnects automatically when the card is unplugged and plugged back in
- **Install as an app** (Chrome, Edge, Safari): opens in its own window without browser tabs, and works offline
- Settings remembered per browser

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `S` | Screenshot (PNG download) |
| `Shift` + `S` | Screenshot to clipboard |
| `T` | Start / stop interval capture |
| `R` | Start / stop recording |
| `B` | Save instant replay clip |
| `F` | Fullscreen (or double-click the video) |
| `P` | Picture-in-picture |
| `M` | Mute / unmute monitor |
| `V` | Video off / on (audio only) |
| `A` | Next frame aspect |
| `C` | Next scale mode |
| `O` | Rotate 90° |
| `+` / `-` | Zoom in / out (or scroll / pinch; drag to pan) |
| `0` | Reset zoom |
| `I` | Stats for nerds |
| `H` | Hide / show controls |
| `?` | Settings and shortcuts |

## Development

Requires [Bun](https://bun.sh).

```sh
bun install
bun run dev          # dev server with hot reload (http://localhost:3000)
bun run typecheck
bun run build        # production build into dist/
bun run preview      # serve dist/ on http://localhost:4173
```

Camera access only works on a secure origin: `https://` or `http://localhost`. Opening `dist/index.html` straight from disk works in Chrome but not reliably elsewhere, so prefer `bun run preview` or the hosted version.

## Project layout

```
src/
  index.html            UI shell
public/                 manifest, icons and service worker (copied into dist/ by the build)
  styles.css
  main.ts               wiring: UI, keyboard, lifecycle
  lib/
    capture.ts          getUserMedia for the card's video and audio, error messages
    devices.ts          device listing, capture-card detection, audio pairing
    audio-monitor.ts    Web Audio playback, volume, level meter
    recorder.ts         MediaRecorder wrapper, format selection
    snapshot.ts         frame grabbing with aspect / scale / rotation
    nerd-stats.ts       frame timing and the stats-for-nerds panel
    settings.ts         options and persisted settings
scripts/
  build.ts              Bun.build with version injection
  preview.ts            static server for dist/
  release.ts            version bump + tag
  release-notes.ts      release notes from commits since the last tag
```

## Releases

Versions use calendar versioning, `YY.M.N`: two-digit year, month, and the release number within that month (starting at 0). For example `26.11.0`, then `26.11.1`, then `26.12.0` the next month. The month has no leading zero so the version stays valid semver.

```sh
bun run release              # next version for this month
bun run release 26.11.3      # or an explicit version
git push origin main v26.11.0
```

`bun run release` checks the tree is clean, runs typecheck and build, bumps `package.json`, commits and creates an annotated `vYY.M.N` tag. Pushing the tag runs `.github/workflows/release.yml`, which verifies the tag matches `package.json`, builds, generates release notes and publishes a GitHub Release with `capture-viewer-vYY.M.N.zip`. Tags with a suffix (for example `v26.12.0-beta.1`) are marked as pre-releases.

Release notes are generated by `scripts/release-notes.ts` from the commits since the previous release, grouped by [Conventional Commit](https://www.conventionalcommits.org) type (`feat:` → Features, `fix:` → Fixes, …). Bullet lines (`- …`) in a commit body become sub-items, so write commit messages the way you want the notes to read.

## Hosting

The app is deployed to GitHub Pages on every push to `main`. For a fork:

1. Repo **Settings > Pages > Source: GitHub Actions**.
2. Push to `main`. `.github/workflows/pages.yml` builds and deploys.

The build uses relative asset paths, so it works at `https://<user>.github.io/<repo>/` without extra config.

## Browser notes

- **Chrome / Edge / Arc / Brave** (recommended): best support, MP4 recording, clipboard screenshots.
- **Safari**: works, records MP4. Grant camera and microphone when asked.
- **Firefox**: works, records WebM only.
- macOS: if you denied access once, re-enable it in **System Settings > Privacy & Security > Camera / Microphone** for your browser.
- "The capture card is busy": close OBS, QuickTime or any other app or tab using it. Only one app can usually read a UVC device at a time.
- Measured FPS is shown in the status bar. USB 2 dongles (MS2109) usually top out at 1080p30.
- Long recordings: turn on **Settings > Recording > Save to a folder** (Chromium browsers) to write to disk as you record. Otherwise the recording is kept in memory until you stop, so for multi-hour sessions prefer a lower bitrate.

## Roadmap

- Multiple inputs side by side
- Network source (stream from a capture Pi via go2rtc / ustreamer) using the same viewer

## License

MIT
