# Rigour Live (desktop)

Rigour Live is a small always-on-top window for use during calls, built with [Tauri 2](https://tauri.app) in `apps/desktop`. It is macOS-first. It signs in to your workspace, finds the call you are on, and transcribes your microphone and system audio as you talk. Context cards are not built yet.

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

`RIGOUR_AUDIO=mock npm run desktop:dev` replaces both devices with a generated tone, so no hardware or permissions are needed. The window says "test audio" while it is in use. Test audio also selects test transcription, which writes scripted lines in time with the tone. Set `RIGOUR_STT` to use a real provider instead.

### Linux

Linux is for development and CI only: the window is not hidden from screen capture, and system audio is not captured. On Ubuntu, install:

```sh
sudo apt-get install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libasound2-dev libxdo-dev libssl-dev build-essential
```

## Transcription

Lines appear while someone is still speaking (dimmed) and settle at the next pause. **You** is the microphone and **Them** is system audio.

### Local Whisper (default)

Audio stays on this computer. Run [whisper.cpp](https://github.com/ggml-org/whisper.cpp)'s server before you start listening:

```sh
brew install whisper-cpp
curl -LO https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin
whisper-server -m ggml-base.en.bin --port 8080
```

The app posts short WAV clips to `http://127.0.0.1:8080/inference`. You can change the URL in the window or with `RIGOUR_WHISPER_URL`; a server on another computer must use HTTPS. Any server that accepts a multipart `file` and returns `{"text": "..."}` works.

The app re-reads the sentence in progress about every 0.7 seconds, so delay depends on how fast Whisper runs. On a 4-vCPU Linux machine without a GPU, one request took about 1.2 s with `base.en` and 0.6 s with `tiny.en`. With `base.en`, text there can trail speech by nearly 2 s; use `tiny.en` if you need less than 1.5 s on similar hardware. Apple silicon has not been measured.

### Deepgram (your own key)

Choose **Deepgram** in the window and paste an API key, or start the app with `DEEPGRAM_API_KEY` set (`RIGOUR_STT=deepgram` makes it the default). Both audio streams are then sent to Deepgram while you listen, and Deepgram bills you for them. A typed key is kept in memory until you sign out or quit.

## Current call

Every 15 seconds the app asks the workspace (`GET /api/calendar/active`) for calendar events that matched an account and are running or start within 5 minutes. See [calendar sync](local-setup.md) for how events are matched.

- A call you are invited to is selected automatically, with its account and use case. Other people's calls are listed under **Switch call** for you to pick.
- A call that runs over its end time stays selected while you are listening.
- When the selected call changes, the earlier call's transcript is discarded.

The app reads what the workspace has already synced, so sync the calendar (or enable the brief schedule) before the call. To try this with the mock calendar, start the workspace with `CALENDAR_MOCK_LIVE_CALL=true`, sign in as an attendee such as `maya@rigour.example`, and sync.

## Screen sharing

The window sets Tauri's `contentProtected`, which is `NSWindowSharingNone` on macOS. **Do not assume this hides the window from your meeting app.** On macOS 15 and later, apps that capture the screen with ScreenCaptureKit can include it anyway. Before relying on it, share your screen in a test Zoom or Meet call and check what the other side sees.

## Audio and privacy

- Audio is captured only after you press **Start listening**, and stops on **Stop listening**, **Sign out** or quit.
- Audio is held in memory only until it is transcribed, and is never written to disk. It leaves this computer only if you choose Deepgram or point Whisper at another server.
- The transcript stays in the app's memory and is not sent to the workspace. It keeps the last 10 minutes and is discarded on sign out or quit.
- macOS asks for microphone and system audio recording permission on first use. If a meter stays flat, check System Settings → Privacy & Security.
- If the default output device also has a microphone (some headsets), system audio is refused for it. Choose another output.
- The app uses the default devices at the time you press **Start listening**. Stop and start again after changing them.
- Tell participants when you are listening, and follow the recording laws that apply to your call.

## Sign-in

The app calls `POST /api/auth/login` and `GET /api/auth/me`, the same endpoints as the web app, and `GET /api/calendar/active`. The session cookie is kept in the app process, never in the webview or on disk, so quitting signs you out.

## Tests

```sh
npm test                       # includes the desktop UI
npm run desktop:ui             # required once before the Rust checks
cd apps/desktop/src-tauri && cargo test
```

The **Desktop** workflow runs formatting, Clippy and tests on Linux and macOS, and builds the app bundle on macOS.
