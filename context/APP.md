# APP.md — Financial Access Platform's integration contract

Rules that travel WITH this app: what any integration of it must HONOR.

## The consumer-facing surfaces

Each entity's read (`functions/<name>.js`) is declared `"public": true,
"exported": true, "signedIn": true` — a connected space reads it as whoever
is signed in there (the owner every record, a member their own), and an
anonymous visitor gets a 401; nothing here ever writes through it. Records
shown to visitors need a public read of their own: a curated projection of
the fields the owner chose, in a new file declared `"public": true,
"signedIn": false` (never a generated file opened up).

- **GET `api/pathways`** — this space's pathways, newest first:
  `{ records: [{ id, name, jurisdiction, method, typical_time, notes, created_at }] }`, at most 200 a
  request (`?limit=` asks for fewer, `?offset=` pages); `?id=<uuid>` narrows to at
  most one (an empty `records` array on a miss, still 200 — never 404).
- **GET `api/cases`** — this space's cases, newest first:
  `{ records: [{ id, customer_name, customer_email, country, opened_on, pathway_id, notes, status, created_at }] }`, at most 200 a
  request (`?limit=` asks for fewer, `?offset=` pages); `?id=<uuid>` narrows to at
  most one (an empty `records` array on a miss, still 200 — never 404).
- **GET `api/instruments`** — this space's instruments, newest first:
  `{ records: [{ id, name, case_id, type, amount, issuer, issue_date, image, created_at }] }`, at most 200 a
  request (`?limit=` asks for fewer, `?offset=` pages); `?id=<uuid>` narrows to at
  most one (an empty `records` array on a miss, still 200 — never 404).
- **GET `api/compliance-checks`** — this space's compliance checks, newest first:
  `{ records: [{ id, name, case_id, result, checked_on, details, created_at }] }`, at most 200 a
  request (`?limit=` asks for fewer, `?offset=` pages); `?id=<uuid>` narrows to at
  most one (an empty `records` array on a miss, still 200 — never 404).

## The rest of the contract (short form)

- **Space-scoped** — every read/write filters by THIS space's id; the
  `app_pathways`, `app_cases`, `app_instruments`, `app_compliance_checks` tables are shared by every instance of this app in
  the workspace.
- **The manage surfaces are private and NOT exported**
  (`functions/manage-<name>.js`) — never wire another space to one; only the
  in-space management UI calls them, with the workspace key.
- **Keys are the columns** — a consumer reads `name` because that is
  the column's name. Labels are display copy and never ride the wire.
- **Link** — A case belongs to at most one pathway (`cases.pathway_id`). Deleting a pathway unlinks its cases (their `pathway_id` becomes null) — the reply's `unlinked` counts every link it clears, one per field set back to null.
- **Link** — A instrument belongs to at most one case (`instruments.case_id`). Deleting a case unlinks its instruments (their `case_id` becomes null) — the reply's `unlinked` counts every link it clears, one per field set back to null.
- **Link** — A compliance check belongs to at most one case (`compliance_checks.case_id`). Deleting a case unlinks its compliance checks (their `case_id` becomes null) — the reply's `unlinked` counts every link it clears, one per field set back to null.
- **`cases.status` is cases' workflow** — `received` (Received), `in_review` (In Review), `pathway_chosen` (Pathway Chosen), `submitted` (Submitted), `funds_accessed` (Funds Accessed), `stopped` (Stopped); a new case rests at `received`. A consumer
  that cares distinguishes them by this field.
- **`compliance_checks.result` is compliance checks' workflow** — `pending` (Pending), `clear` (Clear), `flagged` (Flagged); a new compliance check rests at `pending`. A consumer
  that cares distinguishes them by this field.
- **Image and file fields hold uploads** — `{ ref, name, uploadedAt }`, `ref` an AssetRef
  `{ spaceId, hash, type, width?, height? }` and beside it the name the file was uploaded under and
  when; a consumer in this workspace renders `ref` through the platform's `-/asset/` route,
  never a hand-built storage URL, and names the file by `name`. A private field's bytes reach only the
  workspace's members and, with a grant a function minted for them, a visitor the gate or
  sign-in of a space connected to the store admitted, never an anonymous one.
