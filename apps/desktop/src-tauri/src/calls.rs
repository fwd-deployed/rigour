//! Which calendar call the transcript belongs to.

use crate::transcript::Said;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Account {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct UseCase {
    pub id: String,
    pub title: String,
    pub stage: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Call {
    pub id: String,
    pub title: String,
    pub starts_at: String,
    pub ends_at: String,
    pub attending: bool,
    pub account: Account,
    pub use_case: Option<UseCase>,
}

/// A finished call waiting to be written up, as the workspace takes it.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingCloseout {
    pub key: String,
    pub account_id: String,
    pub use_case_id: Option<String>,
    pub title: String,
    /// Milliseconds since 1970, so that a retry keeps the call's date.
    pub ended_at: u64,
    pub lines: Vec<Said>,
}

impl PendingCloseout {
    pub fn new(call: &Call, ended_at: u64, lines: Vec<Said>) -> Self {
        Self {
            key: uuid::Uuid::new_v4().to_string(),
            account_id: call.account.id.clone(),
            use_case_id: call.use_case.as_ref().map(|item| item.id.clone()),
            title: call.title.clone(),
            ended_at,
            lines,
        }
    }
}

/// A context card from the workspace.
#[derive(Debug, Deserialize, Serialize)]
pub struct Card {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ask: Option<serde_json::Value>,
}

/// Picks among the workspace's current calls, which arrive best match first.
/// Only a call the user is invited to is bound without being picked.
pub fn choose(
    calls: &[Call],
    current: Option<&Call>,
    pick: Option<&str>,
    listening: bool,
) -> Option<Call> {
    let find = |id: &str| calls.iter().find(|call| call.id == id);
    pick.and_then(find)
        .or_else(|| current.and_then(|call| find(&call.id)))
        .or_else(|| calls.first().filter(|call| call.attending))
        .or_else(|| current.filter(|_| listening))
        .cloned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(id: &str, attending: bool) -> Call {
        Call {
            id: id.into(),
            title: id.into(),
            starts_at: String::new(),
            ends_at: String::new(),
            attending,
            account: Account {
                id: "a".into(),
                name: "Northstar".into(),
            },
            use_case: None,
        }
    }

    fn chosen(
        calls: &[Call],
        current: Option<&Call>,
        pick: Option<&str>,
        live: bool,
    ) -> Option<String> {
        choose(calls, current, pick, live).map(|call| call.id)
    }

    #[test]
    fn binds_the_users_call_and_keeps_it() {
        let calls = [call("mine", true), call("theirs", false)];
        assert_eq!(chosen(&calls, None, None, false).unwrap(), "mine");
        assert_eq!(
            chosen(&calls, None, Some("theirs"), false).unwrap(),
            "theirs"
        );
        assert_eq!(
            chosen(&calls, Some(&calls[1]), None, false).unwrap(),
            "theirs"
        );
        assert_eq!(chosen(&calls[1..], None, None, false), None);
    }

    #[test]
    fn holds_an_overrunning_call_only_while_listening() {
        let over = call("over", true);
        assert_eq!(chosen(&[], Some(&over), None, true).unwrap(), "over");
        assert_eq!(chosen(&[], Some(&over), None, false), None);
        let next = [call("next", true)];
        assert_eq!(chosen(&next, Some(&over), None, true).unwrap(), "next");
    }
}
