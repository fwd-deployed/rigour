use std::process::Command;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use reqwest::{header, redirect, Client, Response, StatusCode, Url};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::calls::{Call, Card, PendingCloseout};

const COOKIE: &str = "rigour_session=";
pub const CALLBACK_SCHEME: &str = "rigour";
pub const CALLBACK_HOST: &str = "auth";
pub const CALLBACK_PATH: &str = "/callback";
const PKCE_TTL: Duration = Duration::from_secs(10 * 60);

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct User {
    pub id: String,
    pub email: String,
    pub name: String,
}

#[derive(Clone, Serialize)]
pub struct Session {
    pub server: String,
    pub user: User,
    // Never leaves the Rust process.
    #[serde(skip)]
    token: String,
}

#[derive(Deserialize)]
struct Body {
    user: Option<User>,
    error: Option<String>,
}

/// Parses an address. Plain HTTP is only accepted for this machine.
pub fn secure_url(address: &str, what: &str) -> Result<Url, String> {
    let url = Url::parse(address.trim()).map_err(|_| format!("Enter a valid {what}."))?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return Err(format!("The {what} must use https."));
    }
    Ok(url)
}

fn origin(server: &str) -> Result<String, String> {
    let url = secure_url(server, "workspace URL")?;
    Ok(url.origin().ascii_serialization())
}

pub fn client() -> Result<Client, String> {
    Client::builder()
        // A redirect could carry the password or session elsewhere.
        .redirect(redirect::Policy::none())
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| "Could not set up the connection.".into())
}

fn unreachable(_: reqwest::Error) -> String {
    "Could not reach the workspace.".into()
}

fn session_token(response: &Response) -> Option<String> {
    response
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok()?.strip_prefix(COOKIE))
        .filter_map(|rest| rest.split(';').next())
        .find(|token| !token.is_empty())
        .map(str::to_owned)
}

async fn session_from_response(server: String, response: Response) -> Result<Session, String> {
    let token = session_token(&response);
    let success = response.status().is_success();
    let body: Option<Body> = response.json().await.ok();
    match (success, token, body) {
        (
            true,
            Some(token),
            Some(Body {
                user: Some(user), ..
            }),
        ) => Ok(Session {
            server,
            user,
            token,
        }),
        (
            false,
            _,
            Some(Body {
                error: Some(error), ..
            }),
        ) => Err(error),
        _ => Err("That address did not answer like a Rigour workspace.".into()),
    }
}

pub async fn login(server: &str, email: &str, password: &str) -> Result<Session, String> {
    let server = origin(server)?;
    let response = client()?
        .post(format!("{server}/api/auth/login"))
        .json(&serde_json::json!({ "email": email, "password": password }))
        .send()
        .await
        .map_err(unreachable)?;
    session_from_response(server, response).await
}

#[derive(Clone, Debug)]
pub struct PkceFlow {
    pub server: String,
    pub code_verifier: String,
    pub code_challenge: String,
    pub state: String,
    created_at: Instant,
}

fn random_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| "Could not generate a secure sign-in token.")?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

/// RFC 7636 S256 code challenge: BASE64URL-ENCODE(SHA256(ASCII(code_verifier))).
pub fn code_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&a, &b) in left.iter().zip(right.iter()) {
        diff |= a ^ b;
    }
    diff == 0
}

impl PkceFlow {
    pub fn start(server: &str) -> Result<Self, String> {
        let server = origin(server)?;
        let code_verifier = random_token()?;
        let code_challenge = code_challenge(&code_verifier);
        let state = random_token()?;
        Ok(Self {
            server,
            code_verifier,
            code_challenge,
            state,
            created_at: Instant::now(),
        })
    }

    pub fn authorization_url(&self) -> Result<String, String> {
        let mut url = Url::parse(&format!("{}/api/auth/desktop/start", self.server))
            .map_err(|_| "Enter a valid workspace URL.")?;
        url.query_pairs_mut()
            .append_pair("code_challenge", &self.code_challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("state", &self.state);
        Ok(url.into())
    }

    pub fn is_expired(&self) -> bool {
        self.created_at.elapsed() > PKCE_TTL
    }
}

/// Validates a `rigour://auth/callback?code=...&state=...` deep link and returns the auth code.
pub fn parse_callback_url(raw: &str, expected_state: &str) -> Result<String, String> {
    let url = Url::parse(raw.trim()).map_err(|_| "Invalid sign-in callback URL.")?;
    if url.scheme() != CALLBACK_SCHEME
        || url.host_str() != Some(CALLBACK_HOST)
        || url.path() != CALLBACK_PATH
    {
        return Err("Unexpected sign-in callback URL.".into());
    }
    let mut code = None;
    let mut state = None;
    let mut error = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "code" if !value.is_empty() => code = Some(value.into_owned()),
            "state" if !value.is_empty() => state = Some(value.into_owned()),
            "error" if !value.is_empty() => error = Some(value.into_owned()),
            _ => {}
        }
    }
    if let Some(err) = error {
        return Err(format!("Browser sign-in failed: {err}."));
    }
    let Some(state) = state else {
        return Err("Sign-in callback was missing its state.".into());
    };
    if !constant_time_eq(state.as_bytes(), expected_state.as_bytes()) {
        return Err("Sign-in callback did not match this sign-in attempt.".into());
    }
    code.ok_or_else(|| "Sign-in callback was missing its authorization code.".into())
}

/// Exchanges a one-time PKCE authorization code for a Rigour session cookie.
pub async fn exchange_code(flow: &PkceFlow, code: &str) -> Result<Session, String> {
    if flow.is_expired() {
        return Err("Browser sign-in expired. Start again from Rigour Live.".into());
    }
    if code.trim().is_empty() {
        return Err("Sign-in callback was missing its authorization code.".into());
    }
    let response = client()?
        .post(format!("{}/api/auth/desktop/exchange", flow.server))
        .json(&serde_json::json!({
            "code": code.trim(),
            "code_verifier": flow.code_verifier,
        }))
        .send()
        .await
        .map_err(unreachable)?;
    session_from_response(flow.server.clone(), response).await
}

/// Opens a validated workspace sign-in URL in the system default browser.
pub fn open_browser(url: &str) -> Result<(), String> {
    let parsed = secure_url(url, "sign-in URL")?;
    let target = parsed.as_str();
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(target).spawn();
    #[cfg(target_os = "linux")]
    let status = Command::new("xdg-open").arg(target).spawn();
    #[cfg(target_os = "windows")]
    let status = Command::new("cmd")
        .args(["/C", "start", "", target])
        .spawn();
    status
        .map(|_| ())
        .map_err(|_| "Could not open the system browser for sign-in.".into())
}

/// False once the workspace no longer accepts the session.
pub async fn check(session: &Session) -> Result<bool, String> {
    let response = client()?
        .get(format!("{}/api/auth/me", session.server))
        .header(header::COOKIE, format!("{COOKIE}{}", session.token))
        .send()
        .await
        .map_err(unreachable)?;
    match response.status() {
        StatusCode::UNAUTHORIZED => Ok(false),
        status if status.is_success() => Ok(true),
        _ => Err("The workspace could not check the session.".into()),
    }
}

/// The workspace's current calls, or `None` once the session is rejected.
pub async fn active_calls(session: &Session) -> Result<Option<Vec<Call>>, String> {
    #[derive(Deserialize)]
    struct Calls {
        calls: Vec<Call>,
    }
    let failed = || "The workspace could not look up the current call.".to_owned();
    let response = client()?
        .get(format!("{}/api/calendar/active", session.server))
        .header(header::COOKIE, format!("{COOKIE}{}", session.token))
        .send()
        .await
        .map_err(unreachable)?;
    if response.status() == StatusCode::UNAUTHORIZED {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(failed());
    }
    let body: Calls = response.json().await.map_err(|_| failed())?;
    Ok(Some(body.calls))
}

/// Context cards for what was just said on a call.
pub async fn context_cards(
    session: &Session,
    call: &Call,
    lines: &[String],
    model: bool,
) -> Result<Vec<Card>, String> {
    #[derive(Deserialize)]
    struct Cards {
        cards: Vec<Card>,
    }
    let failed = || "The workspace could not look up context.".to_owned();
    // A local model can take far longer than the rules.
    let wait = Duration::from_secs(if model { 90 } else { 15 });
    let response = client()?
        .post(format!("{}/api/live/context", session.server))
        .timeout(wait)
        .header(header::COOKIE, format!("{COOKIE}{}", session.token))
        .json(&serde_json::json!({
            "accountId": call.account.id,
            "useCaseId": call.use_case.as_ref().map(|item| &item.id),
            "lines": lines,
            "model": model,
        }))
        .send()
        .await
        .map_err(unreachable)?;
    if !response.status().is_success() {
        return Err(failed());
    }
    let body: Cards = response.json().await.map_err(|_| failed())?;
    Ok(body.cards)
}

/// Saves a scope warning's ask to the workspace.
pub async fn create_ask(session: &Session, ask: &serde_json::Value) -> Result<(), String> {
    let response = client()?
        .post(format!("{}/api/asks", session.server))
        .header(header::COOKIE, format!("{COOKIE}{}", session.token))
        .json(ask)
        .send()
        .await
        .map_err(unreachable)?;
    if response.status().is_success() {
        return Ok(());
    }
    let body: Option<Body> = response.json().await.ok();
    Err(body
        .and_then(|body| body.error)
        .unwrap_or_else(|| "The workspace could not save the ask.".into()))
}

/// A short cited answer about an account, or the whole workspace.
pub async fn quick_query(
    session: &Session,
    account: Option<&str>,
    question: &str,
) -> Result<serde_json::Value, String> {
    post(
        session,
        "/api/live/query",
        &serde_json::json!({ "accountId": account, "question": question }),
        Duration::from_secs(200),
    )
    .await
}

/// Drafts a finished call's write-up for review in the workspace.
pub async fn close_out(
    session: &Session,
    pending: &PendingCloseout,
) -> Result<serde_json::Value, String> {
    // A long call takes a local model several passes.
    post(
        session,
        "/api/live/closeouts",
        &serde_json::to_value(pending).map_err(|_| "Could not send the call.")?,
        Duration::from_secs(20 * 60),
    )
    .await
}

async fn post(
    session: &Session,
    path: &str,
    body: &serde_json::Value,
    wait: Duration,
) -> Result<serde_json::Value, String> {
    let response = client()?
        .post(format!("{}{path}", session.server))
        .timeout(wait)
        .header(header::COOKIE, format!("{COOKIE}{}", session.token))
        .json(body)
        .send()
        .await
        .map_err(unreachable)?;
    let success = response.status().is_success();
    let body: Option<serde_json::Value> = response.json().await.ok();
    match (success, body) {
        (true, Some(body)) => Ok(body),
        (_, body) => Err(body
            .as_ref()
            .and_then(|body| body["error"].as_str())
            .unwrap_or("The workspace could not answer.")
            .into()),
    }
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    use super::*;

    // Answers one request per response, returning what it received.
    fn serve(responses: Vec<&'static str>) -> (String, thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let handle = thread::spawn(move || {
            responses
                .into_iter()
                .map(|response| {
                    let (mut stream, _) = listener.accept().unwrap();
                    let mut buffer = [0; 4096];
                    let read = stream.read(&mut buffer).unwrap();
                    stream.write_all(response.as_bytes()).unwrap();
                    String::from_utf8_lossy(&buffer[..read]).into_owned()
                })
                .collect()
        });
        (url, handle)
    }

    const OK: &str = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nSet-Cookie: rigour_session=abc.def; Path=/; HttpOnly\r\nConnection: close\r\nContent-Length: 57\r\n\r\n{\"user\":{\"id\":\"1\",\"email\":\"a@b.test\",\"name\":\"Ada Byron\"}}";
    const DENIED: &str = "HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: 17\r\n\r\n{\"error\":\"Nope.\"}";

    #[tokio::test]
    async fn signs_in_and_checks_the_session_cookie() {
        let (url, requests) = serve(vec![OK, OK, DENIED]);
        let session = login(&format!("{url}/login"), "a@b.test", "secret")
            .await
            .unwrap();
        assert_eq!(session.user.name, "Ada Byron");
        assert!(!serde_json::to_string(&session).unwrap().contains("abc.def"));
        assert!(check(&session).await.unwrap());
        assert!(!check(&session).await.unwrap());
        let requests = requests.join().unwrap();
        assert!(requests[0].starts_with("POST /api/auth/login "));
        assert!(requests[1].contains("cookie: rigour_session=abc.def"));
    }

    #[tokio::test]
    async fn reports_the_workspace_error() {
        let (url, requests) = serve(vec![DENIED]);
        let error = login(&url, "a@b.test", "wrong").await.err().unwrap();
        assert_eq!(error, "Nope.");
        requests.join().unwrap();
    }

    #[tokio::test]
    async fn reads_the_current_calls() {
        const CALLS: &str = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{\"calls\":[{\"id\":\"e\",\"title\":\"Review\",\"startsAt\":\"2026-01-01T10:00:00.000Z\",\"endsAt\":\"2026-01-01T11:00:00.000Z\",\"attending\":true,\"account\":{\"id\":\"a\",\"name\":\"Northstar\"},\"useCase\":null}]}";
        let (url, requests) = serve(vec![OK, CALLS, DENIED]);
        let session = login(&url, "a@b.test", "secret").await.unwrap();
        let calls = active_calls(&session).await.unwrap().unwrap();
        assert_eq!(calls[0].account.name, "Northstar");
        assert!(active_calls(&session).await.unwrap().is_none());
        let requests = requests.join().unwrap();
        assert!(requests[1].starts_with("GET /api/calendar/active "));
        assert!(requests[1].contains("cookie: rigour_session=abc.def"));
    }

    #[test]
    fn requires_https_away_from_this_machine() {
        assert_eq!(
            origin("https://rigour.test/app").unwrap(),
            "https://rigour.test"
        );
        assert_eq!(
            origin("http://localhost:3000").unwrap(),
            "http://localhost:3000"
        );
        assert!(origin("http://rigour.test").is_err());
        assert!(origin("file:///etc").is_err());
        assert!(origin("nonsense").is_err());
    }

    #[test]
    fn pkce_code_challenge_matches_rfc7636_test_vector() {
        // RFC 7636 Appendix B test vector.
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(
            code_challenge(verifier),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn starts_pkce_flow_and_builds_authorization_url() {
        let flow = PkceFlow::start("https://rigour.test/login").unwrap();
        assert_eq!(flow.server, "https://rigour.test");
        assert_eq!(flow.code_verifier.len(), 43);
        assert_eq!(flow.code_challenge.len(), 43);
        assert_eq!(flow.state.len(), 43);
        assert_eq!(code_challenge(&flow.code_verifier), flow.code_challenge);
        assert!(!flow.is_expired());

        let url = Url::parse(&flow.authorization_url().unwrap()).unwrap();
        assert_eq!(url.origin().ascii_serialization(), "https://rigour.test");
        assert_eq!(url.path(), "/api/auth/desktop/start");
        let params: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
        assert_eq!(params.get("code_challenge"), Some(&flow.code_challenge));
        assert_eq!(
            params.get("code_challenge_method").map(String::as_str),
            Some("S256")
        );
        assert_eq!(params.get("state"), Some(&flow.state));

        assert!(PkceFlow::start("http://rigour.test").is_err());
        assert!(PkceFlow::start("http://localhost:3000").is_ok());
    }

    #[test]
    fn parses_rigour_callback_url_and_validates_state() {
        let state = "state-token-1234567890";
        let code = parse_callback_url(
            "rigour://auth/callback?code=auth-code-xyz&state=state-token-1234567890",
            state,
        )
        .unwrap();
        assert_eq!(code, "auth-code-xyz");

        assert!(parse_callback_url(
            "https://auth/callback?code=auth-code-xyz&state=state-token-1234567890",
            state
        )
        .is_err());
        assert!(parse_callback_url(
            "rigour://other/callback?code=auth-code-xyz&state=state-token-1234567890",
            state
        )
        .is_err());
        assert!(parse_callback_url(
            "rigour://auth/callback?code=auth-code-xyz&state=wrong-state",
            state
        )
        .is_err());
        assert!(
            parse_callback_url("rigour://auth/callback?state=state-token-1234567890", state)
                .is_err()
        );
        assert!(parse_callback_url(
            "rigour://auth/callback?error=access_denied&state=state-token-1234567890",
            state
        )
        .is_err());
    }

    #[tokio::test]
    async fn exchanges_pkce_code_for_session_cookie() {
        let (url, requests) = serve(vec![OK, OK]);
        let flow = PkceFlow::start(&url).unwrap();
        let callback = format!(
            "rigour://auth/callback?code=one-time-code&state={}",
            flow.state
        );
        let code = parse_callback_url(&callback, &flow.state).unwrap();
        let session = exchange_code(&flow, &code).await.unwrap();

        assert_eq!(session.user.name, "Ada Byron");
        assert!(!serde_json::to_string(&session).unwrap().contains("abc.def"));
        assert!(check(&session).await.unwrap());

        let requests = requests.join().unwrap();
        assert!(requests[0].starts_with("POST /api/auth/desktop/exchange "));
        assert!(requests[0].contains("\"code\":\"one-time-code\""));
        assert!(requests[0].contains(&format!("\"code_verifier\":\"{}\"", flow.code_verifier)));
        assert!(requests[1].contains("cookie: rigour_session=abc.def"));
    }

    #[tokio::test]
    async fn reports_error_and_rejects_expired_pkce_flow() {
        let (url, requests) = serve(vec![DENIED]);
        let flow = PkceFlow::start(&url).unwrap();
        let err = exchange_code(&flow, "bad-code").await.err().unwrap();
        assert_eq!(err, "Nope.");
        requests.join().unwrap();

        let expired = PkceFlow {
            created_at: Instant::now() - PKCE_TTL - Duration::from_secs(1),
            ..flow
        };
        assert!(expired.is_expired());
        assert!(exchange_code(&expired, "any-code").await.is_err());
    }
}
