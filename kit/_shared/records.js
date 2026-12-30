// App Kit — the kit's RECORD HELPERS: the shared reads of a data model and
// its records. Plain ESM, no JSX: copied into every web app beside kit.js
// (kit/_shared/records.js — new-writer.ts), so the kit and the app's own
// views read the model the same way. A model is one ENTITY of the build plan
// (src/app-kit/builder/plan.ts):
// a record noun and fields — `{ name, type, label, to?, required?, options?,
// optionLabels?, workflow?, hidden?, ahead?, perUnit?, per? }` in display order, the
// first field that is not a link the record's title. A LINK field (`ref`: one
// linked record's id; `refs`: an array of them) names its entity in `to`, and
// a block shows the linked
// record's TITLE through `links` — every entity's `{ model, records }` by
// name, the runtime prop the composed app hands every block. An `image` or
// `file` field's value is an UPLOAD — `{ ref, name, uploadedAt }` (`isUpload`):
// the stored bytes' AssetRef, rendered through `assetUrl`, and beside it the
// name the file was uploaded under and when; an `images` or `files` field's
// an ORDERED list of uploads with their captions, the first image the
// record's cover (`uploadItemsOf` reads either as items). The name and time
// are the upload's own — identical bytes are stored once, under whichever
// upload came first — so they are never read off the store; a file's size
// is, through `assetMeta`. A model whose first field that is not
// a link is a `file` is FILE-FIRST (`fileFirstField`): the record IS that
// document, and its title is the text field the file's name fills.

import { useEffect, useRef, useState } from "react";

// The helpers an app's OWN code calls (`dayOf`, `localWallClock`,
// `instantOf`, `assetUrl`) carry JSDoc types: a build type-checks the app
// (server/app-builder/ui-typecheck.ts), and an untyped helper reads as
// "anything goes", so a wrong call would ship.

/** @typedef {{ name: string, type: string }} Field — a model field, as far
 *  as the typed helpers read it. */

/** Whether a field is a LINK to another entity's records. */
export function isLinkField(field) {
  return field.type === "ref" || field.type === "refs";
}

/** Whether a field holds a NUMBER — a count, an amount or a year: it sorts
 *  as a number, aligns as one, and rides the wire as one. */
export function isNumericField(field) {
  return field.type === "number" || field.type === "money" || field.type === "year";
}

/** The field that names a record — the first one that is neither a link nor
 *  an upload (a stored file is not a name). */
export function titleField(model) {
  return model.fields.find((f) => !isLinkField(f) && !isUploadField(f)) ?? model.fields[0];
}

/** The words that describe a record — its first long-text field that is not
 *  its title — or null. The table, the cards and the board show it beside
 *  the title, so a record titled by a date or a name still says what it
 *  is. */
export function bodyField(model) {
  const title = titleField(model);
  return model.fields.find((f) => f.type === "longtext" && f !== title) ?? null;
}

/** The app's ONE status workflow, or null. */
export function workflowField(model) {
  return model.fields.find((f) => f.workflow) ?? null;
}

/** Whether a field holds a day or a moment — a `date` or a `datetime`. */
function isDateField(field) {
  return field.type === "date" || field.type === "datetime";
}

/** The first date or datetime field, or null. */
export function dateField(model) {
  return model.fields.find(isDateField) ?? null;
}

/** The first money field, or null. */
export function moneyField(model) {
  return model.fields.find((f) => f.type === "money") ?? null;
}

/** The first image field (an uploaded photo the app shows, or a set of
 *  them — the first is the cover), or null. */
export function imageField(model) {
  return model.fields.find(isPhotoField) ?? null;
}

/** The model's first FILE field (a document, or a set of them), or null —
 *  what a browse block links to with an "Open File" action. */
export function fileField(model) {
  return model.fields.find((f) => f.type === "file" || f.type === "files") ?? null;
}

/** A FILE-FIRST model's document field — its first field that is not a
 *  link, when that is a `file` — or null. The record IS that file: it is
 *  required, and the title (the text field after it) defaults to the file's
 *  name. The plan's own rule (src/app-kit/builder/plan.ts `fileFirstField`),
 *  restated for the blocks. */
export function fileFirstField(model) {
  const lead = model.fields.find((f) => !isLinkField(f));
  return lead?.type === "file" ? lead : null;
}

/** A filename's extension WITH its dot (".pdf"), or "" — only a tail that
 *  reads as one: one to seven letters and digits, at least one a letter,
 *  after a dot that isn't the first character. So "Version 1.5", "Invoice
 *  no. 12", "Smith Jr." and ".env" have none. */
const EXTENSION = /\.(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{1,7}$/;
export function extensionOf(name) {
  const text = String(name ?? "").trim();
  const m = EXTENSION.exec(text);
  return m && m.index > 0 ? m[0] : "";
}

/** The title a dropped file gives its record — its name without the
 *  extension ("Q3 Statement.pdf" → "Q3 Statement"); a name with no
 *  extension (`extensionOf`) keeps itself. */
export function titleFromFilename(name) {
  const text = String(name ?? "").trim();
  const ext = extensionOf(text);
  return ext ? text.slice(0, -ext.length).trim() : text;
}

/** The field a record is FILED under — the first choice field that is not
 *  the workflow (a document's category, a resource's topic), or null. */
export function categoryField(model) {
  return model.fields.find((f) => f.type === "select" && !f.workflow) ?? null;
}

/** What each upload kind's chooser offers — the generated upload function
 *  (functions/upload.js) is the judge; this only narrows the OS picker. */
export const UPLOAD_ACCEPT = {
  image: "image/jpeg,image/png,image/webp,image/gif,image/avif",
  file: "image/jpeg,image/png,image/webp,image/gif,image/avif,application/pdf,text/plain,text/csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip",
};

/** An upload field — an `image` or a `file` (a document), or an ordered list
 *  of either (`images`, `files`): its value is uploads (`isUpload`). */
export function isUploadField(field) {
  return (
    field.type === "image" ||
    field.type === "file" ||
    field.type === "images" ||
    field.type === "files"
  );
}

/** A LIST upload field — `images` or `files`: an ordered array of
 *  `{ ref, name, uploadedAt, caption }` items. */
export function isUploadListField(field) {
  return field.type === "images" || field.type === "files";
}

/** An upload field that holds PHOTOS — `image` or `images`; the others hold
 *  documents. */
export function isPhotoField(field) {
  return field.type === "image" || field.type === "images";
}

const ASSET_SPACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ASSET_HASH = /^[0-9a-f]{32}$/;

/** The query parameter a file's GRANT rides on the asset route — the
 *  short-lived pass the app's functions set on every ref they answer
 *  (`ref.grant`; src/lib/security/asset-grant.ts `ASSET_GRANT_PARAM`,
 *  restated). Exported as the mark that this copy of the kit sends grants:
 *  `webapp_add_field` adds a private upload only to an app whose kit carries
 *  it (server/app-builder/add-field.ts `kitSendsGrants`). */
export const ASSET_GRANT_PARAM = "g";

/** Whether a value is an AssetRef — `{ spaceId, hash, type, width?, height? }`,
 *  the reference an upload holds to its stored bytes. The model's isAssetRef
 *  (src/forma-model/asset), restated: a kit file imports nothing of ours. */
export function isAssetRef(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return (
    typeof value.spaceId === "string" &&
    ASSET_SPACE_ID.test(value.spaceId) &&
    typeof value.hash === "string" &&
    ASSET_HASH.test(value.hash) &&
    typeof value.type === "string" &&
    value.type !== "" &&
    (value.width === undefined || typeof value.width === "number") &&
    (value.height === undefined || typeof value.height === "number")
  );
}

/** Whether a value is an UPLOAD — `{ ref, name, uploadedAt }`, the ONE value
 *  an `image` or `file` field holds (the generated manage function's `asset`
 *  fold refuses anything else): the ref to the stored bytes, and the name the
 *  file was uploaded under and when, which are this upload's own. */
export function isUpload(value) {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    isAssetRef(value.ref) &&
    typeof value.name === "string" &&
    value.name !== "" &&
    typeof value.uploadedAt === "string"
  );
}

/** The upload a field stores, from the upload function's answer (`{ ref,
 *  name, uploadedAt, renditions }`) — its own three keys, nothing else. */
export function uploadFrom(answer) {
  return { ref: answer.ref, name: answer.name, uploadedAt: answer.uploadedAt };
}

/** A ref's FILE ID — its `spaceId` and `hash` joined by `/`: how a facts read
 *  names a file and how the facts cache keys it. Request plumbing only — no
 *  column stores it. "" for anything that is not a ref. */
export function fileId(ref) {
  return isAssetRef(ref) ? `${ref.spaceId}/${ref.hash}` : "";
}

/** A ref's URL on the platform's asset route — the ONE place a block (or the
 *  app's own code) spells it. RELATIVE, so it resolves under whatever prefix
 *  the app is served at (the editor preview, the published host), and the
 *  route runs the space's own gate. `width` asks for the closest downscaled
 *  rendition of an image (the store renders 2000, 1000, 500 and 200). A ref a
 *  function answered carries a short-lived `grant` for its viewer, which a
 *  gated host asks for before it serves a private file: it rides as
 *  `ASSET_GRANT_PARAM`. "" for anything that is not a ref, so a stored slip
 *  never becomes a link. */
/** @param {any} ref @param {number} [width] @returns {string} */
export function assetUrl(ref, width) {
  if (!isAssetRef(ref)) return "";
  const query = new URLSearchParams();
  if (width) query.set("w", String(width));
  if (typeof ref.grant === "string" && ref.grant !== "") query.set(ASSET_GRANT_PARAM, ref.grant);
  const search = query.toString();
  return `-/asset/${ref.spaceId}/${ref.hash}${search ? `?${search}` : ""}`;
}

// ── A stored file's FACTS ─────────────────────────────────────────────────
//
// The field holds the upload — its ref, name and time; what the bytes ARE
// (their type and byte size) lives in the store's record of them, read
// through the app's upload function (`api.files(refs)` — GET
// api/upload?files=). ONE read per file per page load: a file is
// content-addressed, so its facts never change and every block shares the
// cache. Files asked for in the same tick ride one request, a page of
// FACTS_PAGE at a time.

/** Files per facts read — the upload function's cap (UPLOAD_FACTS_MAX in
 *  server/app-builder/generate.ts; records.links.test.ts holds them equal). */
export const FACTS_PAGE = 50;

const factsById = new Map();
/** EVERY grant (`""` when absent) that got a cached `null` in `factsById`, so
 *  a later ref carrying a grant not yet tried asks again while every ref
 *  already answered stays settled: two rows holding one file under different
 *  grants each ask once, never in turn for ever. */
const nullGrantsById = new Map();
const factsInFlight = new Map();
let factsQueue = null;

const refGrant = (ref) =>
  ref && typeof ref === "object" && typeof ref.grant === "string" ? ref.grant : "";

function hasFactsFor(key, ref) {
  if (!factsById.has(key)) return false;
  if (factsById.get(key) !== null) return true;
  const grant = refGrant(ref);
  return !grant || nullGrantsById.get(key)?.has(grant) === true;
}

/** A ref's facts as already read: `{ type, size }`, null when the store has
 *  no such file, undefined while unread. */
export function assetFacts(ref) {
  return factsById.get(fileId(ref));
}

/** A ref's facts — `{ type, size }`, or null for a file the store doesn't
 *  describe (or an api without the read). A refused read resolves null
 *  without caching, so a later render asks again; a null from a missing or
 *  expired grant asks again once a ref carries a fresh grant. */
export function assetMeta(api, ref) {
  const key = fileId(ref);
  if (!key || typeof api?.files !== "function") return Promise.resolve(null);
  if (hasFactsFor(key, ref)) return Promise.resolve(factsById.get(key));
  const pending = factsInFlight.get(key);
  if (pending) {
    const queued = factsQueue?.waiting.get(key);
    if (queued && !refGrant(queued.ref) && refGrant(ref)) queued.ref = ref;
    // The shared read went out under another ref's grant: when it is told
    // nothing, a caller whose own grant was not the one refused asks with it.
    return pending.then((facts) =>
      facts === null && factsById.has(key) && !hasFactsFor(key, ref) ? assetMeta(api, ref) : facts,
    );
  }
  const asked = new Promise((resolve) => {
    // One read per tick, through the first caller's `api`: every entity's
    // `files` is the same upload function, so whichever api asks is fine.
    if (!factsQueue) {
      factsQueue = { api, waiting: new Map() };
      queueMicrotask(flushFacts);
    }
    factsQueue.waiting.set(key, { ref, resolve });
  });
  factsInFlight.set(key, asked);
  return asked;
}

async function flushFacts() {
  const { api, waiting } = factsQueue;
  factsQueue = null;
  const keys = [...waiting.keys()];
  for (let i = 0; i < keys.length; i += FACTS_PAGE) {
    const page = keys.slice(i, i + FACTS_PAGE);
    let files = null;
    try {
      files = (await api.files(page.map((key) => waiting.get(key).ref)))?.files ?? {};
    } catch {
      // Refused or unreachable: each chip shows no size.
    }
    for (const key of page) {
      const entry = waiting.get(key);
      const facts = files ? factsOf(files[key]) : null;
      if (files) {
        factsById.set(key, facts);
        if (facts === null) {
          if (!nullGrantsById.has(key)) nullGrantsById.set(key, new Set());
          nullGrantsById.get(key).add(refGrant(entry.ref));
        } else nullGrantsById.delete(key);
      }
      factsInFlight.delete(key);
      entry.resolve(facts);
    }
  }
}

function factsOf(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    type: typeof raw.type === "string" ? raw.type : "",
    size: typeof raw.size === "number" ? raw.size : null,
  };
}

/** A block's read of one ref's facts — undefined while it loads, null when
 *  the store has none, the facts once read. Re-renders when they land. Keyed
 *  by the file id (and re-run when a fresh grant arrives for a null entry),
 *  so a reload's fresh ref object reads the same cache. */
export function useAssetMeta(api, ref) {
  const [, landed] = useState(0);
  const key = fileId(ref);
  const grant = refGrant(ref);
  // The latest ref, read by the effect: a new object naming the same file is
  // the same read, unless a fresh grant arrived for a previously null entry.
  const latest = useRef(ref);
  latest.current = ref;
  useEffect(() => {
    if (!key || typeof api?.files !== "function" || hasFactsFor(key, latest.current)) {
      return undefined;
    }
    let live = true;
    assetMeta(api, latest.current).then(() => {
      if (live) landed((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [api, key, grant]);
  return key ? factsById.get(key) : null;
}

/** Read the facts of EVERY file the rows hold in the given fields — a list
 *  field's every item — not just the rows a paginated block has on screen —
 *  so a sort over all rows can order them by size. Answers a count that
 *  changes each time a batch of facts lands, for a block to key its memos
 *  on. */
export function useRowsFacts(api, fields, records) {
  const [read, landed] = useState(0);
  const ids = [];
  const refs = [];
  for (const r of records) {
    for (const f of fields) {
      for (const { ref } of uploadItemsOf(f, r[f.name])) {
        const id = fileId(ref);
        if (id && !hasFactsFor(id, ref)) {
          const grant = refGrant(ref);
          ids.push(grant ? `${id}:${grant}` : id);
          refs.push(ref);
        }
      }
    }
  }
  const wanted = ids.join(",");
  const latest = useRef(refs);
  latest.current = refs;
  useEffect(() => {
    if (!wanted || typeof api?.files !== "function") return undefined;
    let live = true;
    Promise.all(latest.current.map((ref) => assetMeta(api, ref))).then(() => {
      if (live) landed((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [api, wanted]);
  return read;
}

/** The props a pristine FileChip takes for one stored file — an item of
 *  `uploadItemsOf`: its own name (`fallback` for an item without one), its
 *  size once its facts are read. The type falls back to the ref's own. A
 *  list item's `caption` — the person's own label for it ("Signed lease") —
 *  names the chip over the filename. */
export function fileChipProps(item, facts, fallback) {
  return {
    name: item?.caption || item?.name || fallback,
    type: facts?.type || item?.ref?.type || undefined,
    size: facts?.size ?? null,
    href: assetUrl(item?.ref),
  };
}

// ── A cell that would print code ──────────────────────────────────────────

/** What an empty or unreadable cell shows — a quiet dash, never "null". */
export const EMPTY_CELL = "—";

const reportedCells = new Set();

/** Whether a field's value is STRUCTURED data — an object or an array (a
 *  `refs` array and an upload field's upload excepted, each its field's own
 *  shape), or text that parses
 *  as one — which no cell ever prints. The first sighting per field is
 *  reported (`engine.app-kit.cell`), so a contract slip reads broken-but-
 *  calm in the app and loud in the trace. */
export function isStructuredValue(field, value) {
  if (field.type === "refs" || value === null || value === undefined) return false;
  // An upload's own shape is never code: one upload, or a list's array of
  // items (uploadItemsOf reads it).
  if (isUploadListField(field) ? Array.isArray(value) : isUploadField(field) && isUpload(value)) {
    return false;
  }
  let structured = typeof value === "object";
  if (!structured && typeof value === "string") {
    const text = value.trim();
    if (text.startsWith("{") || text.startsWith("[")) {
      try {
        const parsed = JSON.parse(text);
        structured = parsed !== null && typeof parsed === "object";
      } catch {
        structured = false;
      }
    }
  }
  if (structured && !reportedCells.has(field.name)) {
    reportedCells.add(field.name);
    console.warn("[engine.app-kit.cell] a cell holds structured data; showing a dash", {
      field: field.name,
      type: field.type,
      value: Array.isArray(value) ? "array" : typeof value,
    });
  }
  return structured;
}

/** A select option's display label — the person's own words when the field
 *  carries them (`optionLabels`: "planifie" reads "Planifié"), else derived
 *  from the token (`in_review` reads "In Review"). The builder's
 *  `statusLabel` (src/app-kit/builder/plan.ts) reads the same way. */
export function optionLabel(field, option) {
  const own = field?.optionLabels?.[option];
  if (typeof own === "string" && own) return own;
  return String(option)
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

/** What a record is called — its title field's value, else the noun. */
export function recordTitle(record, model) {
  const value = record[titleField(model).name];
  return value === undefined || value === null || value === ""
    ? model.record.singular
    : String(value);
}

const money = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});
const number = new Intl.NumberFormat();
// A year names a point in time, not a quantity: "2016", never "2,016".
const year = new Intl.NumberFormat(undefined, { useGrouping: false });
const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const moment = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

// One index per loaded records array, built on first use and reused by
// every lookup over the same load — a WeakMap, so a reload's new array gets
// a new index and the old one is collected with its rows. The table searches
// and sorts every row by its linked titles; rebuilding the index per lookup
// made that N rows × M linked records of work on the UI thread.
const linkIndexes = new WeakMap();

/** A linked entity's records by id — the index every link read goes through. */
export function linkIndex(records) {
  let byId = linkIndexes.get(records);
  if (!byId) {
    byId = new Map(records.map((r) => [String(r.id), r]));
    linkIndexes.set(records, byId);
  }
  return byId;
}

/** The records a link field may point at from `record` (null for a record
 *  not yet created) — every record of the entity it links to. A link to the
 *  record's OWN entity (a person's manager is another person: `links` hands
 *  the block its own model back) never offers the record itself, and a
 *  `ref` there — a hierarchy — none of the records under it either (its
 *  reports, their reports …), so a hierarchy can never loop. */
export function linkChoices(field, model, record, links) {
  const target = links?.[field.to];
  if (!target) return [];
  if (!record || target.model !== model) return target.records;
  const self = String(record.id);
  const under = field.type === "ref" ? recordsUnder(field, self, target.records) : new Set();
  return target.records.filter((r) => String(r.id) !== self && !under.has(String(r.id)));
}

/** The ids of every record whose `ref` chain through `field` leads up to the
 *  record `id` — the records under it in its hierarchy. */
function recordsUnder(field, id, records) {
  const children = new Map();
  for (const r of records) {
    const parent = r[field.name];
    if (parent === undefined || parent === null || parent === "") continue;
    const key = String(parent);
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(String(r.id));
  }
  const under = new Set();
  const queue = [id];
  while (queue.length > 0) {
    for (const child of children.get(queue.pop()) ?? []) {
      if (child === id || under.has(child)) continue;
      under.add(child);
      queue.push(child);
    }
  }
  return under;
}

/** The TITLES of the records a link field's value points at, in its order —
 *  one for a `ref`, any number for a `refs`. A linked id `links` doesn't hold
 *  (a row removed since the load) shows nothing, never the raw id. */
export function linkTitles(field, value, links) {
  const target = links?.[field.to];
  if (!target || value === undefined || value === null || value === "") return [];
  const byId = linkIndex(target.records);
  return (Array.isArray(value) ? value : [value])
    .map((id) => byId.get(String(id)))
    .filter(Boolean)
    .map((r) => recordTitle(r, target.model));
}

/** A cell's display text for a field's value — typed formatting, "" for
 *  nothing. A `date` rides the wire as its plain `YYYY-MM-DD` day, a
 *  `datetime` as an INSTANT (an ISO string with its offset — the column is
 *  timestamptz), shown on this browser's clock; a money amount as a number
 *  of currency units; a link as the linked records' titles (through
 *  `links`). */
export function formatValue(field, value, links) {
  if (isLinkField(field)) return linkTitles(field, value, links).join(", ");
  if (value === undefined || value === null || value === "") return "";
  if (isStructuredValue(field, value)) return "";
  switch (field.type) {
    case "money":
      return money.format(Number(value));
    case "number":
      return number.format(Number(value));
    case "year":
      return year.format(Number(value));
    case "boolean":
      return value ? "Yes" : "No";
    case "select":
      return optionLabel(field, value);
    case "date": {
      const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
      return Number.isNaN(d.getTime()) ? String(value) : day.format(d);
    }
    case "datetime": {
      const d = new Date(String(value));
      return Number.isNaN(d.getTime()) ? String(value) : moment.format(d);
    }
    case "image":
    case "file":
    case "images":
    case "files":
      // An upload is a reference, never display text — the blocks render the
      // picture or the link themselves.
      return "";
    default:
      return String(value);
  }
}

/** A single upload field's stored UPLOAD, or null — for nothing stored, and
 *  for anything that isn't an upload (a bare ref, a URL, a filename, another
 *  object), which is reported once per field the way structured data is, and
 *  shown as nothing. */
export function uploadOf(field, value) {
  if (value === undefined || value === null || value === "") return null;
  if (isUpload(value)) return value;
  if (!isStructuredValue(field, value) && !reportedCells.has(field.name)) {
    reportedCells.add(field.name);
    console.warn("[engine.app-kit.cell] an upload field holds no upload; showing a dash", {
      field: field.name,
      type: field.type,
      value: typeof value,
    });
  }
  return null;
}

/** An upload field's stored files as ITEMS — `[{ ref, name, uploadedAt,
 *  caption }]`, in the person's order: a single field's one upload (caption
 *  null), a list's items. An item that isn't one — a bare ref, a URL, an
 *  object without a ref or a name — is left out and reported once per field
 *  the way structured data is, so a slip shows as fewer files, never as
 *  code. */
export function uploadItemsOf(field, value) {
  if (!isUploadListField(field)) {
    const upload = uploadOf(field, value);
    return upload ? [{ ...upload, caption: null }] : [];
  }
  if (value === undefined || value === null) return [];
  const list = Array.isArray(value) ? value : [];
  const items = list.flatMap((item) =>
    isUpload(item)
      ? [
          {
            ref: item.ref,
            name: item.name,
            uploadedAt: item.uploadedAt,
            caption: typeof item.caption === "string" && item.caption ? item.caption : null,
          },
        ]
      : [],
  );
  if ((!Array.isArray(value) || items.length !== list.length) && !reportedCells.has(field.name)) {
    reportedCells.add(field.name);
    console.warn("[engine.app-kit.cell] an upload list holds items that are not uploads", {
      field: field.name,
      type: field.type,
      value: Array.isArray(value) ? "array" : typeof value,
    });
  }
  return items;
}

/** The record's COVER on an image field — a single field's upload's ref, a
 *  list's first item's — or null. */
export function coverRefOf(field, value) {
  return uploadItemsOf(field, value)[0]?.ref ?? null;
}

/** A table cell's text — `formatValue`, with a quiet dash where the value
 *  would print as code (an object, an array, JSON text). */
export function cellText(field, value, links) {
  const text = formatValue(field, value, links);
  return text === "" && isStructuredValue(field, value) ? EMPTY_CELL : text;
}

/** Whether `n` breaks a number or money field's bounds (`min` / `max`
 *  inclusive, `integer` a whole number): "whole", "min" or "max" — the
 *  whole-number rule first — or null when it fits. The plan's
 *  `boundBreach` restated; the generated manage function holds the same
 *  rule, so the editor refuses what the save would. */
export function boundBreach(field, n) {
  if (field.integer === true && !Number.isInteger(n)) return "whole";
  if (typeof field.min === "number" && n < field.min) return "min";
  if (typeof field.max === "number" && n > field.max) return "max";
  return null;
}

const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

/** Whether `value` is an email address the save would store: the WHATWG
 *  address grammar on a dotted domain, no "..". The stored-email rule
 *  (`emailAddressValid`, src/lib/format-validators.ts) restated; the generated
 *  manage function holds the same rule, so the editor refuses what the save
 *  would. A BLANK value is not an email address here — check blankness first
 *  (a blank optional field is fine), and leave a value the record already
 *  stores alone. */
export function isEmailAddress(value) {
  const text = String(value ?? "").trim();
  return EMAIL_RE.test(text) && !text.includes("..") && text.includes(".", text.indexOf("@"));
}

/** A typed phone with digits and dashes of ANY script folded to plain ones (the
 *  shared `foldPhone` rule restated): NFKC, each decimal digit of any script to
 *  0-9, each dash (an en dash, a Unicode hyphen, a Japanese long-vowel mark) to
 *  "-". */
function foldPhone(phone) {
  return phone
    .trim()
    .normalize("NFKC")
    .replace(/\p{Nd}/gu, (ch) => {
      // Decimal digits come in runs of ten starting at zero: count from the run's start.
      const cp = ch.codePointAt(0);
      let zero = cp;
      while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;
      return String((cp - zero) % 10);
    })
    .replace(/[\p{Pd}\u30FC]/gu, "-");
}

/** Whether `value` is a phone number the save would store: an optional
 *  leading "+", digits with spaces, dashes, dots and parentheses, an optional
 *  extension ("x12", "ext. 12", "extension 12", "#12"), 7 to 15 digits in all,
 *  40 characters at most. A BLANK value is not a phone number here — check
 *  blankness first (a blank optional field is fine). The stored-phone rule
 *  (`phoneNumberValid`, src/lib/format-validators.ts) restated; the generated
 *  manage function holds the same rule, so the editor refuses what the save
 *  would. */
export function isPhoneNumber(value) {
  if (typeof value !== "string" || value.length > 80) return false;
  const text = foldPhone(value);
  if (text.length > 40) return false;
  const body = text.replace(/ {0,40}(?:x|ext\.?|extension|#) {0,40}:? {0,40}\d{1,6}$/i, "");
  if (!/^\+?[\d ()./-]+$/.test(body)) return false;
  // The shape of a real number: it starts with + ( or a digit and ends with a
  // digit or ), never doubles a separator ("--", "..", two spaces), and holds
  // at most one pair of parentheses, hugging digits ("(617)").
  if (!/^[+(\d]/.test(body) || !/[\d)]$/.test(body) || /([ ./-])\1/.test(body)) return false;
  const opens = (body.match(/\(/g) ?? []).length;
  const closes = (body.match(/\)/g) ?? []).length;
  if (opens !== closes || opens > 1 || (opens === 1 && !/\(\d+\)/.test(body))) return false;
  const digits = body.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 15;
}

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d)/i;
const DOTTED_HOST = /^[^.]+\.[^.]/;

/** Whether `value` is a web address the save would store: http or https on a
 *  dotted host, with or without its scheme ("example.com" counts), no space or
 *  control character inside. The plan's `webAddress` rule restated
 *  (src/app-kit/builder/plan.ts); the generated manage function holds the
 *  same rule, so the editor refuses what the save would. A BLANK value is not a
 *  web address here — check blankness first (a blank optional field is fine),
 *  and leave a value the record already stores alone. */
export function isWebAddress(value) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (text === "" || /[\s\p{Cc}]/u.test(text)) return false;
  const full = text.startsWith("//")
    ? `https:${text}`
    : URL_SCHEME.test(text)
      ? text
      : `https://${text}`;
  let url;
  try {
    url = new URL(full);
  } catch {
    return false;
  }
  return (url.protocol === "http:" || url.protocol === "https:") && DOTTED_HOST.test(url.hostname);
}

/** Copy with the model's nouns filled in — `{{record}}` the singular,
 *  `{{records}}` the plural. Words a block prints, never a wire key. */
export function words(text, model) {
  return String(text ?? "")
    .replaceAll("{{records}}", model.record.plural)
    .replaceAll("{{record}}", model.record.singular);
}

/** Copy printed beside a COUNT — `words`, with `{{records}}` agreeing in
 *  number: the singular for one ("1 Plant"), the plural otherwise. */
export function countWords(text, model, count) {
  const own = String(text ?? "");
  return words(count === 1 ? own.replaceAll("{{records}}", "{{record}}") : own, model);
}

/** A record's date on a date/datetime field as a plain `YYYY-MM-DD` day,
 *  or null when it carries none. A `date` IS its day, read as written; a
 *  `datetime` is an instant, so its day is the one THIS browser's clock
 *  reads it on — 9 PM in New York is the next day in UTC, and slicing the
 *  wire string would file it there. `field` is the model field, or just
 *  the column's name (`dayOf(r, "reserved_at")`) — then the value says
 *  which it is: a plain `YYYY-MM-DD` is a date, anything else an instant. */
/** @param {Record<string, any>} record @param {Field | string} field @returns {string | null} */
export function dayOf(record, field) {
  const name = typeof field === "string" ? field : field.name;
  const raw = record[name];
  if (raw === undefined || raw === null || raw === "") return null;
  const isDatetime =
    typeof field === "string" ? !/^\d{4}-\d\d-\d\d$/.test(String(raw)) : field.type === "datetime";
  if (!isDatetime) return String(raw).slice(0, 10);
  const wall = localWallClock(raw);
  return wall ? wall.slice(0, 10) : null;
}

/** A `datetime` value (an instant on the wire) as this browser's local wall
 *  clock, `YYYY-MM-DDTHH:mm` — the grammar the editor's DateTimeField holds
 *  and the calendar's day and time read. "" for nothing or no real moment. */
/** @param {unknown} value @returns {string} */
export function localWallClock(value) {
  if (value === undefined || value === null || value === "") return "";
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${String(d.getFullYear()).padStart(4, "0")}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

/** The inverse: a local wall clock (`YYYY-MM-DDTHH:mm`, what the editor's
 *  DateTimeField emits) as the INSTANT it names on this browser's clock —
 *  the offset-carrying ISO string a `datetime` write sends, because a
 *  zone-less time means a different moment to every reader (the app's
 *  function refuses one). "" for nothing or no real moment. Given the
 *  `stored` instant the wall clock was opened from, an unchanged wall clock
 *  answers that instant itself: a wall clock in the hour a fall-back repeats
 *  names two instants, and re-reading it would move an untouched value. */
/** @param {unknown} wall @param {unknown} [stored] @returns {string} */
export function instantOf(wall, stored) {
  if (wall === undefined || wall === null || String(wall).trim() === "") return "";
  const w = String(wall).trim();
  if (stored && localWallClock(stored) === w) return new Date(String(stored)).toISOString();
  const d = new Date(w);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

/** The date field "due this week" counts over — the first date or datetime
 *  the plan marks `ahead` (a due date, an appointment), or null. A date that
 *  records what already happened (last watered, bought on) is never counted
 *  as coming up. */
export function upcomingField(model) {
  return model.fields.find((f) => f.ahead && isDateField(f)) ?? null;
}

/** The money field a block TOTALS — the first one the plan marks neither
 *  `perUnit` nor `per`, or null: a price for one of something (per bottle,
 *  per hour) sums to nothing anyone wants. */
export function totalField(model) {
  return model.fields.find((f) => f.type === "money" && !f.perUnit && !f.per) ?? null;
}

/** The records a block's FIGURES read — all but those resting in the
 *  workflow's `hidden` stage (archived, discontinued, cancelled): a record
 *  out of the flow is neither counted, totaled nor due. */
export function inFlow(model, records) {
  const workflow = workflowField(model);
  if (!workflow?.hidden) return records;
  return records.filter((r) => r[workflow.name] !== workflow.hidden);
}

/** The price a block totals as price × count — the first money field whose
 *  `per` names a `number` field of the model (a wine's price per bottle and
 *  its `bottles`), as `{ price, count }`, or null. */
export function extendedFields(model) {
  for (const price of model.fields) {
    if (price.type !== "money" || !price.per) continue;
    const count = model.fields.find((f) => f.name === price.per && f.type === "number");
    if (count) return { price, count };
  }
  return null;
}

/** Σ(price × count) over the records — the cellar's value. A record missing
 *  either number adds nothing. */
export function extendedTotal(records, { price, count }) {
  return records.reduce(
    (n, r) => n + (Number(r[price.name]) || 0) * (Number(r[count.name]) || 0),
    0,
  );
}

/** How many records fall due on a date field within the next `days` days,
 *  today included — the "due this week" figure, one read for every block
 *  that shows it. */
export function dueWithin(records, field, days) {
  const from = dayKey(0);
  const to = dayKey(days);
  return records.filter((r) => {
    const day = dayOf(r, field);
    return day !== null && day >= from && day < to;
  }).length;
}

/** Whether a record's day on a date field falls in a NAMED range counted
 *  from today — the narrowing a screen named for a time ("Overdue", "Today",
 *  "This Week", "Upcoming") stands over: `past` is before today, `today` is
 *  today, `week` is today through the six days after it, `upcoming` is today
 *  onward. A record with no date is in none of them. */
export function inDateRange(record, field, range) {
  const day = dayOf(record, field);
  if (day === null) return false;
  switch (range) {
    case "past":
      return day < dayKey(0);
    case "today":
      return day === dayKey(0);
    case "week":
      return day >= dayKey(0) && day <= dayKey(6);
    case "upcoming":
      return day >= dayKey(0);
    default:
      return false;
  }
}

// Today plus `offset` days as a local YYYY-MM-DD key — the plain-day grammar
// `dayOf` reads, so the window compares as text.
function dayKey(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The screen clock token — the viewer's local day and wake count when a
 *  screen has a relative date condition, or null when its view is constant.
 *  The effect schedules one calendar-midnight wake and catches up when a tab
 *  resumes, including a timezone change that keeps the same local date. */
export function useScreenClock(model, screen) {
  const relative = (screen.filter ?? []).some((condition) => {
    const field = model.fields.find((candidate) => candidate.name === condition.field);
    if (!field || typeof condition.value !== "string") return false;
    if (field.type === "date" || field.type === "datetime") {
      return ["today", "this_week", "this_month", "this_year"].includes(condition.value);
    }
    return isNumericField(field) && condition.value === "this_year";
  });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!relative) return;
    let timer = null;
    const schedule = () => {
      if (timer !== null) window.clearTimeout(timer);
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(refresh, Math.max(0, midnight.getTime() - now.getTime()));
    };
    const refresh = () => {
      setTick((tick) => tick + 1);
      schedule();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    schedule();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [relative]);
  return relative ? `${dayKey(0)}:${tick}` : null;
}

/** Two values of one field in the field's own order — numbers as numbers,
 *  dates as moments, a yes ahead of a no, a pick-list in its options' order
 *  (low → medium → high, the workflow's stages), a link by its linked
 *  record's title (through `links`), everything else as text; an empty cell
 *  sorts last. The ONE order a screen's sort and a table column's header share. */
export function compareFieldValues(field, a, b, links) {
  if (isLinkField(field)) {
    return compareFieldValues(
      { type: "text" },
      formatValue(field, a, links),
      formatValue(field, b, links),
    );
  }
  if (isEmptyCell(a) && isEmptyCell(b)) return 0;
  if (isEmptyCell(a)) return 1;
  if (isEmptyCell(b)) return -1;
  if (isNumericField(field)) return Number(a) - Number(b);
  if (field.type === "date" || field.type === "datetime") return String(a).localeCompare(String(b));
  if (field.type === "boolean") return Number(Boolean(b)) - Number(Boolean(a));
  if (field.type === "select" && Array.isArray(field.options)) {
    // A token the options don't list sorts after every one they do.
    const rank = (v) => {
      const i = field.options.indexOf(String(v));
      return i < 0 ? field.options.length : i;
    };
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
  }
  return String(a).localeCompare(String(b), undefined, { sensitivity: "base" });
}

/** A screen's records — only those meeting EVERY condition of its `filter`,
 *  in its `sort`'s order (the plan's AppScreenFilter / AppScreenSort,
 *  src/app-kit/builder/plan.ts). A date or datetime compares, by the day
 *  `dayOf` reads, to a window of the viewer's calendar — `"today"`,
 *  `"this_week"` (from Monday), `"this_month"`, `"this_year"` (a day
 *  written into SCREENS by hand is that one day); a number, money or year to a number or
 *  `"this_year"`, the viewer's own year, or `{ field }` to that numeric
 *  field's value on the SAME record (both must be finite numbers); a
 *  pick-list to its token; a yes/no
 *  to `"true"` / `"false"`, an unset one reading as no. For constant
 *  comparisons, any other empty cell meets only `neq`. A condition or sort naming
 *  a field the model no longer carries is skipped, never a blank screen.
 *  Reads today when it runs. No sort keeps the records' own order; a
 *  direction other than `desc` is ascending, and `desc` flips the whole
 *  order the way a table header does (an empty cell then leads). */
export function screenRecords(model, screen, records, links) {
  const fieldOf = (name) => model.fields.find((f) => f.name === name) ?? null;
  const conditions = (screen.filter ?? []).flatMap((c) => {
    const field = fieldOf(c.field);
    const operandField = typeof c.value === "object" ? fieldOf(c.value.field) : null;
    return field ? [{ ...c, field, operandField }] : [];
  });
  let out = conditions.length
    ? records.filter((r) => conditions.every((c) => meets(c, r[c.field.name], r)))
    : records;
  const sortField = screen.sort ? fieldOf(screen.sort.field) : null;
  if (sortField) {
    // The table's own flip (pristine's sortRows), so a sorted table's
    // header and the screen's order agree row for row.
    const dir = screen.sort.dir === "desc" ? -1 : 1;
    out = [...out].sort(
      (a, b) => compareFieldValues(sortField, a[sortField.name], b[sortField.name], links) * dir,
    );
  }
  return out;
}

/** Whether one cell meets one screen condition. */
function meets({ field, op, value, operandField }, cell, record) {
  if (typeof value === "object") {
    if (!operandField || !isNumericField(field) || !isNumericField(operandField)) return false;
    const a = numericCell(cell);
    const b = numericCell(record[operandField.name]);
    return a !== null && b !== null && compare(op, a, b);
  }
  // A yes/no left unset is a no — the editor's switch shows it off.
  if (field.type === "boolean") return compare(op, cell === true || cell === "true", value === "true");
  if (isEmptyCell(cell)) return op === "neq";
  let a;
  let b;
  if (field.type === "date" || field.type === "datetime") {
    // The same day the calendar and the "due this week" figure read.
    const day = dayOf({ [field.name]: cell }, field);
    // A cell that isn't a day meets nothing but `neq`.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return op === "neq";
    return inWindow(op, day, dayWindow(value));
  } else if (isNumericField(field)) {
    a = Number(cell);
    b = value === "this_year" ? new Date().getFullYear() : Number(value);
    if (Number.isNaN(a) || Number.isNaN(b)) return op === "neq";
  } else {
    a = String(cell);
    b = String(value);
  }
  return compare(op, a, b);
}

/** A stored numeric cell — pg numeric strings count, missing or invalid
 *  cells do not become zero (or satisfy a field-to-field `neq`). */
function numericCell(cell) {
  if (typeof cell !== "number" && (typeof cell !== "string" || !cell.trim())) return null;
  const value = Number(cell);
  return Number.isFinite(value) ? value : null;
}

/** A day against a window `[start, end)` of plain days: `eq` falls in it,
 *  `neq` outside it, `lt` before its start, `lte` before its end, `gt` from
 *  its end on, `gte` from its start on. */
function inWindow(op, day, window) {
  const start = window[0];
  const end = window[1];
  switch (op) {
    case "eq":
      return day >= start && day < end;
    case "neq":
      return day < start || day >= end;
    case "lt":
      return day < start;
    case "lte":
      return day < end;
    case "gt":
      return day >= end;
    case "gte":
      return day >= start;
    default:
      return false;
  }
}

/** A condition's window as `[start, end)` plain days on the viewer's
 *  calendar — today, this week (from Monday), this month, this year — or a
 *  day written into SCREENS by hand, that one day. */
function dayWindow(value) {
  const now = new Date();
  const key = (d) => {
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (value) {
    case "today":
      return [dayKey(0), dayKey(1)];
    case "this_week": {
      const back = (now.getDay() + 6) % 7;
      return [dayKey(-back), dayKey(7 - back)];
    }
    case "this_month":
      return [key(new Date(y, m, 1)), key(new Date(y, m + 1, 1))];
    case "this_year":
      return [key(new Date(y, 0, 1)), key(new Date(y + 1, 0, 1))];
    default: {
      const day = String(value).slice(0, 10);
      const next = new Date(`${day}T00:00:00`);
      next.setDate(next.getDate() + 1);
      return [day, key(next)];
    }
  }
}

/** One comparison of a screen condition. An op outside the six never
 *  matches — a condition the kit can't read hides rows rather than claiming
 *  a view it doesn't apply. */
function compare(op, a, b) {
  switch (op) {
    case "eq":
      return a === b;
    case "neq":
      return a !== b;
    case "lt":
      return a < b;
    case "lte":
      return a <= b;
    case "gt":
      return a > b;
    case "gte":
      return a >= b;
    default:
      return false;
  }
}

/** Whether a cell holds no value — sorts put it last; constant neq checks
 *  empties separately, and field-to-field numeric comparisons require both values. */
function isEmptyCell(v) {
  return v === undefined || v === null || v === "";
}

/** The value of a filter pick's "no filter" row — never a stored option. */
export const ANY_OPTION = "__any__";

/** A screen's filter with nothing set. */
export const NO_FILTER = { query: "", picks: {} };

/** Whether a record passes a filter — every pick's option, and the search
 *  found in some field's display text. The ONE matching rule: the filter
 *  bar counts with it, and a composed screen narrows its other blocks with
 *  it, so the count and the list beside it always agree. */
export function matchesFilter(record, model, links, filter) {
  for (const [name, value] of Object.entries(filter.picks)) {
    if (value !== ANY_OPTION && record[name] !== value) return false;
  }
  const needle = filter.query.trim().toLowerCase();
  if (!needle) return true;
  return model.fields.some(
    (f) =>
      !isUploadField(f) && formatValue(f, record[f.name], links).toLowerCase().includes(needle),
  );
}

/** Whether any part of a filter is set. */
export function filterActive(filter) {
  return filter.query.trim() !== "" || Object.values(filter.picks).some((v) => v !== ANY_OPTION);
}

/** The record a read block shows: the screen's selection (`selected`, an id)
 *  when a list beside it picks one, else the one last opened in the screen's
 *  editor — both matched by id against the loaded rows, so an edit shows its
 *  saved values — else the first. */
export function recordInView(records, editor, selected) {
  const byId = (id) =>
    id === undefined || id === null ? null : records.find((r) => String(r.id) === String(id));
  return byId(selected) ?? byId(editor?.record?.id) ?? records[0] ?? null;
}
