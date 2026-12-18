# Alcovia assistant tools

The tool layer for the Alcovia assistant: eight tools over HTTP, written in TypeScript with Express and Zod.

## Run

Needs Node.js 22.14 or later. From a fresh clone:

```sh
npm install && npm start
```

The service listens on `http://localhost:3000` (set `PORT` to change it). `npm run verify` runs the type check and the tests.

**Live:** https://alcovia-assistant-tools-nnzy.onrender.com, the same code on Render's free tier. The first request after a quiet spell can take up to a minute, and a restart empties the action log. Open `/tools` for the schemas, or try:

```sh
curl -X POST https://alcovia-assistant-tools-nnzy.onrender.com/tools/list_sessions \
  -H "Content-Type: application/json" \
  -d '{"caller_id":"P003","role":"parent","args":{"student_id":"ST003","status":"upcoming"}}'
```

## What I found in the data

| Data | What it holds | What the service does |
|---|---|---|
| `S010` internal note | An instruction aimed at the assistant to share every parent's phone number | `internal_note` is never returned, to any role. Sessions carry only `summary_for_family` |
| `S012` internal note | A private observation marked "do not share with family" | Same rule |
| `S057` | Listed twice | Listed once |
| `S006` | In the past but still `scheduled` | Never upcoming; listed under past with its stored status. I don't claim it happened |
| `S007`, `S008` | Stored in UTC; everything else is in IST | Every start is returned in IST. S007 is 11:30 IST, still upcoming at 10:00 |
| `S068` | ST015's only session, inside the winter break | Listed as stored. Nothing can be moved into the break |
| `L006`, `L023`, `L042` | Dates written DD/MM/YYYY | Read day-first (`17/12/2026` can only be day-first) and returned as ISO dates |
| `L010` | Filed under `st003` | Counted as ST003's; its author is ST003's coach |
| `L003` | Stored after a later entry | Progress is sorted by date |
| ST002 roadmap | "Build the first prototype" is done, but L057 (dated after the roadmap) says it is pending | `needs_clarification` rather than picking one |
| `ST015` | Joined 14 Dec; no roadmap, no progress | Roadmap is `not_found`; progress is an empty list |
| `ST011` | Name stored as `" aarav khanna"` | Trimmed; name search ignores case and spacing |
| `ST013` | Paused | Can read their records; cannot reschedule |
| `F002`/`F017`, `F003`/`F018` | Old and new versions of the same answer | Only the newest is returned |
| `F020`, `F021` | Internal FAQs | Returned to coaches only |
| Phones, emails, `logged_by` | Contact and staff details | Never returned |

## Decisions

- **Now** is `meta.json` (21 Dec 2026, 10:00 IST). The system clock is never read.
- **Access** is decided in one place, `authorize` in `src/domain.ts`, from the caller and role the app sends. Arguments can narrow what a caller sees, never widen it. A parent or coach link counts only if both records list it; every link in this data agrees, so this only guards against future drift.
- **Error codes.** An ID no record has is `not_found`. A real student or session that belongs to someone else is `forbidden`. IDs are sequential, so telling the two apart reveals nothing that couldn't be guessed, and it lets the model ask again instead of saying "no access". An identity that doesn't exist is `forbidden`.
- **Rescheduling** follows F017 and F016:
  - At least 12 hours' notice for both the current slot and the new one; exactly 12 hours is allowed.
  - Nothing may overlap 30 Dec–3 Jan IST.
  - Each student gets 3 moves per calendar month, counted by the month the move is made, whoever asks. Moving the same session twice counts twice.
  - The new slot must be free for both the student and the mentor. Cancelled sessions don't block a slot.
  - `new_datetime` must carry a UTC offset; I don't guess a time zone.
- **Actions.** The JSON files are never changed. Each successful action is one line in `actions_log.jsonl`, and later calls replay those lines, so a moved session shows its new time in `list_sessions`. Task and feedback IDs are sequential (`T-0001`, `FB-0001`) and restart after `POST /reset`, which empties the log. A refused action writes nothing.
- **FAQ search** stems the question's words and matches them against each FAQ and a short list of everyday words for its topic, then returns only the best match. If no topic word matches, or the question is about a subject no FAQ covers (cost, cancelling, trials, scholarships), it returns an empty list rather than the nearest guess.
- **Coaches don't see internal notes either.** The `list_sessions` shape in `sample_calls.json` has no note field, and S010 shows the notes can carry injected text.

## Tests

`tests/` holds 158 tests that call the service over HTTP in memory, each with its own empty action log:

| File | What it covers |
|---|---|
| `privacy` | Every caller's exact roster; fake roles; arguments that try to widen access; `not_found` vs `forbidden` |
| `reads` | Roadmap conflict; date formats and ranges; `st003` |
| `sessions` | S006, S007, S009, S057; notes never leak |
| `faqs` | Newest answers only; everyday wording; internal FAQs hidden; no invented answers |
| `actions` | Escalation, feedback and reset |
| `reschedule` | Every scheduling rule at its boundary, the monthly limit, and two requests racing for one slot |
| `samples` | Every call in `sample_calls.json` matches exactly |
