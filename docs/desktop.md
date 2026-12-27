# Rigour Live (desktop)

Rigour Live is a small always-on-top window for use during calls, built with [Tauri 2](https://tauri.app) in `apps/desktop`. It is macOS-first. It signs in to your workspace, finds the call you are on, transcribes your microphone and system audio as you talk, and shows context cards about what is said.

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

## Context cards

While a call is selected, the app sends its latest transcript lines (up to 8 from the last 90 seconds) to `POST /api/live/context`, and the workspace returns cards from the call's account:

| Card        | Shown when the lines                                                           |
| ----------- | ------------------------------------------------------------------------------ |
| Deployment  | mention networking or an environment, or name a connector or region            |
| Compliance  | mention compliance or security (HIPAA, SOC 2, residency, encryption and so on) |
| Environment | share at least two words with the account's environment notes                  |
| Ask         | share at least two words with an open ask's title; Linear or GitHub is named   |
| Decision    | share at least two words with a Slack decision                                 |
| Scope       | name an integration, custom setup or go-live date that is not on record        |

A **Scope** card compares what was said with the use case (title, success criteria, promised integrations, compliance notes and target date), the account's deployments and its open asks. When the call has no matched use case, all of the account's use cases count. **Queue as Ask** saves it at once as an open P2 ask tagged `scope-creep`; review it in Rigour. Nothing else is written. Dismissed cards stay hidden until you sign out, and at most six cards are shown.

Matching happens twice:

- **Rules** run as words arrive and need no model. They only know a fixed list of integrations and settings ([`detect.ts`](../src/lib/live/detect.ts)).
- **The configured model** (local Ollama by default, see [local setup](local-setup.md)) reads each finished line to catch other wordings. It is slower and adds to the rules' cards. On a 4-vCPU machine without a GPU, `llama3.2` took 2 to 7 s. With `LLM_PROVIDER=mock`, only the rules run.

Cards are suggestions: both can miss things and raise false alarms. Status is what Rigour last synced from Linear or GitHub, and Slack decisions are those logged as **Slack Decision** activities or indexed messages that mention a decision.

## Screen sharing

The window sets Tauri's `contentProtected`, which is `NSWindowSharingNone` on macOS. **Do not assume this hides the window from your meeting app.** On macOS 15 and later, apps that capture the screen with ScreenCaptureKit can include it anyway. Before relying on it, share your screen in a test Zoom or Meet call and check what the other side sees.

## Audio and privacy

- Audio is captured only after you press **Start listening**, and stops on **Stop listening**, **Sign out** or quit.
- Audio is held in memory only until it is transcribed, and is never written to disk. It leaves this computer only if you choose Deepgram or point Whisper at another server.
- The transcript is kept in the app's memory for 10 minutes and discarded on sign out or quit.
- While a call is selected, recent transcript lines are sent to the workspace for context cards. The workspace does not store them, but passes them to its configured model: if that is Anthropic or OpenAI, the text leaves your infrastructure. The text of a queued ask, including the line that raised it, is saved.
- macOS asks for microphone and system audio recording permission on first use. If a meter stays flat, check System Settings → Privacy & Security.
- If the default output device also has a microphone (some headsets), system audio is refused for it. Choose another output.
- The app uses the default devices at the time you press **Start listening**. Stop and start again after changing them.
- Tell participants when you are listening, and follow the recording laws that apply to your call.

## Sign-in

The app calls `POST /api/auth/login` and `GET /api/auth/me`, the same endpoints as the web app, `GET /api/calendar/active`, `POST /api/live/context` and `POST /api/asks`. The session cookie is kept in the app process, never in the webview or on disk, so quitting signs you out.

## Tests

```sh
npm test                       # includes the desktop UI
npm run desktop:ui             # required once before the Rust checks
cd apps/desktop/src-tauri && cargo test
```

The **Desktop** workflow runs formatting, Clippy and tests on Linux and macOS, and builds the app bundle on macOS.
