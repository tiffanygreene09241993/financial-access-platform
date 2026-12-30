/* {
  "function-description": {
    "title": "Manage Pathways",
    "description": "The manager's list read (GET — one page of this space's pathways, newest first, as { records, next }; 200 rows a page, and ?after=<next> reads the page after it until next is null) plus the writes: POST creates and answers { record }, PATCH api/manage-pathways/<id> updates PARTIALLY (send only what changes; null clears an optional field, and resets the title or the workflow to its default) and answers { record }, DELETE api/manage-pathways/<id> removes it permanently and answers { ok: true, unlinked }. An id this space doesn't hold answers 404, a malformed one 400. POST api/manage-pathways?import=1 takes { key, records } (the CSV import: a few hundred at most) and creates them ALL or none — a bad row answers 422 naming each, and nothing is written; it answers { created, replayed }, and the same key twice adds nothing. PUBLIC behind the space's member gate: the management UI calls it with the workspace key, and a signed-in member reaches it too — working only the pathways stamped with their id (member_id, set on what they create; member_name answers whose a record is); anyone else gets a 401. The exported read is the separate Pathways function.",
    "public": true,
    "exported": false,
    "signedIn": true
  }
} */

import {
  HttpError,
  json,
  paginate,
  readBody,
  requireFound,
  requireParam,
  route,
} from "../system/serverless";
import * as sharedLib from "../system/serverless";

// The pathway's own columns, in the app's order — the WIRE CONTRACT: these
// names are exactly what the UI sends and reads back.
const COLUMNS = ["name", "jurisdiction", "method", "typical_time", "notes"];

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
  method: ["deposit", "collection", "transfer", "other"],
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

// ── CSV import ──────────────────────────────────────────────────────────
// The columns a CSV can fill (no upload, no link). Anything else a record
// carries — an id, a member, a space — is never read.
const IMPORT_COLUMNS = ["name", "jurisdiction", "method", "typical_time", "notes"];

// One CSV record as the row a create would write, or an HttpError naming why not.
function importRow(input) {
  for (const key of Object.keys(OPTIONS)) {
    const v = input[key];
    if (v !== null && v !== undefined && v !== "" && !OPTIONS[key].includes(String(v))) {
      throw new HttpError(`${key} must be one of: ${OPTIONS[key].join(", ")}.`, 400);
    }
  }
  const row = normalize(input);
  return row;
}

// The request body folded onto the table's columns. On a PATCH `existing` is
// the row as it stands: a field the body leaves OUT keeps its stored value,
// and a field it sends — null or "" included — takes the coerced value, so
// sending null is how a field is cleared.
function normalize(input, existing = null) {
  const fields = {
    name: text(input.name) ?? "Untitled pathway",
    jurisdiction: ["United States", "Canada", "Mexico"].includes(input.jurisdiction) ? input.jurisdiction : null,
    method: pick(input.method, OPTIONS.method),
    typical_time: text(input.typical_time),
    notes: text(input.notes),
  };
  if (existing) {
    for (const key of COLUMNS) if (!Object.hasOwn(input, key)) fields[key] = existing[key];
  }
  return fields;
}

// The id segment of PATCH / DELETE api/manage-pathways/<id>: a malformed one is the
// caller's mistake (400), never a query for Postgres to reject.
function recordId(ctx) {
  const id = requireParam(ctx, "id").trim();
  if (!UUID_RE.test(id)) throw new HttpError("Not a pathway id: " + id, 400);
  return id;
}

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
// — every instance of this app in the workspace shares app_pathways
// (the space-aware convention), so one instance can never touch another's
// rows.
export default route({
  // GET api/manage-pathways[?after=<next>] — one page of this space's pathways,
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
      `select id, "name", "jurisdiction", "method", "typical_time", "notes", member_name, created_at, updated_at,
              created_at::text as _cursor_at
         from "app_pathways"
        where space_id = $1${keyset}${scope}
        order by created_at desc, id desc
        limit $${params.length + 1}`,
      [...params, limit],
    );
    const records = rows.map(({ _cursor_at, ...record }) => record);
    const next = rows.length === limit ? cursorOf(rows[rows.length - 1]) : null;
    return json({ records, next });
  },
  // POST api/manage-pathways — create. POST api/manage-pathways?import=1 is the CSV import: the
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
        table: "app_pathways",
        columns: COLUMNS,
        importColumns: IMPORT_COLUMNS,
        row: importRow,
        member: memberOf(ctx),
        plural: "pathways",
      });
    }
    const input = await readBody(request);
    const sid = ctx.workspace.spaceId;
    const member = memberOf(ctx);
    const fields = normalize(input);
    const rows = await ctx.db.query(
      `insert into "app_pathways" (space_id, "name", "jurisdiction", "method", "typical_time", "notes", member_id, member_name)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       returning id, "name", "jurisdiction", "method", "typical_time", "notes", member_name, created_at, updated_at`,
      [sid, fields.name, fields.jurisdiction, fields.method, fields.typical_time, fields.notes, member?.id ?? null, member ? (member.name ?? member.username) : null],
    );
    return json({ record: rows[0] }, { status: 201 });
  },
  // PATCH api/manage-pathways/<id> — partial update: an unsent field keeps its value, a
  // sent one takes its coerced value; an id this space doesn't hold answers
  // 404.
  async PATCH(request, ctx) {
    const id = recordId(ctx);
    const input = await readBody(request);
    const sid = ctx.workspace.spaceId;
    const params = [id, sid];
    const scope = mine(ctx, params);
    const existing = await ctx.db.query(
      `select * from "app_pathways" where id = $1 and space_id = $2${scope}`,
      params,
    );
    const fields = normalize(input, requireFound(existing[0], "pathway"));
    const rows = await ctx.db.query(
      `update "app_pathways"
          set "name" = $1, "jurisdiction" = $2, "method" = $3, "typical_time" = $4, "notes" = $5, updated_at = now()
        where id = $6 and space_id = $7
        returning id, "name", "jurisdiction", "method", "typical_time", "notes", member_name, created_at, updated_at`,
      [fields.name, fields.jurisdiction, fields.method, fields.typical_time, fields.notes, id, sid],
    );
    return json({ record: requireFound(rows[0], "pathway") });
  },
  // DELETE api/manage-pathways/<id> — remove permanently, unlinking what points
  // at it (`unlinked` counts it); an id this space doesn't hold
  // answers 404.
  async DELETE(_request, ctx) {
    const id = recordId(ctx);
    const sid = ctx.workspace.spaceId;
    if (memberOf(ctx)) {
      // A member deletes only their own — checked before anything unlinks.
      const params = [id, sid];
      const scope = mine(ctx, params);
      const own = await ctx.db.query(
        `select id from "app_pathways" where id = $1 and space_id = $2${scope}`,
        params,
      );
      requireFound(own[0], "pathway");
    }
    let unlinked = 0;
    // A case's Chosen Pathway goes back to none.
    unlinked += (
      await ctx.db.query(
        `update "app_cases" set "pathway_id" = null, updated_at = now() where space_id = $1 and "pathway_id" = $2 returning id`,
        [sid, id],
      )
    ).length;
    const rows = await ctx.db.query(
      `delete from "app_pathways" where id = $1 and space_id = $2 returning id`,
      [id, sid],
    );
    requireFound(rows[0], "pathway");
    return json({ ok: true, unlinked });
  },
});
