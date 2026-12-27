mod audio;
mod auth;
mod calls;
mod stt;
mod transcript;

use std::sync::{Arc, Mutex};

use audio::{Capture, CaptureStatus};
use auth::Session;
use calls::{Call, Card};
use serde::Serialize;
use tauri::State;
use tokio::sync::mpsc;
use transcript::Transcript;

// About twenty seconds of audio from a real device.
const AUDIO_BACKLOG: usize = 2000;

#[derive(Default)]
struct App {
    // Held in memory only: quitting the app signs out.
    session: Mutex<Option<Session>>,
    capture: Mutex<Option<Capture>>,
    transcript: Arc<Mutex<Transcript>>,
    call: Mutex<Option<Call>>,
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
    Ok(session)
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
    *app.capture.lock().unwrap() = None;
    *app.call.lock().unwrap() = None;
    app.transcript.lock().unwrap().clear();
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
                tauri::async_runtime::spawn(stt::run(engine, receive, output));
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
    if let Some(call) = &current {
        app.transcript.lock().unwrap().bind(&call.id);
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

pub fn run() {
    tauri::Builder::default()
        .manage(App::default())
        .invoke_handler(tauri::generate_handler![
            login,
            session,
            logout,
            start_capture,
            stop_capture,
            capture_status,
            stt_defaults,
            transcript,
            active_call,
            context_cards,
            queue_ask
        ])
        .run(tauri::generate_context!())
        .expect("Rigour Live could not start");
}

#[cfg(test)]
mod tests {
    #[test]
    fn overlay_window_is_protected_and_floating() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let window = &config["app"]["windows"][0];
        assert_eq!(window["contentProtected"], true);
        assert_eq!(window["alwaysOnTop"], true);
    }
}
