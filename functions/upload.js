/* {
  "function-description": {
    "title": "Upload",
    "description": "The editor's upload — POST api/upload, multipart: a `file` part and `field` naming the record field it is for as <entity>.<field> (instruments.image; any other answers 400). Stores the file where its field declares (the plan's `access`) in the workspace's connected Storage service: a PRIVATE field's in its private area — its bytes reach only the workspace's own people and, with a grant a function minted for them, a visitor the gate or sign-in of a space connected to that Storage service admitted, never an anonymous one — a PUBLIC field's in its library. It answers 201 { ref, name, uploadedAt, renditions } — `ref` is the platform's AssetRef ({ spaceId, hash, type, width?, height? }) to the stored bytes, `name` the name it was uploaded under and `uploadedAt` when; the record's field stores { ref, name, uploadedAt } (an images or files list holds it as an item, with its caption). Identical bytes are stored once, so the name and time belong to the upload, never to the stored file. The answered ref carries a short-lived `grant` for the uploader — as every ref the app's functions answer does — which assetUrl puts on the URL; the manager never stores it. An image field (or an images list) takes image/jpeg, image/png, image/webp, image/gif, image/avif; a file field (or a files list) those plus documents (PDF, text, CSV, Office, zip). One file a call — a list field uploads each of its files in turn. Never SVG or HTML. At most 10 MB (413 above it, 415 for a refused type). Without a connected Storage service (or with several and none titled \"Storage\"), or for a private field when that service keeps no private area, it answers 409 and stores nothing. GET api/upload?files=<id>,<id> (at most 50; a file's id is its ref's spaceId and hash joined by \"/\") answers { files: { <id>: { type, size } | null } } — what each file's bytes are, from the store's record, null for an id that isn't a file of the connected store (its private area or its library). A signed-in member is told a PRIVATE area's file only with its grant, sent as &grants=<grant>,<grant> in the ids' order (the grant on the ref a row they may see answered); without one that id answers null, as a file the store doesn't hold. PUBLIC behind the space's member gate: the management UI calls it with the workspace key, and a signed-in member reaches it too, to attach files to their own records; anyone else gets a 401.",
    "public": true,
    "exported": false,
    "signedIn": true
  }
} */

import { route, json, readBody, HttpError, connectedStorageServices } from "../system/serverless";

// Each upload field, as <entity>.<field>: what it accepts — an "image" the
// app shows, or a "file" (a document) it links to; a list field (images,
// files) accepts its single kind's types, one file a call — and where its
// files land, as the app's plan declares: "private" (the store's private
// area) or "public" (its library).
const FIELDS = {
  "instruments.image": { kind: "image", access: "private" },
};

// What each kind accepts. Deliberately NO image/svg+xml and no text/html: an
// SVG or an HTML page is a document that can carry script, and these bytes
// are served back to whoever opens the app.
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];
const DOCUMENT_TYPES = [
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
  "application/x-zip-compressed",
];
const ACCEPTS = { image: IMAGE_TYPES, file: [...IMAGE_TYPES, ...DOCUMENT_TYPES] };
// The type a file is judged by when the browser sent none (or only the
// generic octet-stream): its extension's.
const TYPE_BY_EXTENSION = {"jpg":"image/jpeg","jpeg":"image/jpeg","png":"image/png","webp":"image/webp","gif":"image/gif","avif":"image/avif","pdf":"application/pdf","txt":"text/plain","csv":"text/csv","doc":"application/msword","docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document","xls":"application/vnd.ms-excel","xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","ppt":"application/vnd.ms-powerpoint","pptx":"application/vnd.openxmlformats-officedocument.presentationml.presentation","zip":"application/zip"};

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB — a photo or a document, not an archive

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

// The connected Storage service the upload lands in. The connection is the
// PREREQUISITE, checked before the body is read: no key may exist without its
// file standing in a store. The sole connection wins, else the one titled
// "Storage" (the workspace's default store). The 409's message is the fix.
function storeFor(ctx) {
  viewerOf(ctx);
  const services = connectedStorageServices(ctx);
  if (services.length === 0) {
    throw new HttpError(
      "No Storage service is connected — connect one on this app's Services tab, then upload again.",
      409,
    );
  }
  if (services.length === 1) return services[0];
  const canonical = services.find((s) => s.title === "Storage");
  if (canonical) return canonical;
  throw new HttpError("Several Storage services are connected — keep one connected to this app.", 409);
}

// Where a field's files land, as FIELDS declares it: the store's library, or
// its PRIVATE area, whose bytes reach only the workspace's own people and,
// with a grant a function minted for them, a visitor the gate or sign-in of a
// space connected to the store admitted. A private
// field never lands anywhere else: a store that keeps no private area (its
// refusal is a 409 whose message says why) or a lib from before the area
// stores nothing.
async function landing(store, access) {
  if (access === "public") return { spaceId: store.spaceId, storage: store.storage };
  if (typeof store.storage.private !== "function") {
    throw new HttpError("This app's library can't keep private files — update it, then upload again.", 501);
  }
  try {
    return await store.storage.private();
  } catch (err) {
    if (err && err.status === 409) throw new HttpError(err.message, 409);
    throw err;
  }
}

// The store a file id names: the connected store's library or, when a field
// keeps private files, its private area — no other.
const KEEPS_PRIVATE = true;
async function storageOf(store, spaceId) {
  if (spaceId === store.spaceId) return store.storage;
  if (!KEEPS_PRIVATE) return null;
  const area = await landing(store, "private").catch(() => null);
  return area && area.spaceId === spaceId ? area.storage : null;
}

// A file's id in a facts read: its ref's spaceId and hash joined by "/". The
// read describes only files of the connected store.
const FILE_ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{32})$/;
const FACTS_MAX = 50;

export default route({
  // GET api/upload?files=<id>,<id> — what each file's bytes are (its type and
  // byte size), read from the store's own record of the file. Never a name or
  // an upload time: identical bytes are stored once, so the store's record
  // carries whichever upload came first — the record's field keeps its own.
  // An id of another store, a malformed one, or one naming no file answers
  // null.
  //
  // A PRIVATE area's file is described only to a viewer who may open it: the
  // owner, or a signed-in member who holds a grant for it — the grant a row
  // they may see handed them, sent beside the ids as ?grants=<grant>,<grant>
  // in the ids' order (ctx.assetGrantHeld checks it; an id sent twice is held
  // when any of its grants is). A member without one
  // gets null, the answer for a file the store does not hold, so the read
  // never says whether another member's file exists, and the store is not
  // asked. A library's file needs no grant. (Already-built apps from before
  // this check: TODO(sqsp/forma#6847).)
  async GET(_request, ctx) {
    const store = storeFor(ctx);
    // Anyone but the owner or the platform: a member, and any viewer kind a
    // later host names, is told a private file only with its grant.
    const member = ctx.viewer.kind !== "owner" && ctx.viewer.kind !== "platform";
    const sent = String(ctx.params.grants ?? "").split(",");
    const grants = new Map();
    String(ctx.params.files ?? "")
      .split(",")
      .forEach((name, i) => {
        const id = name.trim();
        const grant = (sent[i] ?? "").trim();
        if (!id) return;
        if (!grants.has(id)) grants.set(id, []);
        if (grant) grants.get(id).push(grant);
      });
    const ids = [...grants.keys()];
    if (ids.length === 0 || ids.length > FACTS_MAX) {
      throw new HttpError(`Send 1 to ${FACTS_MAX} file ids as ?files=<id>,<id>.`, 400);
    }
    const holds = (spaceId, hash, grant) =>
      typeof ctx.assetGrantHeld === "function" &&
      ctx.assetGrantHeld(spaceId, hash, grant) === true;
    const facts = await Promise.all(
      ids.map(async (id) => {
        const m = FILE_ID.exec(id);
        if (!m) return null;
        // Before the store is asked anything: a member's id outside the
        // library is answered from the grant alone.
        const inArea = m[1] !== store.spaceId;
        if (member && inArea && !grants.get(id).some((g) => holds(m[1], m[2], g))) return null;
        const storage = await storageOf(store, m[1]);
        if (!storage) return null;
        const file = await storage.getFile(m[2]);
        return file ? { type: file.type, size: file.size } : null;
      }),
    );
    return json({ files: Object.fromEntries(ids.map((id, i) => [id, facts[i]])) });
  },

  // POST api/upload — store one file, answer its upload.
  async POST(request, ctx) {
    const store = storeFor(ctx);
    const body = await readBody(request);
    // The kind decides what is accepted, so a field this app doesn't have is
    // refused rather than judged as some other field.
    if (typeof body.field !== "string" || !Object.hasOwn(FIELDS, body.field)) {
      throw new HttpError(
        `Unknown upload field — send \`field\` as one of: ${Object.keys(FIELDS).join(", ")}.`,
        400,
      );
    }
    const { kind, access } = FIELDS[body.field];
    const file = body.file;
    // readBody folds a multipart file part through as a File (duck-typed —
    // the sandbox global may differ from instanceof File).
    if (!file || typeof file.arrayBuffer !== "function") {
      throw new HttpError("Send the file as a multipart `file` part.", 400);
    }
    const extension = String(file.name || "").split(".").pop().toLowerCase();
    // A browser that knows no type sends none, or the generic octet-stream.
    const sent = file.type === "application/octet-stream" ? "" : file.type;
    const type = sent || (Object.hasOwn(TYPE_BY_EXTENSION, extension) ? TYPE_BY_EXTENSION[extension] : "");
    if (!ACCEPTS[kind].includes(type)) {
      throw new HttpError(
        kind === "image"
          ? `That isn't a photo this app accepts (${type || "unknown type"}) — use a JPEG, PNG, WebP, GIF or AVIF.`
          : `That file type isn't accepted (${type || "unknown type"}) — use a PDF, an image, a text or Office document, or a zip.`,
        415,
      );
    }
    if (file.size > MAX_BYTES) {
      const size = (file.size / (1024 * 1024)).toFixed(1);
      throw new HttpError(`That file is too large (${size} MB) — the limit is 10 MB.`, 413);
    }
    // The original filename names this upload — sanitized to a valid object
    // key (no slashes; no leading dot or space, trailing space trimmed) and
    // cut to 100 characters with its extension kept (plan.ts
    // `uploadName`, restated). The store keeps the first name its bytes
    // arrived under, so the answer carries this one.
    const clean = String(file.name || "")
      .replace(/[\\/]/g, "-")
      .replace(/^[.\s]+/, "")
      .trimEnd();
    const ext = clean.length > 100 ? (/\.[A-Za-z0-9]{1,7}$/.exec(clean)?.[0] ?? "") : "";
    const name =
      (clean.length > 100 ? `${clean.slice(0, 100 - ext.length).trimEnd()}${ext}` : clean) ||
      "upload";
    // putFile keeps a Blob's OWN type, so the bytes are re-wrapped under the
    // type judged here — else a typeless PDF is stored as octet-stream.
    const bytes = new Blob([await file.arrayBuffer()], { type });
    const area = await landing(store, access);
    const stored = await area.storage.putFile(name, bytes, type);
    // The ref carries only what the bytes decide (the model's toAssetRef
    // rule): the store, the hash, the type, an image's pixel size. The name
    // and the time ride beside it — they are this upload's own.
    const ref = { spaceId: area.spaceId, hash: stored.hash, type: stored.type };
    if (typeof stored.width === "number") ref.width = stored.width;
    if (typeof stored.height === "number") ref.height = stored.height;
    // The answer's ref carries a short-lived grant for this viewer, as every
    // ref the app's functions answer does (ctx.assetGrant) — never stored.
    const grant = typeof ctx.assetGrant === "function" ? ctx.assetGrant(ref.spaceId, ref.hash) : null;
    if (typeof grant === "string") ref.grant = grant;
    const uploadedAt = new Date().toISOString();
    return json({ ref, name, uploadedAt, renditions: stored.variants }, { status: 201 });
  },
});
// app-composer:generated sha256:6ce0710a174d9599b93e83e4f9137fd380a3ee1917cb50f4ee2df837534726f2
