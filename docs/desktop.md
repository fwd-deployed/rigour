# Rigour Live (desktop)

Rigour Live is a small always-on-top window for use during calls, built with [Tauri 2](https://tauri.app) in `apps/desktop`. It is macOS-first. It signs in to your workspace, finds the call you are on, transcribes your microphone and system audio as you talk, and shows context cards about what is said.

## Install (hosted download)

If a signed macOS disk image (`.dmg`) is available, download it from the repository's [GitHub Releases](https://github.com/fwd-deployed/rigour/releases) page (or your hosted Rigour workspace's download link). Otherwise, [build from source](#run-from-source) for development.

1. Open the downloaded `.dmg` and drag **Rigour Live** into **Applications**.
2. Optionally verify the checksum against `SHA256SUMS.txt` from the same release:

   ```sh
   shasum -a 256 -c SHA256SUMS.txt
   ```

3. Launch **Rigour Live** from Applications.

### Gatekeeper and notarization

When signing and notarization credentials are configured, the [Desktop workflow](../.github/workflows/desktop.yml) signs the release with an Apple **Developer ID Application** certificate (Hardened Runtime enabled), notarizes it with Apple's notary service (`xcrun notarytool`), and staples both the `.app` bundle and `.dmg` (`xcrun stapler`). Gatekeeper accepts a properly signed and notarized build without a quarantine bypass.

Unsigned local builds created with `npm run desktop:build` are for development only and are not notarized.

For release maintainers configuring signing in GitHub Actions, set these repository secrets:

- `APPLE_CERTIFICATE`: Base64-encoded `.p12` Developer ID Application certificate
- `APPLE_CERTIFICATE_PASSWORD`: Password for the `.p12` archive
- `APPLE_SIGNING_IDENTITY`: Full signing identity string (for example, `Developer ID Application: Example Inc (TEAMID)`)
- Either App Store Connect API credentials (`APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_P8` base64-encoded `.p8` key) or Apple ID credentials (`APPLE_ID`, `APPLE_PASSWORD` app-specific password, `APPLE_TEAM_ID`) for `xcrun notarytool`

When these secrets are not configured (such as on pull requests from forks), the workflow runs all Rust/UI checks and builds an unsigned `.app` bundle for CI verification.

## Run from source

You need macOS 14.6 or later, Node.js 24, a stable [Rust toolchain](https://rustup.rs) (1.85 or later), and the Xcode command line tools (`xcode-select --install`). Complete the [workspace setup](local-setup.md) first if you do not already have a workspace.

```sh
npm ci
npm run dev          # the workspace, in one terminal
npm run desktop:dev  # Rigour Live, in another
```

`npm run desktop:build` creates a local `.app` and `.dmg` under `apps/desktop/src-tauri/target/release/bundle`. Local builds are unsigned unless you export `APPLE_SIGNING_IDENTITY` and the notarization variables above.

### Signing in (Google, SSO, or password)

Enter your workspace URL (use HTTPS except for a loopback workspace such as `http://localhost:3000`):

- **Sign in with browser (Google / SSO)** _(recommended)_: Rigour Live opens your default browser. Use email and password, Google if configured, or enterprise SSO if your hosted distribution provides it. If you already have a browser session, you can skip the prompt. The app still needs direct access to the workspace API for the code exchange and subsequent requests.
- **Email and password**: Direct password login (`POST /api/auth/login`) remains available for self-hosted workspaces or accounts without SSO. Direct login does not follow proxy redirects; for a private deployment behind a proxy, use browser sign-in or a route the app can reach directly (such as a VPN).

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

Every 15 seconds the app asks the workspace (`GET /api/calendar/active`) for calendar events that matched an account and are running or start within 5 minutes. See [calendar sync](self-hosting.md#google-calendar) for how events are matched.

- A call you are invited to is selected automatically, with its account and use case. Other people's calls are listed under **Switch call** for you to pick.
- A call that runs over its end time stays selected while you are listening.
- When the selected call changes, the earlier call's transcript is discarded.

The app reads what the workspace has already synced. Sync the calendar before the call, or enable the brief schedule with live calendar sync. To try this with the [mock calendar](local-setup.md#mock-google-calendar), seed demo data, start the workspace with `CALENDAR_MOCK_LIVE_CALL=true`, select **Sync calendar** on Integrations, then pick the active mock call under **Switch call** in Rigour Live. Use the account you created at `/signup`; seed users cannot sign in.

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

## Quick question

Press **Cmd+Shift+Space** (**Ctrl+Shift+Space** off macOS), type a question and press Enter. The window comes to the front even when another app has focus; **Esc** closes the bar. `POST /api/live/query` answers through the Context Agent, scoped to the current call's account, or the whole workspace when no call is selected. The answer is cut to two sentences or about 240 characters, with up to three cited sources. It never drafts or writes anything.

Speed depends on the configured model. With local Ollama on a CPU-only machine an answer can take tens of seconds, too slow to use mid-call.

On Linux, window managers may open the bar but leave keyboard focus in the other app (KDE does), so click the window before typing. If another app already owns the shortcut, or your desktop (for example Wayland) doesn't allow global shortcuts, it works only while the Rigour Live window has focus.

## Call closeout

A call ends when you press **Stop listening**, or when the selected call changes. The app then sends everything said on it to `POST /api/live/closeouts`, and the workspace's configured model drafts a `Call` activity, Asks (with who they wait on), Follow-ups (with a due date, three days out if none was said) and Product Feedback. With `LLM_PROVIDER=mock`, fixed phrase rules stand in for the model.

Nothing reaches the account until you approve it under **Call Closeouts** (`/closeouts`) in Rigour. Each item is approved or dismissed once:

| Item             | Approving it adds                                      |
| ---------------- | ------------------------------------------------------ |
| Call activity    | a `Call` on the account timeline                       |
| Follow-up        | a `Follow-up` with its due date                        |
| Ask              | an open Ask, and a `Note` on the timeline linking it   |
| Product feedback | a `Product Feedback` Ask, and a `Note` on the timeline |

- Only calls matched to an account are written up. Stopping and starting again during one call produces two closeouts.
- A failed write-up stays in the app with **Retry closeout**. It is lost if you sign out or quit first.
- The app keeps up to about 250,000 characters of a call; beyond that the oldest lines are dropped.
- Other tools can trigger a closeout by posting `{ "key": "<uuid>", "accountId": "…", "title": "…", "lines": [{ "speaker": "them", "text": "…" }] }` (optionally `useCaseId`, and `endedAt` in milliseconds if the call ended earlier) with a session cookie. Repeating a `key` does not draft the call twice.
- For an existing transcript, use [Web Call Closeouts](web-call-closeouts.md). The same opt-in setting controls indexing of approved summaries from desktop and web.

## Screen sharing

The window sets Tauri's `contentProtected`, which is `NSWindowSharingNone` on macOS. **Do not assume this hides the window from your meeting app.** On macOS 15 and later, apps that capture the screen with ScreenCaptureKit can include it anyway. Before relying on it, share your screen in a test Zoom or Meet call and check what the other side sees.

## Audio and privacy

- Audio is captured only after you press **Start listening**, and stops on **Stop listening**, **Sign out** or quit.
- Audio is held in memory only until it is transcribed, and is never written to disk. It leaves this computer only if you choose Deepgram or point Whisper at another server.
- The transcript on screen covers the last 10 minutes. The whole call is also kept in memory until it is written up, and both are discarded on sign out or quit.
- When a call ends, its transcript is sent to the workspace and passed to the configured model. The workspace saves the drafts, which can quote what was said, not the transcript.
- While a call is selected, recent transcript lines are sent to the workspace for context cards. The workspace does not store them, but passes them to its configured model: if that is Anthropic or OpenAI, the text leaves your infrastructure. The text of a queued ask, including the line that raised it, is saved.
- macOS asks for microphone and system audio recording permission on first use. If a meter stays flat, check System Settings → Privacy & Security.
- If the default output device also has a microphone (some headsets), system audio is refused for it. Choose another output.
- The app uses the default devices at the time you press **Start listening**. Stop and start again after changing them.
- Tell participants when you are listening, and follow the recording laws that apply to your call.

## Sign-in

For browser sign-in (Google, Enterprise SSO, or password), the app opens `GET /api/auth/desktop/start` with an S256 PKCE `code_challenge` and `state`, receives a short-lived single-use authorization code via the `rigour://auth/callback` custom URL scheme, and exchanges it at `POST /api/auth/desktop/exchange` with `code_verifier`. Direct password sign-in calls `POST /api/auth/login`. After sign-in, the app calls `GET /api/auth/me`, `GET /api/calendar/active`, `POST /api/live/context`, `POST /api/live/query`, `POST /api/live/closeouts`, and `POST /api/asks`. The session cookie is kept in the app process, never in the webview or on disk, so quitting signs you out.

## Tests

```sh
npm test                       # includes the desktop UI and desktop PKCE server tests
npm run desktop:ui             # required once before the Rust checks
cd apps/desktop/src-tauri && cargo test
```

The **Desktop** workflow runs formatting, Clippy, and tests on Linux and macOS, builds the macOS app/DMG bundle, signs and notarizes release builds when Apple Developer ID secrets are configured, and attaches artifacts to published GitHub Releases.
