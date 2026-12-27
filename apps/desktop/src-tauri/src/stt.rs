//! Streaming transcription of 16 kHz mono audio. Audio is held only until it
//! has been transcribed, and never written to disk.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use futures_util::{SinkExt, StreamExt};
use reqwest::multipart::{Form, Part};
use serde::{Deserialize, Serialize};
use tokio::sync::mpsc::Receiver;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::{self, Message};

use crate::audio::SourceName;
use crate::auth;
use crate::transcript::Transcript;

pub const SAMPLE_RATE: u32 = 16_000;

const WHISPER_URL: &str = "http://127.0.0.1:8080/inference";
const DEEPGRAM_URL: &str = "wss://api.deepgram.com/v1/listen?model=nova-3&encoding=linear16&sample_rate=16000&channels=1&interim_results=true&smart_format=true&endpointing=300";

const FRAME: usize = SAMPLE_RATE as usize / 50;
const VOICE_RMS: f32 = 0.01;
const PRE_ROLL_FRAMES: usize = 10;
const MIN_VOICED_FRAMES: usize = 10;
const PAUSE_FRAMES: usize = 30;
const MAX_SEGMENT: usize = SAMPLE_RATE as usize * 10;
const INTERIM_STEP: usize = SAMPLE_RATE as usize * 7 / 10;
const MAX_WAITING: usize = 3;

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Whisper,
    Deepgram,
    Mock,
}

/// What the window asks for. Blank values fall back to the environment.
#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub provider: Option<Provider>,
    pub whisper_url: Option<String>,
    pub deepgram_key: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Defaults {
    pub provider: Provider,
    pub whisper_url: String,
    pub has_deepgram_key: bool,
}

pub enum Engine {
    Whisper { url: String },
    Deepgram { url: String, key: String },
    Mock,
}

type Env<'a> = &'a dyn Fn(&str) -> Option<String>;

fn filled(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

pub fn defaults(env: Env) -> Defaults {
    let provider = match env("RIGOUR_STT").as_deref() {
        Some("deepgram") => Provider::Deepgram,
        Some("mock") => Provider::Mock,
        Some("whisper") => Provider::Whisper,
        // Test audio is a tone, which a real engine cannot transcribe.
        _ if env("RIGOUR_AUDIO").as_deref() == Some("mock") => Provider::Mock,
        _ => Provider::Whisper,
    };
    Defaults {
        provider,
        whisper_url: filled(env("RIGOUR_WHISPER_URL")).unwrap_or_else(|| WHISPER_URL.into()),
        has_deepgram_key: filled(env("DEEPGRAM_API_KEY")).is_some(),
    }
}

pub fn engine(settings: Settings, env: Env) -> Result<Engine, String> {
    let defaults = defaults(env);
    match settings.provider.unwrap_or(defaults.provider) {
        Provider::Mock => Ok(Engine::Mock),
        Provider::Whisper => {
            let url = filled(settings.whisper_url).unwrap_or(defaults.whisper_url);
            auth::secure_url(&url, "Whisper URL")?;
            Ok(Engine::Whisper { url })
        }
        Provider::Deepgram => {
            let key = filled(settings.deepgram_key)
                .or_else(|| filled(env("DEEPGRAM_API_KEY")))
                .ok_or("Enter a Deepgram API key.")?;
            Ok(Engine::Deepgram {
                url: DEEPGRAM_URL.into(),
                key,
            })
        }
    }
}

/// Where one source's words go, until the transcript is cleared.
pub struct Output {
    transcript: Arc<Mutex<Transcript>>,
    epoch: u64,
    source: SourceName,
}

impl Output {
    pub fn new(transcript: Arc<Mutex<Transcript>>, source: SourceName) -> Self {
        let epoch = transcript.lock().unwrap().epoch();
        Self {
            transcript,
            epoch,
            source,
        }
    }

    fn live(&self) -> bool {
        self.transcript.lock().unwrap().epoch() == self.epoch
    }

    fn push(&self, text: &str, is_final: bool) {
        let mut transcript = self.transcript.lock().unwrap();
        if transcript.epoch() == self.epoch {
            transcript.push(self.source, text, is_final, now_ms());
        }
    }

    fn fail(&self, error: impl Into<String>) {
        let mut transcript = self.transcript.lock().unwrap();
        if transcript.epoch() == self.epoch {
            transcript.fail(self.source, error.into());
        }
    }
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_millis() as u64)
}

/// Transcribes until the audio channel closes.
pub async fn run(engine: Engine, mut audio: Receiver<Vec<f32>>, output: Output) {
    match engine {
        Engine::Deepgram { url, key } => deepgram(&url, &key, &mut audio, &output).await,
        engine => segmented(engine, &mut audio, &output).await,
    }
}

/// Cuts audio into utterances at pauses.
#[derive(Default)]
struct Segmenter {
    buffer: Vec<f32>,
    rest: Vec<f32>,
    voiced: usize,
    quiet: usize,
    previewed: usize,
}

impl Segmenter {
    /// Returns the utterances these samples complete.
    fn push(&mut self, samples: &[f32]) -> Vec<Vec<f32>> {
        let mut done = Vec::new();
        self.rest.extend_from_slice(samples);
        let whole = self.rest.len() / FRAME * FRAME;
        let frames: Vec<f32> = self.rest.drain(..whole).collect();
        for frame in frames.chunks(FRAME) {
            let square: f32 = frame.iter().map(|sample| sample * sample).sum();
            let voice = (square / FRAME as f32).sqrt() > VOICE_RMS;
            self.buffer.extend_from_slice(frame);
            if voice {
                self.voiced += 1;
                self.quiet = 0;
            } else if self.voiced == 0 {
                let excess = self.buffer.len().saturating_sub(PRE_ROLL_FRAMES * FRAME);
                self.buffer.drain(..excess);
                continue;
            } else {
                self.quiet += 1;
            }
            if self.quiet >= PAUSE_FRAMES || self.buffer.len() >= MAX_SEGMENT {
                done.extend(self.finish());
            }
        }
        done
    }

    fn finish(&mut self) -> Option<Vec<f32>> {
        let audio = std::mem::take(&mut self.buffer);
        let spoken = self.voiced >= MIN_VOICED_FRAMES;
        (self.voiced, self.quiet, self.previewed) = (0, 0, 0);
        spoken.then_some(audio)
    }

    /// The utterance so far, once enough has been added since the last look.
    fn preview(&mut self) -> Option<&[f32]> {
        if self.voiced < MIN_VOICED_FRAMES || self.buffer.len() < self.previewed + INTERIM_STEP {
            return None;
        }
        self.previewed = self.buffer.len();
        Some(&self.buffer)
    }
}

async fn segmented(engine: Engine, audio: &mut Receiver<Vec<f32>>, output: &Output) {
    let mut segmenter = Segmenter::default();
    let mut waiting = VecDeque::new();
    let mut utterances = 0;
    loop {
        if waiting.is_empty() {
            match audio.recv().await {
                Some(samples) => waiting.extend(segmenter.push(&samples)),
                None => break,
            }
        }
        // Catch up with what arrived during the last transcription.
        while let Ok(samples) = audio.try_recv() {
            waiting.extend(segmenter.push(&samples));
        }
        while waiting.len() > MAX_WAITING {
            waiting.pop_front();
            output.fail("Transcription is falling behind, so some speech was skipped.");
        }
        if !output.live() {
            return;
        }
        if let Some(utterance) = waiting.pop_front() {
            report(&engine, &utterance, utterances, true, output).await;
            utterances += 1;
        } else if let Some(utterance) = segmenter.preview() {
            report(&engine, utterance, utterances, false, output).await;
        }
    }
    if let Some(utterance) = segmenter.finish() {
        if output.live() {
            report(&engine, &utterance, utterances, true, output).await;
        }
    }
}

async fn report(engine: &Engine, audio: &[f32], index: usize, is_final: bool, output: &Output) {
    let text = match engine {
        Engine::Whisper { url } => whisper(url, audio).await,
        _ => Ok(mock(output.source, audio, index, is_final)),
    };
    match text {
        Ok(text) => output.push(&text, is_final),
        Err(error) => output.fail(error),
    }
}

// Scripted lines, revealed at four words a second while being "spoken".
fn mock(source: SourceName, audio: &[f32], index: usize, is_final: bool) -> String {
    let lines: &[&str] = match source {
        SourceName::Microphone => &[
            "Let me walk you through the rollout plan.",
            "We can confirm that after the call.",
        ],
        SourceName::System => &[
            "Is our production deployment on PrivateLink?",
            "Does the integration support Okta SCIM?",
            "Could you also sync cases into Salesforce?",
        ],
    };
    let line = lines[index % lines.len()];
    if is_final {
        return line.into();
    }
    let words = (audio.len() * 4).div_ceil(SAMPLE_RATE as usize);
    line.split(' ').take(words).collect::<Vec<_>>().join(" ")
}

fn pcm(samples: &[f32]) -> Vec<u8> {
    samples
        .iter()
        .flat_map(|sample| ((sample.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes())
        .collect()
}

fn wav(samples: &[f32]) -> Vec<u8> {
    let data = pcm(samples);
    let mut file = Vec::with_capacity(44 + data.len());
    file.extend_from_slice(b"RIFF");
    file.extend_from_slice(&(36 + data.len() as u32).to_le_bytes());
    file.extend_from_slice(b"WAVEfmt ");
    file.extend_from_slice(&16u32.to_le_bytes());
    file.extend_from_slice(&1u16.to_le_bytes()); // PCM
    file.extend_from_slice(&1u16.to_le_bytes()); // mono
    file.extend_from_slice(&SAMPLE_RATE.to_le_bytes());
    file.extend_from_slice(&(SAMPLE_RATE * 2).to_le_bytes());
    file.extend_from_slice(&2u16.to_le_bytes());
    file.extend_from_slice(&16u16.to_le_bytes());
    file.extend_from_slice(b"data");
    file.extend_from_slice(&(data.len() as u32).to_le_bytes());
    file.extend(data);
    file
}

/// Drops Whisper's sound annotations, such as `[BLANK_AUDIO]` or `(music)`.
fn spoken(text: &str) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let annotation = (text.starts_with('[') && text.ends_with(']'))
        || (text.starts_with('(') && text.ends_with(')'));
    if annotation {
        String::new()
    } else {
        text
    }
}

/// One request to a whisper.cpp `whisper-server`.
async fn whisper(url: &str, audio: &[f32]) -> Result<String, String> {
    #[derive(Deserialize)]
    struct Body {
        text: String,
    }
    let failed = |_| format!("Could not transcribe with Whisper at {url}.");
    let file = Part::bytes(wav(audio))
        .file_name("speech.wav")
        .mime_str("audio/wav")
        .map_err(failed)?;
    let form = Form::new()
        .part("file", file)
        .text("response_format", "json");
    let body: Body = auth::client()?
        .post(url)
        .multipart(form)
        .send()
        .await
        .and_then(|response| response.error_for_status())
        .map_err(failed)?
        .json()
        .await
        .map_err(failed)?;
    Ok(spoken(&body.text))
}

enum Ended {
    Done,
    Rejected,
    Dropped,
}

/// Streams to Deepgram's live API, reconnecting if the connection drops.
async fn deepgram(url: &str, key: &str, audio: &mut Receiver<Vec<f32>>, output: &Output) {
    // Nothing is sent, or billed, for a source that did not start.
    let Some(mut first) = audio.recv().await else {
        return;
    };
    loop {
        match deepgram_session(url, key, first, audio, output).await {
            Ended::Done => return,
            Ended::Rejected => return output.fail("Deepgram rejected the API key."),
            Ended::Dropped => output.fail("Lost the connection to Deepgram. Retrying."),
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
        // Skip what piled up meanwhile, so the transcript stays live.
        while audio.try_recv().is_ok() {}
        first = match audio.recv().await {
            Some(samples) if output.live() => samples,
            _ => return,
        };
    }
}

async fn deepgram_session(
    url: &str,
    key: &str,
    first: Vec<f32>,
    audio: &mut Receiver<Vec<f32>>,
    output: &Output,
) -> Ended {
    let Ok(mut request) = url.into_client_request() else {
        return Ended::Dropped;
    };
    let Ok(token) = format!("Token {key}").parse() else {
        return Ended::Rejected;
    };
    request.headers_mut().insert("Authorization", token);
    let connection = tokio::time::timeout(
        Duration::from_secs(10),
        tokio_tungstenite::connect_async(request),
    );
    let socket = match connection.await {
        Ok(Ok((socket, _))) => socket,
        Ok(Err(tungstenite::Error::Http(response)))
            if matches!(response.status().as_u16(), 401 | 403) =>
        {
            return Ended::Rejected
        }
        _ => return Ended::Dropped,
    };
    let (mut send, mut receive) = socket.split();
    if send.send(Message::binary(pcm(&first))).await.is_err() {
        return Ended::Dropped;
    }
    let mut closing = false;
    loop {
        tokio::select! {
            samples = audio.recv(), if !closing => {
                let message = match samples {
                    Some(samples) if output.live() => Message::binary(pcm(&samples)),
                    _ => {
                        closing = true;
                        Message::text(r#"{"type":"CloseStream"}"#)
                    }
                };
                if send.send(message).await.is_err() {
                    break;
                }
            }
            message = receive.next() => match message {
                Some(Ok(Message::Text(text))) => heard(&text, output),
                Some(Ok(Message::Close(_))) | Some(Err(_)) | None => break,
                Some(Ok(_)) => {}
            },
            // Deepgram closes a silent connection after ten seconds.
            () = tokio::time::sleep(Duration::from_secs(5)) => {
                if closing || send.send(Message::text(r#"{"type":"KeepAlive"}"#)).await.is_err() {
                    break;
                }
            }
        }
    }
    if closing {
        Ended::Done
    } else {
        Ended::Dropped
    }
}

fn heard(message: &str, output: &Output) {
    let Ok(message) = serde_json::from_str::<serde_json::Value>(message) else {
        return;
    };
    if message["type"] != "Results" {
        return;
    }
    let text = message["channel"]["alternatives"][0]["transcript"]
        .as_str()
        .unwrap_or_default();
    let is_final = message["is_final"] == true;
    if is_final || !text.is_empty() {
        output.push(text, is_final);
    }
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    use tokio::sync::mpsc;

    use super::*;

    fn tone(seconds: f32) -> Vec<f32> {
        (0..(seconds * SAMPLE_RATE as f32) as usize)
            .map(|index| (index as f32 * 0.17).sin() * 0.25)
            .collect()
    }

    fn silence(seconds: f32) -> Vec<f32> {
        vec![0.0; (seconds * SAMPLE_RATE as f32) as usize]
    }

    fn output() -> (Arc<Mutex<Transcript>>, Output) {
        let transcript = Arc::new(Mutex::new(Transcript::default()));
        let output = Output::new(transcript.clone(), SourceName::System);
        (transcript, output)
    }

    fn lines(transcript: &Mutex<Transcript>) -> Vec<(String, bool)> {
        let view = transcript.lock().unwrap().view(now_ms());
        view.entries
            .into_iter()
            .map(|entry| (entry.text, entry.is_final))
            .collect()
    }

    async fn until(condition: impl Fn() -> bool) {
        for _ in 0..200 {
            if condition() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("condition not met");
    }

    #[test]
    fn segments_at_pauses_and_ignores_silence_and_clicks() {
        let mut segmenter = Segmenter::default();
        assert!(segmenter.push(&silence(2.0)).is_empty());
        assert!(segmenter.push(&tone(0.1)).is_empty());
        assert!(segmenter.push(&silence(1.0)).is_empty());
        assert!(segmenter.push(&tone(1.0)).is_empty());
        assert!(segmenter.preview().is_some());
        assert!(segmenter.preview().is_none());
        let done = segmenter.push(&silence(1.0));
        assert_eq!(done.len(), 1);
        // Pre-roll, speech, and the pause that ended it.
        assert_eq!(done[0].len(), (1.8 * SAMPLE_RATE as f32) as usize);
        assert_eq!(segmenter.push(&tone(25.0)).len(), 2);
        assert!(segmenter.finish().is_some());
    }

    #[tokio::test]
    async fn mock_shows_partial_text_then_the_line() {
        let (transcript, output) = output();
        let (send, receive) = mpsc::channel(8);
        let task = tokio::spawn(run(Engine::Mock, receive, output));
        send.send(tone(1.0)).await.unwrap();
        until(|| !lines(&transcript).is_empty()).await;
        assert_eq!(
            lines(&transcript),
            [("Is our production deployment".into(), false)]
        );
        send.send(silence(1.0)).await.unwrap();
        send.send(tone(1.0)).await.unwrap();
        drop(send);
        task.await.unwrap();
        assert_eq!(
            lines(&transcript),
            [
                ("Is our production deployment on PrivateLink?".into(), true),
                ("Does the integration support Okta SCIM?".into(), true),
            ]
        );
    }

    #[tokio::test]
    async fn clearing_the_transcript_stops_later_words() {
        let (transcript, output) = output();
        let (send, receive) = mpsc::channel(8);
        transcript.lock().unwrap().clear();
        send.send(tone(1.0)).await.unwrap();
        drop(send);
        run(Engine::Mock, receive, output).await;
        assert!(lines(&transcript).is_empty());
    }

    #[tokio::test]
    async fn sends_wav_to_whisper() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/inference", listener.local_addr().unwrap());
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut buffer = [0; 4096];
            while !request.ends_with(b"--\r\n") {
                let read = stream.read(&mut buffer).unwrap();
                assert!(read > 0);
                request.extend_from_slice(&buffer[..read]);
            }
            let body = r#"{"text":" Hello\n there. "}"#;
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}", body.len()).unwrap();
            request
        });
        assert_eq!(whisper(&url, &tone(0.5)).await.unwrap(), "Hello there.");
        let request = server.join().unwrap();
        let text = String::from_utf8_lossy(&request);
        assert!(text.starts_with("POST /inference "));
        assert!(text.contains("filename=\"speech.wav\""));
        assert!(text.contains("RIFF"));
        assert_eq!(spoken(" [BLANK_AUDIO] "), "");
    }

    #[tokio::test]
    async fn reports_an_unreachable_whisper() {
        let (transcript, output) = output();
        let (send, receive) = mpsc::channel(8);
        send.send(tone(1.0)).await.unwrap();
        drop(send);
        let url = "http://127.0.0.1:1/inference".into();
        run(Engine::Whisper { url }, receive, output).await;
        let view = transcript.lock().unwrap().view(0);
        assert!(view.errors[0].contains("Could not transcribe with Whisper"));
    }

    #[tokio::test]
    async fn streams_to_deepgram() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        let server = thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut authorization = String::new();
            let mut socket = tungstenite::accept_hdr(
                stream,
                |request: &tungstenite::handshake::server::Request, response| {
                    authorization = request.headers()["Authorization"].to_str().unwrap().into();
                    Ok(response)
                },
            )
            .unwrap();
            let results = |text: &str, is_final: bool| {
                Message::text(
                    serde_json::json!({
                        "type": "Results",
                        "is_final": is_final,
                        "channel": { "alternatives": [{ "transcript": text }] },
                    })
                    .to_string(),
                )
            };
            assert_eq!(socket.read().unwrap().len(), 3200);
            socket.send(results("Is our", false)).unwrap();
            socket.send(results("Is our prod private?", true)).unwrap();
            assert!(socket
                .read()
                .unwrap()
                .into_text()
                .unwrap()
                .contains("CloseStream"));
            socket.close(None).unwrap();
            while socket.read().is_ok() {}
            authorization
        });
        let (transcript, output) = output();
        let (send, receive) = mpsc::channel(8);
        let engine = Engine::Deepgram {
            url,
            key: "dg-key".into(),
        };
        let task = tokio::spawn(run(engine, receive, output));
        send.send(tone(0.1)).await.unwrap();
        until(|| lines(&transcript) == [("Is our prod private?".into(), true)]).await;
        drop(send);
        task.await.unwrap();
        assert_eq!(server.join().unwrap(), "Token dg-key");
    }

    #[test]
    fn defaults_to_local_whisper_and_requires_a_deepgram_key() {
        let none = |_: &str| None;
        assert!(matches!(
            engine(Settings::default(), &none),
            Ok(Engine::Whisper { url }) if url == WHISPER_URL
        ));
        let test_audio = |name: &str| (name == "RIGOUR_AUDIO").then(|| "mock".into());
        assert_eq!(defaults(&test_audio).provider, Provider::Mock);
        let deepgram = || Settings {
            provider: Some(Provider::Deepgram),
            ..Settings::default()
        };
        assert!(engine(deepgram(), &none).is_err());
        let keyed = |name: &str| (name == "DEEPGRAM_API_KEY").then(|| "k".into());
        assert!(matches!(
            engine(deepgram(), &keyed),
            Ok(Engine::Deepgram { key, .. }) if key == "k"
        ));
        let remote = Settings {
            whisper_url: Some("http://whisper.example/inference".into()),
            ..Settings::default()
        };
        assert!(engine(remote, &none).is_err());
    }
}
