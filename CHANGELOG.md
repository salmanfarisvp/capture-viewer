# Changelog

All notable changes to Capture Viewer. Versions use calendar versioning (`YY.M.N`); see the README.

## 26.12.1 - 2026-12-28

### Fixed

- **Light theme**: text over the video is readable again. Stats for nerds, the recording and interval capture badges, the no-signal warning and the audio-only screen were using dark text on a dark background.

## 26.12.0 - 2026-12-09

### Added

- **Setup diagram** on the start and "waiting for capture card" screens: device → HDMI → capture card → USB → computer.
- **Audio only mode**: "No video (audio only)" under Source, or press `V`. Releases the camera, keeps the card's audio playing, and records audio-only files (`.m4a` / `.webm`).
- **Theme**: Auto, Dark or Light (Settings > Display). Auto follows your system. The video area stays dark in every theme.
- **Save to a folder** (Chrome / Edge): recordings are written to disk as they record, so long sessions don't fill up memory. The folder is remembered between visits.
- **No-signal warning**: tells you when the card is connected but there's no picture from the HDMI source (black or "No signal" screen, or frames stopped). Can be turned off in Settings > Display.
- **Picture-in-picture**: keep the video in a small always-on-top window while you work elsewhere (toolbar button or `P`). Not available in Firefox.
- **1:1 pixels** scale mode, plus **zoom and pan**: scroll or pinch to zoom towards the cursor (up to 16×), drag to pan, `+` / `-` / `0` on the keyboard. Small console text stays sharp.
- **Instant replay**: keep the last 15, 30 or 60 seconds ready and save them with **Save clip** or `B` (Settings > Recording). Uses extra CPU while on.
- **Audio delay** (0 to 500 ms) to line the sound up with the picture when it arrives early (Settings > Audio). Affects what you hear, not recordings.
- **Install as an app** (Chrome, Edge, Safari): opens in its own window and works offline (Settings > App).
- **Interval capture**: take a screenshot every 2 s to 5 min, for watching a long boot or install (Settings > Screenshot, or `T`). With Save to a folder on, frames go into their own subfolder.

### Changed

- **Settings** is now a fixed-size window with sections in a sidebar (Recording, Audio, Screenshot, Display, App, Shortcuts) instead of one long scrolling list. `?` opens Shortcuts directly.

### Fixed

- When the capture card is unplugged, the app now says "No capture card detected" and reconnects automatically when it's plugged back in, instead of showing a quality error or switching to the built-in camera.

## 26.11.0 - 2026-11-25

First release.

- Live video from any UVC capture card (up to 4K30 / 1080p60) with the card's own audio, voice processing turned off, volume, mute and a level meter.
- Automatically picks the capture card over the built-in camera and pairs it with the card's audio input.
- Frame aspect, scale and rotation controls.
- Screenshots (PNG download or clipboard) and recording (MP4 when supported, otherwise WebM) with selectable bitrate.
- Fullscreen and hide-controls mode for a second monitor or projector.
- Stats for nerds overlay (`I`).
- Hot-plug: reconnects when the card is unplugged and plugged back in.
