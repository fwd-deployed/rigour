use std::time::Duration;

use reqwest::{header, redirect, Client, Response, StatusCode, Url};
use serde::{Deserialize, Serialize};

use crate::calls::{Call, Card, PendingCloseout};

const COOKIE: &str = "rigour_session=";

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

pub async fn login(server: &str, email: &str, password: &str) -> Result<Session, String> {
    let server = origin(server)?;
    let response = client()?
        .post(format!("{server}/api/auth/login"))
        .json(&serde_json::json!({ "email": email, "password": password }))
        .send()
        .await
        .map_err(unreachable)?;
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
}
