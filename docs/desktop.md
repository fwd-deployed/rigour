# Rigour Live (desktop)

Rigour Live is a small always-on-top window for use during calls, built with [Tauri 2](https://tauri.app) in `apps/desktop`. It is macOS-first. It signs in to your workspace and meters your microphone and system audio. Transcription and context cards are not built yet.

## Run it

You need Node 24, a stable [Rust toolchain](https://rustup.rs) (1.85 or later), and the Xcode command line tools on macOS (`xcode-select --install`). Capturing system audio needs macOS 14.6 or later.

```sh
npm ci
npm run dev          # the workspace, in one terminal
npm run desktop:dev  # Rigour Live, in another
```

Sign in with your workspace URL, email and password. The URL must use HTTPS unless the workspace runs on this computer.

`npm run desktop:build` creates an unsigned `.app` and `.dmg` under `apps/desktop/src-tauri/target/release/bundle`. Signing and notarisation are not set up.

### Test audio

`RIGOUR_AUDIO=mock npm run desktop:dev` replaces both devices with a generated tone, so no hardware or permissions are needed. The window says "test audio" while it is in use.

### Linux

Linux is for development and CI only: the window is not hidden from screen capture, and system audio is not captured. On Ubuntu, install:

```sh
sudo apt-get install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libasound2-dev libxdo-dev libssl-dev build-essential
```

## Screen sharing

The window sets Tauri's `contentProtected`, which is `NSWindowSharingNone` on macOS. **Do not assume this hides the window from your meeting app.** On macOS 15 and later, apps that capture the screen with ScreenCaptureKit can include it anyway. Before relying on it, share your screen in a test Zoom or Meet call and check what the other side sees.

## Audio and privacy

- Audio is captured only after you press **Start listening**, and stops on **Stop listening**, **Sign out** or quit.
- Each block of samples is reduced to a loudness level and discarded. Audio is not buffered, written to disk, or sent anywhere.
- macOS asks for microphone and system audio recording permission on first use. If a meter stays flat, check System Settings → Privacy & Security.
- If the default output device also has a microphone (some headsets), system audio is refused for it. Choose another output.
- The app uses the default devices at the time you press **Start listening**. Stop and start again after changing them.
- Tell participants when you are listening, and follow the recording laws that apply to your call.

## Sign-in

The app calls `POST /api/auth/login` and `GET /api/auth/me`, the same endpoints as the web app. The session cookie is kept in the app process, never in the webview or on disk, so quitting signs you out.

## Tests

```sh
npm test                       # includes the desktop UI
npm run desktop:ui             # required once before the Rust checks
cd apps/desktop/src-tauri && cargo test
```

The **Desktop** workflow runs formatting, Clippy and tests on Linux and macOS, and builds the app bundle on macOS.
