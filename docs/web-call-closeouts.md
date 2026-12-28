# Web Call Closeouts

Use the web app to turn an existing transcript into reviewable drafts without
running [Rigour Live](desktop.md).

1. Go to **Call closeouts → New closeout** (`/closeouts/new`). You need a
   workspace member role or higher.
2. Choose an active account and, if useful, one of its use cases. Enter a call
   title and optionally when the call ended. If omitted, Rigour uses the
   submission time.
3. Paste the transcript or upload a `.txt`, `.md`, `.vtt`, or `.srt` file.
   Pasted WebVTT and SRT are recognized by their cue timings. Use labels such
   as `You:`, `Me:`, `FDE:`, or `Host:` for your side of the call; other
   labels are treated as the customer. Unlabeled text defaults to the customer
   unless it continues a labeled turn. Check the parsed line count and select
   **Draft closeout**. The limit is 5,000 parsed lines and 300,000 characters
   of parsed text.
4. Back in **Call closeouts**, review the summary, asks, follow-ups, and any
   product feedback. Approve each item to write it to the account, or dismiss
   it. Drafting alone does not add anything to the account timeline.

Rigour parses files in the browser and sends the spoken text to the workspace
for extraction by its configured chat provider. If that provider is external,
the text leaves your infrastructure. Rigour does not store the raw transcript
or file.
Extracted drafts are stored for review and may contain quotes from the call.

## Search approved summaries

Workspace owners and admins can go to **Team → Call closeouts** and turn on
**Index approved call summaries** (`index_approved_closeouts`). It is off by
default. With it on, new call summary approvals are indexed as **Meeting**
results in the account's **Context** tab and as `source: "meeting"` in
[MCP `search_context`](mcp.md). Only the approved call summary is indexed by
this setting, not the raw transcript or other closeout items.

Turning the setting on does not backfill previously approved summaries.
Turning it off stops future summary indexing; it does not remove existing
index entries. Approved summaries remain on the account timeline either way.
