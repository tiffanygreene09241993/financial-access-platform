// A web app: the KERNEL block below is the platform's plumbing, identical in
// every app and vetted byte for byte; the APP block is this app. Imports come
// only from "react", "react-dom/client", "pristine", "lucide-react" and
// "workspace-key". Fetch this space's own surfaces with RELATIVE paths ("api/…",
// never "/api/…") and navigate by hash: the app serves under a path prefix.

import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { icons as lucideIcons } from "lucide-react";
import { PristineOverlayHost } from "pristine/dialog";
// The asset-stored notice is read off the namespace, never named in the
// import: a space pinned to a pristine from before the bridge simply has no
// such export, and the app must still load there.
import * as pristinePreview from "pristine/preview";
import { NavigationIcon } from "pristine/navigation";
import { EmptyState } from "pristine/other";
import { PristineTheme, usePristineHostTheme } from "pristine/theme";
import { showErrorToast } from "pristine/toast";
import { ensureWorkspaceKey, ownerFace, resetWorkspaceKey } from "workspace-key";
import { Component } from "react";
import { Button } from "pristine/button";
import WrittenApp from "./views/App.jsx";
import { bindKernel } from "./kit.js";

// ── KERNEL ──────────────────────────────────────────────────────────────
//
// Platform plumbing. VERBATIM in every app. Author below the APP banner.

// A function said no (non-2xx, carrying its `{ error }` sentence) or the wire
// dropped (status 0). Tagged `api` so the safety net below can tell "the
// function refused" from a bug in this page. `condition` is the runtime's own
// name for a platform failure (its x-fn-condition header, e.g. "db-warming",
// "runner-starting", "db-not-connected", "access-denied"), or null.
function apiError(message, status, payload, condition = null) {
  return Object.assign(new Error(message), { api: true, status, payload, condition });
}

// The runtime's "runner-starting" is "not yet", never a verdict: the app's
// functions not answering, most often while they restart after a platform
// update. A READ waits it out — the answer's Retry-After apart, until
// `deadline` (WAIT_OUT_MS from the load's start) — before it fails; a write
// never repeats, since it may have landed.
const WAIT_OUT_MS = 60_000;

async function call(method, path, body, headers, deadline = Date.now() + WAIT_OUT_MS) {
  let resp;
  for (;;) {
    try {
      resp = await fetch(path, {
        method,
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(headers ?? {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw apiError("Couldn't reach the server — check your connection and try again.", 0);
    }
    const starting = resp.headers.get("x-fn-condition") === "runner-starting";
    const waitMs = (Number(resp.headers.get("Retry-After")) || 5) * 1000;
    if (!starting || method !== "GET" || Date.now() + waitMs > deadline) break;
    // Release the answer before asking again: an unread body holds its
    // connection, and a minute of retries would starve the tab's other calls.
    await resp.body?.cancel().catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const condition = resp.headers.get("x-fn-condition");
    throw apiError(data.error ?? `Request failed (${resp.status})`, resp.status, data, condition);
  }
  return data;
}

// A PRIVATE-surface call: call() with the owner's workspace key as Bearer.
// Each manage-<name> function is private, so a caller without the key gets a
// 401.
async function manage(method, path, body, deadline) {
  const key = await ensureWorkspaceKey();
  return call(method, path, body, key ? { Authorization: `Bearer ${key}` } : undefined, deadline);
}

// Every row of one entity: its function answers 200 at a time with `next`,
// the keyset cursor for the page after, and this follows it until it is
// null. A cursor, never an offset, so a write between two pages can't skip a
// row or repeat one. Rows are keyed by id all the same, so a function that
// ignores the cursor ends the walk instead of looping. `records` and `next`
// are the envelope keys on both sides of the wire, whatever the domain calls
// its rows.
async function listAll(base, max = Infinity) {
  const byId = new Map();
  const deadline = Date.now() + WAIT_OUT_MS; // one minute for the whole walk
  let after = "";
  for (;;) {
    const cursor = after ? `&after=${encodeURIComponent(after)}` : "";
    const page = await manage("GET", `${base}?limit=200${cursor}`, undefined, deadline);
    if (!Array.isArray(page.records)) {
      throw apiError("The server's list reply carried no records.", 200, page);
    }
    const before = byId.size;
    for (const record of page.records) byId.set(record.id, record);
    // A walk past `max` stops where it is — an export never pulls an unbounded
    // table into memory.
    if (byId.size > max) throw apiError(`This list has more than ${max} records.`, 200, page);
    if (!page.next || byId.size === before) return { records: [...byId.values()] };
    after = page.next;
  }
}

// One file to the app's upload function (functions/upload.js — generated
// when a field is an upload: an image or file, or a list of them):
// multipart, the owner's workspace key, `field` naming the record field it
// is for as `<entity>.<field>`. Answers { ref, name, uploadedAt, renditions };
// a single field stores { ref, name, uploadedAt } — the platform's AssetRef,
// which kit/_shared/records.js's assetUrl(ref) renders, and the name and time
// that are this upload's own — and a list field appends them with a caption
// to its items — one call per file, then one save of the whole list.
async function upload(file, field) {
  const key = await ensureWorkspaceKey();
  const form = new FormData();
  form.append("file", file, file.name);
  if (field) form.append("field", field);
  let resp;
  try {
    resp = await fetch("api/upload", {
      method: "POST",
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      body: form,
    });
  } catch {
    throw apiError("Couldn't reach the server — check your connection and try again.", 0);
  }
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const condition = resp.headers.get("x-fn-condition");
    throw apiError(data.error ?? `Upload failed (${resp.status})`, resp.status, data, condition);
  }
  // Tell the console what landed (the asset-stored bridge): while the
  // workspace's Media Platform gate is on, it mirrors the stored image.
  if (data.ref?.type?.startsWith("image/")) {
    pristinePreview.announceHostAssetStored?.(data.ref.spaceId, data.ref.hash);
  }
  return data;
}

// The FACTS of stored files — functions/upload.js's GET: each ref's { type,
// size } from the store's record, or null, keyed by its file id (the ref's
// spaceId and hash joined by "/", request plumbing only). A field keeps the
// upload and its name; this is how a block shows a file's size. Each ref's
// grant rides beside its id, in the ids' order: a signed-in member is told a
// private file's facts only with the grant a row of theirs carried. A ref
// with none sends an empty slot.
async function fileFacts(refs) {
  const query = refs.map((r) => encodeURIComponent(`${r.spaceId}/${r.hash}`)).join(",");
  const grants = refs
    .map((r) => (typeof r.grant === "string" ? encodeURIComponent(r.grant) : ""))
    .join(",");
  return manage("GET", `api/upload?files=${query}&grants=${grants}`);
}

// The generated API — one ENTITY at a time. `name` is the entity's name from
// the app's plan ("leads", "job_phases"); every entity answers the same four
// calls over its own private function (functions/manage-<name>.js), so a
// block handed `api.entity(name)` reads and writes that entity alone — plus
// `upload` and `files`, the app's one upload function. Row keys are the
// table's column names.
const api = {
  entity: (name) => {
    const base = `api/manage-${name.replace(/_/g, "-")}`;
    return {
      list: (options) => listAll(base, options?.max),
      create: (fields) => manage("POST", base, fields),
      save: (id, fields) => manage("PATCH", `${base}/${id}`, fields),
      remove: (id) => manage("DELETE", `${base}/${id}`),
      // CSV load, create-only and all-or-nothing: every record is validated on
      // the server and either all are written or none. `key` is one uuid per
      // load — sending the same key again is a safe retry that adds nothing
      // (`replayed`), a new key is a new load.
      importRecords: (key, records) => manage("POST", `${base}?import=1`, { key, records }),
      upload: (file, field) => upload(file, `${name}.${field}`),
      files: (refs) => fileFacts(refs),
    };
  },
};

const onError = (err) => showErrorToast(String(err?.message ?? err));

// The safety net: an `api.*` call nobody caught still reaches the person as a
// toast. Only `api`-tagged errors are claimed, so a real bug in this page
// still lands in Forma's client-error debugger.
window.addEventListener("unhandledrejection", (event) => {
  if (!event.reason?.api) return;
  event.preventDefault();
  onError(event.reason);
});

// The holding screen's copy while the list can't load. Each state says what
// is actually wrong, read from the runtime's conditions ("db-warming",
// "runner-starting", "db-not-connected", "access-denied") and a 401: only a
// database the runtime reports as provisioning is "warming", only functions
// the runtime reports as not serving yet are "starting", only a viewer the
// runtime refused on access grounds is "forbidden", and a failure it can't
// name is a failure.
const HOLD_COPY = {
  starting: {
    title: "Starting Up",
    body: "This app's functions aren't answering yet. They usually start within a minute, so try again shortly. If it lasts, ask the assistant to check this space's function logs.",
    retry: true,
  },
  warming: {
    title: "Warming Up",
    body: "The database may still be provisioning. Try again in a moment.",
    retry: true,
  },
  unconnected: {
    title: "No Database Connected",
    body: "This app isn't connected to a database, so nothing can load or save. Connect one in this space's Services tab, or ask the assistant to set one up, then retry.",
    retry: true,
  },
  reconnecting: {
    title: "Reconnecting",
    body: "The app couldn't pick up your workspace credential just now. This is usually momentary, so try again.",
    retry: true,
  },
  locked: {
    title: "Owner Access Required",
    body: "Managing this app needs owner access. Open it from your workspace.",
    retry: false,
  },
  forbidden: {
    title: "No Access",
    body: "You don't have access to this app yet. Ask its owner for a role.",
    retry: false,
  },
  failed: {
    title: "Couldn't Load",
    body: "Something went wrong loading this app. Retry, or ask the assistant to check this space's function logs.",
    retry: true,
  },
};

// Which holding screen a failed load earns, read from the status and the
// runtime's condition, never from the wording of a message. A 401 without an
// owner face means this viewer isn't the owner: the app is locked to them.
// With an owner face it is a handshake hiccup, so the cached key is dropped
// and a Retry runs the handshake again. A 403 carrying the runtime's
// "access-denied" condition means the space admitted this viewer but they
// hold no role here. Only the load holds the screen: any other call's
// refusal reaches the person as a toast through onError.
function holdStateFor(err) {
  if (err?.status === 401) {
    if (!ownerFace()) return "locked";
    resetWorkspaceKey();
    return "reconnecting";
  }
  if (err?.status === 403 && err?.condition === "access-denied") return "forbidden";
  if (err?.condition === "db-not-connected") return "unconnected";
  if (err?.condition === "db-warming") return "warming";
  if (err?.condition === "runner-starting") return "starting";
  return "failed";
}

// The app wears the SPACE's name and icon, which the platform injects into
// the page's <head> as <meta name="space:title"> and <meta name="space:icon">.

const readMeta = (name) =>
  document.querySelector(`meta[name="${name}"]`)?.getAttribute("content") || null;

const SPACE_TITLE = readMeta("space:title") ?? "Web App";
const SPACE_ICON = readMeta("space:icon"); // a Lucide kebab name, or null

if (readMeta("space:title")) document.title = SPACE_TITLE;

// The space's Lucide icon, else the generic app mark: the app's own logo.
function SpaceLogo({ size = 18 }) {
  const Lucide =
    SPACE_ICON &&
    lucideIcons[SPACE_ICON.replace(/(?:^|-)([a-z0-9])/g, (_, ch) => ch.toUpperCase())];
  if (!Lucide) return <NavigationIcon name="app" size={size} />;
  return <Lucide size={size} strokeWidth={1.75} />;
}

// Hash routing: in-app navigation that never leaves the served page's path
// prefix. Returns the active href and a navigate function.
function useHashRoute(defaultHref) {
  const [href, setHref] = useState(() => location.hash || defaultHref);
  useEffect(() => {
    const onHash = () => setHref(location.hash || defaultHref);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [defaultHref]);
  const navigate = (next) => {
    location.hash = next;
    setHref(next);
  };
  return [href, navigate];
}

// The theme root: pristine's host bridge, bounded to the viewport so the
// app's own panes scroll, with the overlay host dialogs and toasts mount into.
function Root() {
  const host = usePristineHostTheme("light");
  return (
    <PristineTheme mode={host.mode} style={{ height: "100dvh", overflow: "hidden", ...host.style }}>
      <PristineOverlayHost>
        <App />
      </PristineOverlayHost>
    </PristineTheme>
  );
}

createRoot(document.getElementById("root")).render(<Root />);

// ── APP ─────────────────────────────────────────────────────────────────
//
// THIS app, written whole by App Composer's New Writer
// (server/app-composer/new-writer.ts): views/App.jsx over the curated kit
// (kit.js), which reaches the kernel's own api client, onError and keyed
// caller (the app's own private functions, with the owner's key) through
// bindKernel. The kernel's root is a fixed-height pane; the app scrolls in it.

bindKernel({ api, onError, call: (name, body) => manage("POST", `api/${name}`, body ?? {}) });

// A render error in the written app stays inside it: a plain panel with the
// message and a Reload, never a blank page — and it is reported like any other.
class AppGuard extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    onError(error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" style={{ padding: 32, display: "grid", gap: 8, justifyItems: "start" }}>
        <p className="text-heading" style={{ margin: 0 }}>This screen hit an error</p>
        <p className="text-body" style={{ margin: 0, color: "var(--pristine-fg-muted)" }}>
          {String(this.state.error?.message ?? this.state.error)}
        </p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </div>
    );
  }
}

function App() {
  return (
    <div style={{ height: "100%", overflow: "auto" }}>
      <AppGuard>
        <WrittenApp />
      </AppGuard>
    </div>
  );
}
