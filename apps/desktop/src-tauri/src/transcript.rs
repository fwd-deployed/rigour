//! The rolling transcript of the current call. Held in memory only.

use std::collections::VecDeque;

use serde::Serialize;

use crate::audio::SourceName;

const MAX_AGE_MS: u64 = 10 * 60 * 1000;
const MAX_ENTRIES: usize = 500;
// What context cards are matched against.
const RECENT_MS: u64 = 90 * 1000;
const RECENT_LINES: usize = 8;
// The most the workspace accepts for one write-up.
const MAX_RECORD: usize = 250_000;
const MAX_RECORD_LINES: usize = 5000;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: u64,
    pub source: SourceName,
    pub text: String,
    pub is_final: bool,
    pub at_ms: u64,
}

#[derive(Debug, Serialize)]
pub struct View {
    pub entries: Vec<Entry>,
    pub errors: Vec<String>,
}

/// One settled line of a call.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Said {
    pub speaker: &'static str,
    pub text: String,
}

#[derive(Default)]
pub struct Transcript {
    // Everything settled on the bound call, kept for its write-up.
    record: Vec<Said>,
    recorded: usize,
    // Set while a call is selected. Speech outside one is never recorded.
    recording: bool,
    // Sources whose unfinished sentence was already recorded.
    taken: Vec<SourceName>,
    entries: VecDeque<Entry>,
    errors: Vec<(SourceName, String)>,
    next_id: u64,
    // Bumped by `clear`, so that work started before it cannot write after it.
    epoch: u64,
    call: Option<String>,
}

impl Transcript {
    pub fn epoch(&self) -> u64 {
        self.epoch
    }

    /// Hands over what was said, leaving the record empty.
    /// A sentence still being transcribed goes with it as heard so far, so
    /// that its end can't land in the next call's record.
    pub fn take_record(&mut self) -> Vec<Said> {
        let unfinished: Vec<_> = self
            .entries
            .iter()
            .filter(|entry| !entry.is_final && !self.taken.contains(&entry.source))
            .map(|entry| (entry.source, entry.text.clone()))
            .collect();
        for (source, text) in unfinished {
            self.note(source, &text);
            self.taken.push(source);
        }
        self.recorded = 0;
        std::mem::take(&mut self.record)
    }

    fn note(&mut self, source: SourceName, text: &str) {
        if !self.recording {
            return;
        }
        let said = Said {
            speaker: match source {
                SourceName::Microphone => "you",
                SourceName::System => "them",
            },
            text: text.chars().take(2000).collect(),
        };
        self.recorded += said.text.len();
        self.record.push(said);
        while self.recorded > MAX_RECORD || self.record.len() > MAX_RECORD_LINES {
            self.recorded -= self.record.remove(0).text.len();
        }
    }

    /// Adds speech, replacing what the source was still saying. Empty final
    /// text withdraws it.
    pub fn push(&mut self, source: SourceName, text: &str, is_final: bool, now_ms: u64) {
        if is_final {
            if self.taken.contains(&source) {
                self.taken.retain(|taken| *taken != source);
            } else if !text.trim().is_empty() {
                self.note(source, text.trim());
            }
        }
        self.errors.retain(|(failed, _)| *failed != source);
        let pending = self
            .entries
            .iter()
            .position(|entry| entry.source == source && !entry.is_final);
        match pending {
            Some(index) if text.is_empty() => {
                self.entries.remove(index);
            }
            Some(index) => {
                let entry = &mut self.entries[index];
                entry.text = text.into();
                entry.is_final = is_final;
            }
            None if text.is_empty() => {}
            None => {
                self.next_id += 1;
                self.entries.push_back(Entry {
                    id: self.next_id,
                    source,
                    text: text.into(),
                    is_final,
                    at_ms: now_ms,
                });
            }
        }
        self.prune(now_ms);
    }

    pub fn fail(&mut self, source: SourceName, error: String) {
        self.taken.retain(|taken| *taken != source);
        self.errors.retain(|(failed, _)| *failed != source);
        self.errors.push((source, error));
    }

    fn prune(&mut self, now_ms: u64) {
        while self.entries.len() > MAX_ENTRIES
            || self
                .entries
                .front()
                .is_some_and(|entry| now_ms.saturating_sub(entry.at_ms) > MAX_AGE_MS)
        {
            self.entries.pop_front();
        }
    }

    /// Ties the transcript to a call, discarding what another call said.
    pub fn bind(&mut self, call: &str) {
        if self.call.as_deref().is_some_and(|bound| bound != call) {
            self.take_record();
            self.entries.clear();
        }
        self.call = Some(call.into());
        self.recording = true;
    }

    /// Stops recording while no call is selected.
    pub fn unbind(&mut self) {
        self.recording = false;
    }

    pub fn clear(&mut self) {
        *self = Self {
            epoch: self.epoch + 1,
            next_id: self.next_id,
            ..Self::default()
        };
    }

    /// The latest lines said, oldest first.
    pub fn recent_lines(&mut self, final_only: bool, now_ms: u64) -> Vec<String> {
        self.prune(now_ms);
        let mut lines: Vec<String> = self
            .entries
            .iter()
            .rev()
            .filter(|entry| entry.is_final || !final_only)
            .filter(|entry| now_ms.saturating_sub(entry.at_ms) <= RECENT_MS)
            .take(RECENT_LINES)
            // The workspace caps a line's length, counted in UTF-16 units.
            .map(|entry| entry.text.chars().take(1000).collect())
            .collect();
        lines.reverse();
        lines
    }

    pub fn view(&mut self, now_ms: u64) -> View {
        self.prune(now_ms);
        View {
            entries: self.entries.iter().cloned().collect(),
            errors: self.errors.iter().map(|(_, error)| error.clone()).collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use SourceName::{Microphone, System};

    fn texts(transcript: &mut Transcript, now: u64) -> Vec<String> {
        let view = transcript.view(now);
        view.entries.into_iter().map(|entry| entry.text).collect()
    }

    #[test]
    fn interim_text_is_replaced_in_place() {
        let mut transcript = Transcript::default();
        transcript.push(System, "Is our", false, 0);
        transcript.push(Microphone, "Yes", true, 1);
        transcript.push(System, "Is our prod", false, 2);
        transcript.push(System, "Is our prod private?", true, 3);
        transcript.push(Microphone, "Um", false, 4);
        transcript.push(Microphone, "", true, 5);
        assert_eq!(texts(&mut transcript, 5), ["Is our prod private?", "Yes"]);
    }

    #[test]
    fn keeps_a_rolling_window() {
        let mut transcript = Transcript::default();
        for index in 0..=MAX_ENTRIES {
            transcript.push(System, &index.to_string(), true, 0);
        }
        assert_eq!(texts(&mut transcript, 0).len(), MAX_ENTRIES);
        transcript.push(System, "later", true, MAX_AGE_MS + 1);
        assert_eq!(texts(&mut transcript, MAX_AGE_MS + 1), ["later"]);
    }

    #[test]
    fn a_different_call_or_clearing_discards_speech() {
        let mut transcript = Transcript::default();
        transcript.push(System, "Hello", true, 0);
        transcript.bind("first");
        transcript.bind("first");
        assert_eq!(texts(&mut transcript, 0).len(), 1);
        transcript.bind("second");
        assert!(texts(&mut transcript, 0).is_empty());
        transcript.push(System, "Hi", true, 0);
        let epoch = transcript.epoch();
        transcript.clear();
        assert!(texts(&mut transcript, 0).is_empty());
        assert_ne!(transcript.epoch(), epoch);
    }

    #[test]
    fn offers_recent_lines_for_context() {
        let mut transcript = Transcript::default();
        transcript.push(SourceName::System, "old", true, 0);
        for index in 0..9 {
            transcript.push(SourceName::System, &format!("line {index}"), true, 100_000);
        }
        transcript.push(SourceName::Microphone, "still talking", false, 100_000);
        let all = transcript.recent_lines(false, 100_000);
        assert_eq!(all.len(), 8);
        assert_eq!(all.last().unwrap(), "still talking");
        assert_eq!(transcript.recent_lines(true, 100_000)[0], "line 1");
        assert!(transcript.recent_lines(false, 200_000).is_empty());
    }

    #[test]
    fn records_the_whole_call_for_its_write_up() {
        let mut transcript = Transcript::default();
        transcript.bind("one");
        transcript.push(SourceName::System, "Can you add it?", true, 0);
        transcript.push(SourceName::Microphone, "Still", false, 0);
        transcript.push(SourceName::Microphone, "Yes.", true, 0);
        // Older than the rolling view, but still part of the call.
        assert!(transcript.view(3_600_000).entries.is_empty());
        let record = transcript.take_record();
        assert_eq!(record.len(), 2);
        assert_eq!((record[0].speaker, record[1].speaker), ("them", "you"));
        assert!(transcript.take_record().is_empty());
    }

    #[test]
    fn records_nothing_outside_a_call() {
        let mut transcript = Transcript::default();
        transcript.push(SourceName::System, "Before any call.", true, 0);
        transcript.bind("one");
        assert!(transcript.take_record().is_empty());
        transcript.unbind();
        transcript.push(SourceName::System, "Between calls.", true, 0);
        transcript.bind("two");
        assert!(transcript.take_record().is_empty());
    }

    #[test]
    fn keeps_a_sentence_cut_by_a_call_switch_out_of_the_next_call() {
        let mut transcript = Transcript::default();
        transcript.bind("one");
        transcript.push(SourceName::System, "We need", false, 0);
        assert_eq!(transcript.take_record()[0].text, "We need");
        transcript.bind("two");
        transcript.push(SourceName::System, "We need SCIM.", true, 0);
        transcript.push(SourceName::System, "Hello from two.", true, 0);
        let record = transcript.take_record();
        assert_eq!(record.len(), 1);
        assert_eq!(record[0].text, "Hello from two.");
    }
}
