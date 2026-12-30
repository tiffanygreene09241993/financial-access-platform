/* {
  "function-description": {
    "title": "Instruments",
    "description": "The exported read — GET only, the { records: [...] } envelope: this space's instruments, newest first, each with id, name, case_id, type, amount, issuer, issue_date, image, currency, created_at. SIGNED-IN ONLY: the owner reads every one, a signed-in member only the instruments they made, and an anonymous visitor (a public or password face) gets a 401 — records shown to visitors need a public read of their own, a curated projection in a new file declared \"signedIn\": false. At most 200 rows a request; ?limit= asks for fewer and ?offset= pages. ?id= narrows the envelope to at most one row (an empty array on a miss, still 200). Exported: other spaces may pin a specific record via context sources like instruments?id=<uuid>, as whoever is signed in there. Writes live in the manage-instruments function.",
    "public": true,
    "exported": true,
    "signedIn": true
  }
} */

import { route, json, paginate, HttpError, connectedStorageServices } from "../system/serverless";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// At most 200 rows a request (`?limit=` asks for fewer, `?offset=` pages),
// so no caller pulls the whole table in one request. The reply stays the
// one-key `{ records }` a connected site's repeaters unwrap.
const PAGE = { defaultLimit: 200, maxLimit: 200 };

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

export default route({
  async GET(_request, ctx) {
    const viewer = viewerOf(ctx);
    const sid = ctx.workspace.spaceId;
    const page = paginate(ctx, PAGE);
    const params = [sid];
    let where = "space_id = $1";
    if (ctx.params.id) {
      if (!UUID_RE.test(String(ctx.params.id).trim())) return json({ records: [] });
      params.push(ctx.params.id);
      where += ` and id = $${params.length}`;
    }
    // A record a signed-in member made is theirs: a member reads only their
    // own instruments; the owner reads every one; the platform only the
    // owner's own — never a member's.
    if (viewer.kind === "member") {
      params.push(viewer.member.id);
      where += ` and member_id = $${params.length}`;
    } else if (viewer.kind !== "owner") {
      where += " and member_id is null";
    }
    const records = await ctx.db.query(
      `select id, "name", "case_id", "type", "amount"::float8 as "amount", "issuer", "issue_date", "image", "currency", created_at
         from "app_instruments"
        where ${where}
        order by created_at desc, id desc
        limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, page.limit, page.offset],
    );
    for (const record of records) granted(ctx, record);
    return json({ records });
  },
});
