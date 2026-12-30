/* {
  "function-description": {
    "title": "Manage Instruments",
    "description": "The manager's list read (GET — one page of this space's instruments, newest first, as { records, next }; 200 rows a page, and ?after=<next> reads the page after it until next is null) plus the writes: POST creates and answers { record }, PATCH api/manage-instruments/<id> updates PARTIALLY (send only what changes; null clears an optional field, and resets the title or the workflow to its default) and answers { record }, DELETE api/manage-instruments/<id> removes it permanently and answers { ok: true, unlinked }. An id this space doesn't hold answers 404, a malformed one 400. POST api/manage-instruments?import=1 takes { key, records } (the CSV import: a few hundred at most) and creates them ALL or none — a bad row answers 422 naming each, and nothing is written; it answers { created, replayed }, and the same key twice adds nothing. PUBLIC behind the space's member gate: the management UI calls it with the workspace key, and a signed-in member reaches it too — working only the instruments stamped with their id (member_id, set on what they create; member_name answers whose a record is); anyone else gets a 401. The exported read is the separate Instruments function.",
    "public": true,
    "exported": false,
    "signedIn": true
  }
} */

import {
  connectedStorageServices,
  HttpError,
  json,
  paginate,
  readBody,
  requireFound,
  requireParam,
  route,
} from "../system/serverless";
import * as sharedLib from "../system/serverless";

// The instrument's own columns, in the app's order — the WIRE CONTRACT: these
// names are exactly what the UI sends and reads back.
const COLUMNS = ["name", "case_id", "type", "amount", "issuer", "issue_date", "image", "currency"];

// WHO may use this function: it is public, so anyone this space's gate let in
// reaches it — it answers a signed-in member, the owner (the workspace key, or
// the owner signed in) and the platform, and 401s anyone else.
function viewerOf(ctx) {
  const kind = ctx.viewer?.kind;
  if (kind !== "member" && kind !== "owner" && kind !== "platform") {
    throw new HttpError("Sign in to use this app.", 401);
  }
  return ctx.viewer;
}

// WHO this request works for: a signed-in member works only the rows stamped
// with their id (member_id); the owner works every row.
const memberOf = (ctx) => {
  const viewer = viewerOf(ctx);
  return viewer.kind === "member" ? viewer.member : null;
};
// The member's filter, its value pushed onto params; "" for the owner.
function mine(ctx, params) {
  const member = memberOf(ctx);
  if (!member) return "";
  params.push(member.id);
  return ` and member_id = $${params.length}`;
}

// Each choice field's vocabulary, resting value first — the app's own
// contract. A write outside the set rests rather than storing junk.
const OPTIONS = {
  type: ["check", "money_order", "bank_draft", "other"],
  currency: ["usd", "cad", "mxn"],
};

// One request-body value per column type. Each returns the stored value or
// null — never undefined.
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const num = (v) => {
  const n = v === null || v === undefined || v === "" ? NaN : Number(v);
  return Number.isFinite(n) ? n : null;
};
const bool = (v) => (v === true || v === "true" ? true : v === false || v === "false" ? false : null);
// A date or date-time: an ISO 8601 string naming a REAL calendar moment.
// A "day" (a date column) is the plain YYYY-MM-DD and nothing more: a time
// on it is read in SOME zone, and toISOString() of a local midnight east of
// UTC names the day before. An "instant" (a timestamptz column) carries its
// UTC offset (Z or ±hh:mm), at one Postgres takes (±15:59 at most — the
// shape alone passes "+99:00"): a zone-less time names a different moment
// in every zone, and Postgres would quietly read it in the session's.
// Anything else is refused with a 400 naming the field — Postgres would
// refuse a bad calendar date anyway, as a 500 (Date.parse alone rolls
// "2026-02-31" into March).
const ISO_STAMP =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// The offset, read off the part after the date (so its "-DD" never reads as one).
const UTC_OFFSET = /[+-](\d{2}):?(\d{2})?$/;
function isStamp(s, kind) {
  const m = ISO_STAMP.exec(s);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = month === 2 && leap ? 29 : MONTH_DAYS[month - 1];
  if (year < 1 || days === undefined || day < 1 || day > days) return false;
  if (kind === "day") return m[4] === undefined;
  if (m[4] === undefined || m[7] === undefined) return false;
  const offset = UTC_OFFSET.exec(s.slice(10));
  return (
    Number(m[4]) <= 23 &&
    Number(m[5]) <= 59 &&
    (m[6] === undefined || Number(m[6]) <= 59) &&
    (!offset || (Number(offset[1]) <= 15 && Number(offset[2] ?? 0) <= 59))
  );
}
const STAMP_LIKE = {
  day: "a real date, like 2026-10-01",
  instant: "a real date and time with its UTC offset, like 2026-10-01T09:00:00Z",
};
const stamp = (v, label, kind) => {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null;
  if (typeof v === "string" && isStamp(v.trim(), kind)) return v.trim();
  throw new HttpError(`${label} must be ${STAMP_LIKE[kind]}.`, 400);
};
// A year: a whole calendar year in range, else a 400 naming the field — a
// stored 2016.5 would read back as no year at all.
const wholeYear = (v, label) => {
  const n = num(v);
  if (n === null) return null;
  if (Number.isInteger(n) && n >= 1 && n <= 9999) return n;
  throw new HttpError(`${label} must be a whole year, like 2016.`, 400);
};
// A choice: one of its options, else its resting value (null unless given).
const pick = (v, options, rest = null) => (options.includes(String(v)) ? String(v) : rest);
// A record id, and a link: a uuid — anything else (a title, a typo) is no id.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOf = (v) => (typeof v === "string" && UUID_RE.test(v.trim()) ? v.trim() : null);
// A number held to its field's range (min and max inclusive, null = none).
// Not a number (a string that isn't numeric, an array, an object, a boolean),
// out of range, or a fraction on a whole-number field is a 400 naming it;
// empty (null or "") clears it.
const bounded = (v, label, min, max, whole) => {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null;
  // Only a number or a numeric string is a figure: Number([]) is 0 and
  // Number(true) is 1, so an array or a boolean must never reach the column.
  const n = typeof v === "number" || typeof v === "string" ? num(v) : null;
  if (n === null) throw new HttpError(`${label} must be a number.`, 400);
  if (whole && !Number.isInteger(n)) throw new HttpError(`${label} must be a whole number.`, 400);
  if (min !== null && n < min) throw new HttpError(`${label} must be at least ${min}.`, 400);
  if (max !== null && n > max) throw new HttpError(`${label} must be at most ${max}.`, 400);
  return n;
};

// An uploaded file's AssetRef — the platform's one reference to a stored
// file's bytes, { spaceId, hash, type, width?, height? }, exactly as api/upload
// answered it — kept with ONLY those keys; null when the value is no ref.
const ASSET_HASH = /^[0-9a-f]{32}$/;
const assetRef = (v) => {
  const ref = v !== null && typeof v === "object" && !Array.isArray(v) ? v : {};
  const isRef =
    typeof ref.spaceId === "string" &&
    UUID_RE.test(ref.spaceId) &&
    typeof ref.hash === "string" &&
    ASSET_HASH.test(ref.hash) &&
    typeof ref.type === "string" &&
    ref.type !== "" &&
    (ref.width === undefined || typeof ref.width === "number") &&
    (ref.height === undefined || typeof ref.height === "number");
  if (!isRef) return null;
  const out = { spaceId: ref.spaceId, hash: ref.hash, type: ref.type };
  if (ref.width !== undefined) out.width = ref.width;
  if (ref.height !== undefined) out.height = ref.height;
  return out;
};
// One UPLOAD as a field keeps it — { ref, name, uploadedAt }: the AssetRef,
// the name the file was uploaded under and when, exactly as api/upload
// answered them (anything else the answer carried is dropped). The bytes are
// shared by every upload of them; the name and the time are this upload's
// own. null when the value is no upload.
const MAX_NAME = 100;
const uploaded = (v) => {
  const u = v !== null && typeof v === "object" && !Array.isArray(v) ? v : {};
  const ref = assetRef(u.ref);
  const name = typeof u.name === "string" ? u.name.trim() : "";
  const at = typeof u.uploadedAt === "string" ? Date.parse(u.uploadedAt) : Number.NaN;
  if (!ref || !name || name.length > MAX_NAME || Number.isNaN(at)) return null;
  return { ref, name, uploadedAt: new Date(at).toISOString() };
};
// An uploaded image or file: its upload. Anything else (a bare ref, a URL, a
// filename, the store's own file record) is refused.
const asset = (v, label) => {
  if (v === null || v === undefined || v === "") return null;
  const file = uploaded(v);
  if (!file) throw new HttpError(`${label} must be a file uploaded through api/upload.`, 400);
  return file;
};

// FILES FOLLOW ROWS: each file on a record this function answers carries a
// short-lived grant for the viewer it answered (ctx.assetGrant) — what the
// asset route asks a visitor the gate let in for; assetUrl puts it on the URL.
// Never stored: a write keeps only a ref's own keys. A host without the helper
// leaves every ref as stored.
const FILE_FIELDS = ["image"];
const FILE_LISTS = [];
function granted(ctx, record) {
  if (typeof ctx.assetGrant !== "function" || !record) return record;
  const grant = (ref) => {
    const g = ref && typeof ref === "object" ? ctx.assetGrant(ref.spaceId, ref.hash) : null;
    if (typeof g === "string") ref.grant = g;
  };
  for (const key of FILE_FIELDS) grant(record[key]?.ref);
  for (const key of FILE_LISTS) {
    if (Array.isArray(record[key])) for (const item of record[key]) grant(item?.ref);
  }
  return record;
}

// A NEW file on a write must be one this viewer was handed: its ref carries
// the grant an upload's answer or a read of a row they may see gave them
// (ctx.assetGrantHeld verifies it), or the row already holds the file. A ref
// of no file shape is the folds' to refuse. null from the helper: this
// viewer needs no grant (an owner) or the run mints none. A new file OUTSIDE
// a connected store's library, from anyone but the owner or the platform (a
// member, and any viewer kind a later host names), must be held outright,
// whatever field it is written to: a run that cannot check (null) cannot hand
// that viewer the file either, so the write is refused rather than stored
// unchecked and granted once the run can mint. A library's file is anyone's who reaches
// the app, so it passes on null.
const FILE_LABELS = { "image": "Image" };
const refsIn = (key, value) =>
  (FILE_LISTS.includes(key) ? (Array.isArray(value) ? value : []) : [value])
    .map((v) => v?.ref)
    .filter((r) => r && typeof r.spaceId === "string" && typeof r.hash === "string");
const fileId = (ref) => `${ref.spaceId.toLowerCase()}/${ref.hash}`;
function heldFiles(ctx, input, existing) {
  if (typeof ctx.assetGrantHeld !== "function") return;
  let libraries = null;
  const inLibrary = (ref) => {
    libraries ??= new Set(connectedStorageServices(ctx).map((s) => s.spaceId.toLowerCase()));
    return libraries.has(ref.spaceId.toLowerCase());
  };
  const own = new Set();
  for (const key of [...FILE_FIELDS, ...FILE_LISTS]) {
    if (existing) for (const ref of refsIn(key, existing[key])) own.add(fileId(ref));
  }
  for (const key of [...FILE_FIELDS, ...FILE_LISTS]) {
    if (!Object.hasOwn(input, key)) continue;
    for (const ref of refsIn(key, input[key])) {
      if (own.has(fileId(ref))) continue;
      const held = ctx.assetGrantHeld(ref.spaceId, ref.hash, ref.grant);
      const kind = ctx.viewer?.kind;
      const mustHold =
        held !== true && kind !== "owner" && kind !== "platform" && !inLibrary(ref);
      if (held === false || mustHold) {
        throw new HttpError(`${FILE_LABELS[key]}: that file wasn't uploaded here — upload it again.`, 403);
      }
    }
  }
}

// Whether an id names a row of THIS space in a table — a link never crosses
// into another instance of the app.
// A member's link reaches only their own rows.
async function ownRow(ctx, table, id) {
  const params = [id, ctx.workspace.spaceId];
  const scope = mine(ctx, params);
  return (await ctx.db.query(`select id from ${table} where id = $1 and space_id = $2${scope}`, params)).length > 0;
}

// Each link to one parent row, held to this space: a parent that isn't
// here is stored as none.
async function ownParents(ctx, fields) {
  if (fields.case_id !== null && !(await ownRow(ctx, "\"app_cases\"", fields.case_id))) fields.case_id = null;
  return fields;
}

// ── CSV import ──────────────────────────────────────────────────────────
// The columns a CSV can fill (no upload, no link). Anything else a record
// carries — an id, a member, a space — is never read.
const IMPORT_COLUMNS = ["name", "type", "amount", "issuer", "issue_date", "currency"];

// One CSV record as the row a create would write, or an HttpError naming why not.
function importRow(input) {
  for (const key of Object.keys(OPTIONS)) {
    const v = input[key];
    if (v !== null && v !== undefined && v !== "" && !OPTIONS[key].includes(String(v))) {
      throw new HttpError(`${key} must be one of: ${OPTIONS[key].join(", ")}.`, 400);
    }
  }
  const row = normalize(input);
  const missing = missingRequired(row);
  if (missing.length) throw new HttpError(`Required: ${missing.join(", ")}`, 400);
  return row;
}

// The request body folded onto the table's columns. On a PATCH `existing` is
// the row as it stands: a field the body leaves OUT keeps its stored value,
// and a field it sends — null or "" included — takes the coerced value, so
// sending null is how a field is cleared.
function normalize(input, existing = null) {
  const fields = {
    name: text(input.name) ?? "Untitled instrument",
    case_id: uuidOf(input.case_id),
    type: pick(input.type, OPTIONS.type),
    amount: bounded(input.amount, "Amount", 0, null, false),
    issuer: text(input.issuer),
    issue_date: stamp(input.issue_date, "Issue Date", "day"),
    image: asset(input.image, "Image"),
    currency: pick(input.currency, OPTIONS.currency),
  };
  if (existing) {
    for (const key of COLUMNS) if (!Object.hasOwn(input, key)) fields[key] = existing[key];
  }
  return fields;
}

// The id segment of PATCH / DELETE api/manage-instruments/<id>: a malformed one is the
// caller's mistake (400), never a query for Postgres to reject.
function recordId(ctx) {
  const id = requireParam(ctx, "id").trim();
  if (!UUID_RE.test(id)) throw new HttpError("Not a instrument id: " + id, 400);
  return id;
}

// The fields a record may not be written without (the plan's `required`,
// and a title with no fallback). Checked on the MERGED record,
// so a partial update can't clear one either.
const REQUIRED = { case_id: "Case" };
const missingRequired = (fields) =>
  Object.keys(REQUIRED).filter((k) => fields[k] === null).map((k) => REQUIRED[k]);

// A list page: at most 200 rows (`?limit=` asks for fewer).
const PAGE = { defaultLimit: 200, maxLimit: 200 };

// The keyset cursor after a page's last row: its created_at as the database
// writes it (full microsecond precision, which a JS Date would round away)
// and its id, the order's tiebreak. `?after=` hands it back for the next page.
const cursorOf = (row) => `${row._cursor_at}|${row.id}`;
const CURSOR_AT_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/;
function readCursor(raw) {
  const bar = raw.lastIndexOf("|");
  const at = raw.slice(0, bar);
  const id = raw.slice(bar + 1);
  if (bar < 0 || !CURSOR_AT_RE.test(at) || !UUID_RE.test(id)) {
    throw new HttpError("Not a page cursor: " + raw, 400);
  }
  return { at, id };
}

// Every write stamps this space's id and every targeted statement filters it
// — every instance of this app in the workspace shares app_instruments
// (the space-aware convention), so one instance can never touch another's
// rows.
export default route({
  // GET api/manage-instruments[?after=<next>] — one page of this space's instruments,
  // newest first, and `next`: the cursor for the page after it, null on the
  // last page. `records` and `next` are PLUMBING: the kernel's
  // api.entity(name).list() reads both to walk the pages. Rename columns
  // freely, never these keys.
  async GET(_request, ctx) {
    const sid = ctx.workspace.spaceId;
    const { limit } = paginate(ctx, PAGE);
    const params = [sid];
    let keyset = "";
    if (ctx.params.after) {
      const after = readCursor(String(ctx.params.after));
      params.push(after.at, after.id);
      keyset =
        " and (created_at < $2::timestamptz or (created_at = $2::timestamptz and id < $3::uuid))";
    }
    const scope = mine(ctx, params);
    const rows = await ctx.db.query(
      `select id, "name", "case_id", "type", "amount"::float8 as "amount", "issuer", "issue_date", "image", "currency", member_name, created_at, updated_at,
              created_at::text as _cursor_at
         from "app_instruments"
        where space_id = $1${keyset}${scope}
        order by created_at desc, id desc
        limit $${params.length + 1}`,
      [...params, limit],
    );
    const records = rows.map(({ _cursor_at, ...record }) => granted(ctx, record));
    const next = rows.length === limit ? cursorOf(rows[rows.length - 1]) : null;
    return json({ records, next });
  },
  // POST api/manage-instruments — create. POST api/manage-instruments?import=1 is the CSV import: the
  // shared lib's engine, over this list's columns and importRow — create-only,
  // every row validated, written whole or not at all. Who may import is who may
  // create (memberOf answers 401 to anyone else).
  async POST(request, ctx) {
    if (ctx.params.import) {
      // Exactly ?import=1: any other value (the retired ?import=check, ?import=0)
      // is refused, never run as an import.
      if (String(ctx.params.import) !== "1") throw new HttpError("An import is ?import=1.", 400);
      // The engine is the shared lib's. A space pinned to a lib from before it
      // existed still LOADS this manager (a named import of a missing export
      // would not) and answers 501 here.
      const importEngine = sharedLib.importRecords;
      if (typeof importEngine !== "function") {
        throw new HttpError("This app's library can't import yet.", 501);
      }
      return importEngine(request, ctx, {
        table: "app_instruments",
        columns: COLUMNS,
        importColumns: IMPORT_COLUMNS,
        row: importRow,
        member: memberOf(ctx),
        plural: "instruments",
      });
    }
    const input = await readBody(request);
    const sid = ctx.workspace.spaceId;
    const member = memberOf(ctx);
    heldFiles(ctx, input, null);
    const fields = await ownParents(ctx, normalize(input));
    const missing = missingRequired(fields);
    if (missing.length) return json({ error: `Required: ${missing.join(", ")}` }, { status: 400 });
    const rows = await ctx.db.query(
      `insert into "app_instruments" (space_id, "name", "case_id", "type", "amount", "issuer", "issue_date", "image", "currency", member_id, member_name)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       returning id, "name", "case_id", "type", "amount"::float8 as "amount", "issuer", "issue_date", "image", "currency", member_name, created_at, updated_at`,
      [sid, fields.name, fields.case_id, fields.type, fields.amount, fields.issuer, fields.issue_date, fields.image, fields.currency, member?.id ?? null, member ? (member.name ?? member.username) : null],
    );
    return json({ record: granted(ctx, rows[0]) }, { status: 201 });
  },
  // PATCH api/manage-instruments/<id> — partial update: an unsent field keeps its value, a
  // sent one takes its coerced value; an id this space doesn't hold answers
  // 404.
  async PATCH(request, ctx) {
    const id = recordId(ctx);
    const input = await readBody(request);
    const sid = ctx.workspace.spaceId;
    const params = [id, sid];
    const scope = mine(ctx, params);
    const existing = await ctx.db.query(
      `select * from "app_instruments" where id = $1 and space_id = $2${scope}`,
      params,
    );
    heldFiles(ctx, input, requireFound(existing[0], "instrument"));
    const fields = await ownParents(ctx, normalize(input, requireFound(existing[0], "instrument")));
    const missing = missingRequired(fields);
    if (missing.length) return json({ error: `Required: ${missing.join(", ")}` }, { status: 400 });
    const rows = await ctx.db.query(
      `update "app_instruments"
          set "name" = $1, "case_id" = $2, "type" = $3, "amount" = $4, "issuer" = $5, "issue_date" = $6, "image" = $7, "currency" = $8, updated_at = now()
        where id = $9 and space_id = $10
        returning id, "name", "case_id", "type", "amount"::float8 as "amount", "issuer", "issue_date", "image", "currency", member_name, created_at, updated_at`,
      [fields.name, fields.case_id, fields.type, fields.amount, fields.issuer, fields.issue_date, fields.image, fields.currency, id, sid],
    );
    return json({ record: granted(ctx, requireFound(rows[0], "instrument")) });
  },
  // DELETE api/manage-instruments/<id> — remove permanently; an id this space doesn't hold
  // answers 404.
  async DELETE(_request, ctx) {
    const id = recordId(ctx);
    const sid = ctx.workspace.spaceId;
    if (memberOf(ctx)) {
      // A member deletes only their own — checked before anything unlinks.
      const params = [id, sid];
      const scope = mine(ctx, params);
      const own = await ctx.db.query(
        `select id from "app_instruments" where id = $1 and space_id = $2${scope}`,
        params,
      );
      requireFound(own[0], "instrument");
    }
    const unlinked = 0;
    const rows = await ctx.db.query(
      `delete from "app_instruments" where id = $1 and space_id = $2 returning id`,
      [id, sid],
    );
    requireFound(rows[0], "instrument");
    return json({ ok: true, unlinked });
  },
});
