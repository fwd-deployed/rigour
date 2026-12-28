mod audio;
mod auth;
mod calls;
mod stt;
mod transcript;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use audio::{Capture, CaptureStatus};
use auth::Session;
use calls::{Call, Card, PendingCloseout};
use serde::Serialize;
use tauri::async_runtime::JoinHandle;
use tauri::{Manager, State};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tokio::sync::mpsc;
use transcript::Transcript;

// About twenty seconds of audio from a real device.
const AUDIO_BACKLOG: usize = 2000;

#[derive(Default)]
struct App {
    // Held in memory only: quitting the app signs out.
    session: Mutex<Option<Session>>,
    pkce: Mutex<Option<auth::PkceFlow>>,
    capture: Mutex<Option<Capture>>,
    transcript: Arc<Mutex<Transcript>>,
    call: Mutex<Option<Call>>,
    // Transcription still running, which a write-up waits for.
    transcribing: Mutex<Vec<JoinHandle<()>>>,
    closeouts: Mutex<Vec<PendingCloseout>>,
    // Held while writing up, so that one call isn't sent twice at once.
    writing: tokio::sync::Mutex<()>,
}

/// Queues what was said on `call` to be written up.
fn end_call(app: &App, call: &Call) {
    let lines = app.transcript.lock().unwrap().take_record();
    if !lines.is_empty() {
        app.closeouts
            .lock()
            .unwrap()
            .push(PendingCloseout::new(call, stt::now_ms(), lines));
    }
}

#[tauri::command]
async fn login(
    app: State<'_, App>,
    server: String,
    email: String,
    password: String,
) -> Result<Session, String> {
    let session = auth::login(&server, &email, &password).await?;
    *app.session.lock().unwrap() = Some(session.clone());
    *app.pkce.lock().unwrap() = None;
    Ok(session)
}

#[tauri::command]
fn start_browser_login(app: State<'_, App>, server: String) -> Result<String, String> {
    let flow = auth::PkceFlow::start(&server)?;
    let url = flow.authorization_url()?;
    auth::open_browser(&url)?;
    *app.pkce.lock().unwrap() = Some(flow);
    Ok(url)
}

async fn finish_pkce_callback(app: &App, callback_url: &str) -> Result<Session, String> {
    let (flow, code) = {
        let mut guard = app.pkce.lock().unwrap();
        let code = {
            let pending = guard
                .as_ref()
                .ok_or_else(|| "Start browser sign-in from Rigour Live first.".to_owned())?;
            auth::parse_callback_url(callback_url, &pending.state)?
        };
        let flow = guard
            .take()
            .ok_or_else(|| "Start browser sign-in from Rigour Live first.".to_owned())?;
        (flow, code)
    };
    let session = auth::exchange_code(&flow, &code).await?;
    *app.session.lock().unwrap() = Some(session.clone());
    Ok(session)
}

#[tauri::command]
async fn complete_browser_login(
    app: State<'_, App>,
    callback_url: String,
) -> Result<Session, String> {
    finish_pkce_callback(&app, &callback_url).await
}

#[tauri::command]
async fn session(app: State<'_, App>) -> Result<Option<Session>, String> {
    let current = app.session.lock().unwrap().clone();
    let Some(current) = current else {
        return Ok(None);
    };
    if auth::check(&current).await? {
        return Ok(Some(current));
    }
    sign_out(&app);
    Ok(None)
}

#[tauri::command]
fn logout(app: State<'_, App>) {
    sign_out(&app);
}

fn sign_out(app: &App) {
    *app.session.lock().unwrap() = None;
    *app.pkce.lock().unwrap() = None;
    *app.capture.lock().unwrap() = None;
    *app.call.lock().unwrap() = None;
    app.transcript.lock().unwrap().clear();
    app.closeouts.lock().unwrap().clear();
}

fn status(capture: &Option<Capture>) -> CaptureStatus {
    capture
        .as_ref()
        .map(Capture::status)
        .unwrap_or_else(|| CaptureStatus::idle(audio::mock_enabled()))
}

// Async so that opening devices and permission prompts stay off the UI thread.
#[tauri::command]
async fn start_capture(
    app: State<'_, App>,
    settings: stt::Settings,
) -> Result<CaptureStatus, String> {
    if app.session.lock().unwrap().is_none() {
        return Err("Sign in to start listening.".into());
    }
    let mut capture = app.capture.lock().unwrap();
    if capture.is_none() {
        let env = |name: &str| std::env::var(name).ok();
        // Checked before any device opens.
        stt::engine(settings.clone(), &env)?;
        let started = Capture::start(audio::mock_enabled(), |source| {
            let (send, receive) = mpsc::channel(AUDIO_BACKLOG);
            let output = stt::Output::new(app.transcript.clone(), source);
            if let Ok(engine) = stt::engine(settings.clone(), &env) {
                let task = tauri::async_runtime::spawn(stt::run(engine, receive, output));
                app.transcribing.lock().unwrap().push(task);
            }
            send
        });
        if !started.status().running {
            return Ok(started.status());
        }
        *capture = Some(started);
    }
    Ok(status(&capture))
}

#[tauri::command]
fn stop_capture(app: State<'_, App>) -> CaptureStatus {
    let mut capture = app.capture.lock().unwrap();
    *capture = None;
    status(&capture)
}

#[tauri::command]
fn capture_status(app: State<'_, App>) -> CaptureStatus {
    status(&app.capture.lock().unwrap())
}

#[tauri::command]
fn stt_defaults() -> stt::Defaults {
    stt::defaults(&|name| std::env::var(name).ok())
}

#[tauri::command]
fn transcript(app: State<'_, App>) -> transcript::View {
    app.transcript.lock().unwrap().view(stt::now_ms())
}

#[derive(Serialize)]
struct CallState {
    calls: Vec<Call>,
    current: Option<Call>,
}

/// Looks up the current call and binds the transcript to it.
#[tauri::command]
async fn active_call(app: State<'_, App>, pick: Option<String>) -> Result<CallState, String> {
    let none = CallState {
        calls: Vec::new(),
        current: None,
    };
    let session = app.session.lock().unwrap().clone();
    let Some(session) = session else {
        return Ok(none);
    };
    let Some(calls) = auth::active_calls(&session).await? else {
        sign_out(&app);
        return Err("Your session ended. Sign in again.".into());
    };
    let listening = app.capture.lock().unwrap().is_some();
    // The user may have signed out while the workspace was answering.
    let signed_in = app.session.lock().unwrap();
    if signed_in.is_none() {
        return Ok(none);
    }
    let mut bound = app.call.lock().unwrap();
    let current = calls::choose(&calls, bound.as_ref(), pick.as_deref(), listening);
    if let Some(previous) = bound.as_ref() {
        if current.as_ref().is_none_or(|call| call.id != previous.id) {
            end_call(&app, previous);
        }
    }
    match &current {
        Some(call) => app.transcript.lock().unwrap().bind(&call.id),
        None => app.transcript.lock().unwrap().unbind(),
    }
    *bound = current.clone();
    Ok(CallState { calls, current })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CallCards {
    call_id: String,
    cards: Vec<Card>,
}

/// Cards for what was just said. The transcript is only sent for a bound call.
#[tauri::command]
async fn context_cards(app: State<'_, App>, model: bool) -> Result<Option<CallCards>, String> {
    let session = app.session.lock().unwrap().clone();
    let call = app.call.lock().unwrap().clone();
    let (Some(session), Some(call)) = (session, call) else {
        return Ok(None);
    };
    // Interim words change too often to be worth a model's time.
    let lines = app
        .transcript
        .lock()
        .unwrap()
        .recent_lines(model, stt::now_ms());
    if lines.is_empty() {
        return Ok(None);
    }
    let cards = auth::context_cards(&session, &call, &lines, model).await?;
    Ok(Some(CallCards {
        call_id: call.id,
        cards,
    }))
}

#[tauri::command]
async fn queue_ask(app: State<'_, App>, ask: serde_json::Value) -> Result<(), String> {
    let session = app.session.lock().unwrap().clone();
    let Some(session) = session else {
        return Err("Sign in to queue an ask.".into());
    };
    auth::create_ask(&session, &ask).await
}

#[tauri::command]
async fn quick_query(app: State<'_, App>, question: String) -> Result<serde_json::Value, String> {
    let session = app.session.lock().unwrap().clone();
    let Some(session) = session else {
        return Err("Sign in to ask.".into());
    };
    let account = app
        .call
        .lock()
        .unwrap()
        .as_ref()
        .map(|call| call.account.id.clone());
    auth::quick_query(&session, account.as_deref(), &question).await
}

#[derive(Serialize)]
struct Closeout {
    items: u64,
    /// Calls still waiting to be written up.
    left: usize,
}

/// Removes a saved write-up. A refused one goes to the back, so that it can't
/// hold up the calls behind it.
fn settle<T>(
    queue: &mut Vec<PendingCloseout>,
    key: &str,
    saved: Result<T, String>,
) -> Result<T, String> {
    if let Some(index) = queue.iter().position(|item| item.key == key) {
        let item = queue.remove(index);
        if saved.is_err() {
            queue.push(item);
        }
    }
    saved
}

/// Writes up one finished call. A failure keeps it for another try.
#[tauri::command]
async fn close_out(app: State<'_, App>) -> Result<Option<Closeout>, String> {
    let _writing = app.writing.lock().await;
    let stopped = app.capture.lock().unwrap().is_none();
    if stopped {
        // The last words are still being transcribed.
        let tasks = std::mem::take(&mut *app.transcribing.lock().unwrap());
        for task in tasks {
            let _ = tokio::time::timeout(Duration::from_secs(15), task).await;
        }
        let call = app.call.lock().unwrap().clone();
        // Unless listening started again meanwhile.
        if let Some(call) = call.filter(|_| app.capture.lock().unwrap().is_none()) {
            end_call(&app, &call);
        }
    }
    let session = app.session.lock().unwrap().clone();
    let pending = app.closeouts.lock().unwrap().first().cloned();
    let (Some(session), Some(pending)) = (session, pending) else {
        return Ok(None);
    };
    let saved = auth::close_out(&session, &pending).await;
    let mut closeouts = app.closeouts.lock().unwrap();
    let saved = settle(&mut closeouts, &pending.key, saved)?;
    Ok(Some(Closeout {
        items: saved["items"].as_u64().unwrap_or(0),
        left: closeouts.len(),
    }))
}

// Cmd+Shift+Space on macOS, Ctrl+Shift+Space elsewhere.
fn query_shortcut() -> Shortcut {
    let primary = if cfg!(target_os = "macos") {
        Modifiers::SUPER
    } else {
        Modifiers::CONTROL
    };
    Shortcut::new(Some(primary | Modifiers::SHIFT), Code::Space)
}

pub fn run() {
    tauri::Builder::default()
        .manage(App::default())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.unminimize();
                        let _ = window.show();
                        let _ = window.set_focus();
                        let _ = window.eval("window.dispatchEvent(new Event('rigour-query'))");
                    }
                })
                .build(),
        )
        .setup(|app| {
            // Another app may own the shortcut; it still works inside the window.
            if let Err(error) = app.global_shortcut().register(query_shortcut()) {
                eprintln!("Could not register the query shortcut: {error}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            login,
            start_browser_login,
            complete_browser_login,
            session,
            logout,
            start_capture,
            stop_capture,
            capture_status,
            stt_defaults,
            transcript,
            active_call,
            context_cards,
            queue_ask,
            quick_query,
            close_out
        ])
        .build(tauri::generate_context!())
        .expect("Rigour Live could not start")
        .run(|app_handle, event| {
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = event {
                for url in urls {
                    let raw = url.to_string();
                    if !raw.starts_with("rigour://auth/callback") {
                        continue;
                    }
                    let handle = app_handle.clone();
                    tauri::async_runtime::spawn(async move {
                        let result = {
                            let state = handle.state::<App>();
                            finish_pkce_callback(&state, &raw).await
                        };
                        if let Some(window) = handle.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            let _ = window.set_focus();
                            match result {
                                Ok(_) => {
                                    let _ = window.eval(
                                        "window.dispatchEvent(new Event('rigour-auth-changed'))",
                                    );
                                }
                                Err(message) => {
                                    if let Ok(detail) = serde_json::to_string(&message) {
                                        let _ = window.eval(&format!(
                                            "window.dispatchEvent(new CustomEvent('rigour-auth-error', {{ detail: {detail} }}))"
                                        ));
                                    }
                                }
                            }
                        }
                    });
                    break;
                }
            }
            #[cfg(not(any(target_os = "macos", target_os = "ios")))]
            let _ = (app_handle, event);
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_refused_write_up_does_not_hold_up_the_rest() {
        let pending = |key: &str| PendingCloseout {
            key: key.into(),
            account_id: "account".into(),
            use_case_id: None,
            title: "Call".into(),
            ended_at: 0,
            lines: Vec::new(),
        };
        let mut queue = vec![pending("one"), pending("two")];
        assert!(settle::<()>(&mut queue, "one", Err("Gone.".into())).is_err());
        assert_eq!(queue[0].key, "two");
        assert!(settle(&mut queue, "two", Ok(())).is_ok());
        assert_eq!((queue.len(), queue[0].key.as_str()), (1, "one"));
    }

    #[test]
    fn overlay_window_is_protected_and_floating() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let window = &config["app"]["windows"][0];
        assert_eq!(window["contentProtected"], true);
        assert_eq!(window["alwaysOnTop"], true);
    }

    #[test]
    fn info_plist_registers_rigour_url_scheme() {
        let plist = include_str!("../Info.plist");
        assert!(plist.contains("<key>CFBundleURLTypes</key>"));
        assert!(plist.contains("<string>rigour</string>"));
    }

    #[tokio::test]
    async fn unverified_callback_preserves_pending_pkce_flow() {
        let app = App::default();
        let flow = auth::PkceFlow::start("http://localhost:3000").unwrap();
        let expected_state = flow.state.clone();
        *app.pkce.lock().unwrap() = Some(flow);

        let Err(err) =
            finish_pkce_callback(&app, "rigour://auth/callback?code=abc&state=wrong-state").await
        else {
            panic!("expected state mismatch error");
        };
        assert!(err.contains("did not match"));
        let remaining = app.pkce.lock().unwrap();
        assert_eq!(
            remaining.as_ref().map(|f| f.state.as_str()),
            Some(expected_state.as_str())
        );
    }
}
