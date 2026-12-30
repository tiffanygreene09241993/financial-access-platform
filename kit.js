// App Composer's NEW WRITER kit — the curated shortcuts an app's
// views/App.jsx imports from "../kit.js": pristine's components (the labelled
// checkbox row as `Checkbox`, the name apps were built on), a "⋯" ActionsMenu,
// the kernel's api client and assetUrl.
// Copied verbatim into every New Writer app's space (kit.js) and served over
// the injected import map (pristine/<family>) — SPACE content, held to the
// composed-app vet, not Forma's lint. The scratch experiment's scratch/kit.js
// is the same list on its dev paths.
import { Button as PristineButton } from "pristine/button";
export { Select, MultiSelect, SelectField } from "pristine/select";
export {
  Dialog,
  DialogActions,
  DialogSplit,
  DialogColumn,
  DialogRow,
  ConfirmDialog,
} from "pristine/dialog";
export { TextField } from "pristine/field";
export { CheckboxField as Checkbox } from "pristine/checkbox";
export { KeyFigures } from "pristine/key-figures";
export { DataTable } from "pristine/data-table";
export { Slider } from "pristine/slider";
export { InlineMessage } from "pristine/inline-message";
export { Panel } from "pristine/panel";
export { Chip } from "pristine/chip";
export { TabBar } from "pristine/tab-bar";
export { DateTimeField } from "pristine/datetime-field";
export { Calendar } from "pristine/calendar";
export { RecordList, RecordListGroup, RecordRow } from "pristine/record-list";
export { ResponsiveToolbar as Toolbar } from "pristine/responsive-toolbar";
export { FilesUploadButton as UploadButton, FileDropzone, FileChip } from "pristine/files";
export { DropTarget, DragHandle, applyMove, applyRemove } from "pristine/drag";
// App Kit's own record helpers (kit/_shared/records.js, carried beside this
// file), which the API contract tells the writer to import from "../kit.js":
// a stored file's URL, and a datetime's day, its local wall clock for an input,
// and the instant an input's wall clock names; isEmailAddress is the email
// field's own check, and isPhoneNumber the phone field's, isWebAddress the url field's — the ones its
// manager's 400 holds the write to.
export { assetUrl, dayOf, localWallClock, instantOf, isEmailAddress, isPhoneNumber, isWebAddress } from "./kit/_shared/records.js";
// CSV import / export of one list (kit/csv.js, kit/csv-ui.js): one menu over
// the list's `api.entity(name)` handle. It adds no permission of its own. The
// code is fetched when the menu first renders, never with the app: an app that
// never shows it never downloads it.
/** @type {import("react").LazyExoticComponent<(props: any) => import("react").ReactNode>} */
const CsvMenuLoaded = lazy(() =>
  import("./kit/csv-ui.js")
    .then((m) => ({ default: m.CsvMenu }))
    // A failed fetch stays inside the menu: a disabled button that says so, never
    // the whole-app error panel for a list that works.
    .catch(() => ({ default: CsvMenuUnavailable })),
);
/** @param {{ label?: string }} props */
function CsvMenuUnavailable({ label = "Import & Export" }) {
  return createElement(FallbackButton, {
    variant: "secondary",
    size: "small",
    disabled: true,
    title: "Import and export couldn't load. Reload the page to try again.",
    children: label,
  });
}
/**
 * @param {{ entity: any, model: any, records?: any[], onImported?: (answer: any) => void, label?: string }} props
 */
export function CsvMenu(props) {
  return createElement(
    Suspense,
    {
      fallback: createElement(FallbackButton, {
        variant: "secondary",
        size: "small",
        disabled: true,
        children: props.label ?? "Import & Export",
      }),
    },
    createElement(CsvMenuLoaded, props),
  );
}

import { formatMinorUnits, toMinorUnits } from "pristine/currency-select";
// The app's ONE money formatter — every price, total and balance on screen.
// A money field holds the amount in MAJOR units (dollars, yen); pristine's
// money writes it in the currency's own symbol and decimals — "$1,250.00",
// "¥3,200" (yen has none), "BHD 1.500" — so an amount never reads "¥3.2"
// the way a hand-written symbol and toFixed do. `currency` is an ISO 4217
// code, required: a default would quietly write yen as dollars. A missing or
// non-numeric amount writes "—".
/**
 * @param {number | string | null | undefined} amount
 * @param {string} currency
 * @returns {string}
 */
export function formatAmount(amount, currency) {
  const n = amount === null || amount === undefined || amount === "" ? NaN : Number(amount);
  return formatMinorUnits(toMinorUnits(n, currency), currency);
}

// The app's ONE count-with-noun formatter — "1 sheet", "3 sheets". The writer
// passes BOTH forms ("person", "people"), so the kit owns no English rule and a
// count of one never reads "1 sheets". Only exactly 1 takes the singular.
/**
 * @param {number} count
 * @param {string} one
 * @param {string} many
 * @returns {string}
 */
export function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

// The app's data door — the web-app KERNEL's own api client, onError and
// keyed caller (app.jsx's KERNEL block), bound once by app.jsx before the app
// renders: `api.entity(name)` with .list() .create() .save() .remove()
// .upload() .files(), each over the app's functions/manage-<name>.js with the
// owner's workspace key; `call(name, body)`, the app's own PRIVATE functions
// (functions/<name>.js) with that same key — JSON in, JSON out, throwing with
// the server's message. Never a copy of the kernel — one client per app.
let kernel = null;
export function bindKernel(bound) {
  kernel = bound;
  // A new kernel is a new conversation: calls guarded against the old one end here.
  guarded.clear();
  loadGuards();
}
const bound = () => {
  if (!kernel) throw new Error("The app's kernel isn't bound yet (app.jsx calls bindKernel).");
  return kernel;
};
// A handle taken where the module loads — `const E = { members:
// api.entity("members") }`, before app.jsx binds the kernel — is as good as one
// taken in a component: each call finds the kernel when it is made.
export const api = {
  entity: (name) => {
    const handle = () => bound().api.entity(name);
    return {
      list: (options) => handle().list(options),
      create: (fields) => handle().create(fields),
      save: (id, fields) => handle().save(id, fields),
      remove: (id) => handle().remove(id),
      importRecords: (key, records) => handle().importRecords(key, records),
      upload: (file, field) => handle().upload(file, field),
      files: (refs) => handle().files(refs),
    };
  },
};
export const onError = (err) => bound().onError(err);

// The kit's `Button` is pristine's, with ONE addition for a button that opts in
// with `autoBusy` (pristine holds it busy while its click handler's promise is
// pending). Pristine listens to that promise with `.then(settle, settle)`,
// which marks it handled, so a rejection no longer reaches the kernel's
// `unhandledrejection` net, the toast an `api` error gets. This wrapper puts the
// toast back: an `api`-tagged error calls `onError` here (the same toast the
// net shows); any other error is a real bug and is raised again as an unhandled
// rejection, so it reaches the client-error debugger exactly as before. Every
// prop and the ref are forwarded untouched, and with `autoBusy` off, or a
// handler that returns no promise, nothing here runs: the same call, the same
// return value, the same tick.
const surface = (err) => {
  // Left unattended on purpose: the browser reports it as an unhandled rejection.
  void Promise.reject(err);
};
const toastApiErrors = (pending) =>
  Promise.resolve(pending).then(undefined, (err) => {
    if (!err?.api) return surface(err);
    try {
      onError(err);
    } catch (thrown) {
      surface(thrown);
    }
  });
export function Button(props) {
  const { autoBusy, onClick } = props;
  if (autoBusy !== true || typeof onClick !== "function") {
    return createElement(PristineButton, props);
  }
  return createElement(PristineButton, {
    ...props,
    onClick: (event) => {
      const result = onClick(event);
      return typeof result?.then === "function" ? toastApiErrors(result) : result;
    },
  });
}

// `call(name, body)` is the kernel's keyed caller, unchanged. A third argument
// `{ guard: true | { cooldownMs } }` OPTS IN to the click guard for a function
// that spends money (a paid third-party API): an identical call (same function,
// same JSON body) made while one is in flight returns THAT call's promise, so
// fifty rapid clicks are one request; with `cooldownMs`, a repeat inside the
// window after a successful answer gets that same answer without a request. A
// failure clears the entry, so a retry is a fresh call. Without `guard` nothing
// here applies (a game, a counter: the point is to call a lot). The guard
// keeps its memory in the page, per tab: it blunts a double click or a loop,
// it is not the server's limit.
//
// What the guard will NOT key on: a body that is not plain JSON (a File, Blob,
// FormData, Map, Set, ArrayBuffer, a BigInt, a circular object, anything
// JSON.stringify would collapse or throw on) has no safe identity, so that call
// goes to the kernel UNGUARDED. A guarded call never throws synchronously. A
// replay hands each caller its own copy of a plain-JSON answer
// (structuredClone), so one caller mutating its result can't change another's.
// An entry leaves the map when its cooldown ends, and the map holds at most
// MAX_GUARDED entries (only settled ones are evicted to make room; when every
// slot is a call in flight, the new call goes unguarded).
//
// A replay is never a read of stale data after a write: a call to a function
// with a DIFFERENT body (a create or a delete through the same function, or a
// body the guard cannot key) drops that function's settled replays, so the next
// identical read is a fresh request. Calls in flight keep joining.
//
// A replay answers after a macrotask turn, never in microtasks alone: a page
// that awaits the same call in a loop must give the browser its turn (paint,
// input) between iterations, as it did when every call was a request.
const MAX_GUARDED = 100;
const guarded = new Map();

// Settled replays of `name` whose key is not `key` (null drops them all).
const forgetOthers = (name, key) => {
  if (guarded.size === 0) return;
  const prefix = `${name}\u0000`;
  for (const [held, entry] of guarded) {
    if (entry.settledAt !== null && held.startsWith(prefix) && held !== key) guarded.delete(held);
  }
};

// One macrotask turn: the event loop paints and takes input before it resolves.
const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

// A cooldown the caller asked for, made safe to hand a timer: a finite number
// of milliseconds from 0 to a minute; anything else (a BigInt, Infinity, NaN,
// a negative or longer one) is the default. Never throws after the paid
// answer has arrived.
const MAX_COOLDOWN_MS = 60_000;
const cooldownOf = (guard) => {
  if (guard === true) return 0;
  const asked = guard.cooldownMs;
  if (asked === undefined) return 0;
  return typeof asked === "number" && Number.isFinite(asked) && asked >= 0 && asked <= MAX_COOLDOWN_MS
    ? asked
    : DEFAULT_COOLDOWN_MS;
};

const plainJson = (value, ancestors = new Set()) => {
  if (value === null) return true;
  const type = typeof value;
  if (type === "string" || type === "boolean") return true;
  if (type === "number") return Number.isFinite(value);
  if (type !== "object" || ancestors.has(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return false;
  ancestors.add(value);
  // An object property that is `undefined` is dropped by JSON.stringify, the
  // same way every time and the way the kernel sends it, so it is no obstacle
  // ({ a: undefined } keys as {}).
  const ok = Object.values(value).every(
    (v) => (v === undefined && !Array.isArray(value)) || plainJson(v, ancestors),
  );
  ancestors.delete(value);
  return ok;
};

const guardKey = (name, body) => {
  try {
    const sent = body ?? {};
    if (!plainJson(sent)) return null;
    const json = JSON.stringify(sent);
    return json === undefined ? null : `${name}\u0000${json}`;
  } catch {
    return null;
  }
};

const copyOf = (result) => {
  try {
    return plainJson(result) ? structuredClone(result) : result;
  } catch {
    return result;
  }
};

// Make room for one more entry: drop the oldest SETTLED one; false when every
// entry is a call in flight.
const makeRoom = () => {
  if (guarded.size < MAX_GUARDED) return true;
  for (const [key, entry] of guarded) {
    if (entry.settledAt !== null) {
      guarded.delete(key);
      return true;
    }
  }
  return false;
};

// WHICH functions are guarded with no opt-in at the call site: the writer's
// `guards.json` at the app root (derived from each function's header and
// source, server/app-composer/function-guards.ts). It is read ONCE per bind,
// without waiting: a call that arrives before it has loaded goes out
// UNGUARDED at once (a burst in the first moments of a page load is not
// caught), and once it is in, a listed function gets the default guard. It
// FAILS OPEN: a missing, slow (cut off by an AbortSignal, no timer of ours),
// unreadable or malformed manifest means no guard, never a broken or delayed
// call. The manifest is `{ "guarded": { "<function>": true } }`: only the names
// are read. The server lists every function whose code reaches outside the app
// (a third party, a text, an email), whatever its header says; a header's
// `"repeatable": true` only exempts a function with no such call (a game's score
// save, a counter). A function it does not list is the kernel's call,
// untouched. The one way past a listed function is `guard: false` at the call.
const DEFAULT_COOLDOWN_MS = 500;
const MANIFEST_WAIT_MS = 3000;
let guardedNames = null;
let manifestRead = 0;
const loadGuards = () => {
  const read = ++manifestRead;
  guardedNames = null;
  try {
    const url = new URL("guards.json", globalThis.document?.baseURI);
    fetch(url, { signal: AbortSignal.timeout(MANIFEST_WAIT_MS) })
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((manifest) => {
        // A bind since this read started owns the answer now.
        if (read !== manifestRead) return;
        const listed = manifest?.guarded;
        if (listed && typeof listed === "object" && !Array.isArray(listed)) guardedNames = listed;
      })
      .catch(() => {});
  } catch {
    // No page to read from: unguarded.
  }
};

export const call = (name, body, options) => {
  // `guard: false` opts one call out of a listed function; `true` or
  // `{ cooldownMs }` forces the guard on for one that isn't.
  const guard =
    options?.guard ??
    (guardedNames && Object.hasOwn(guardedNames, name)
      ? { cooldownMs: DEFAULT_COOLDOWN_MS }
      : undefined);
  if (!guard) {
    // Not guarded, but it may be a write through a function whose reads are
    // replayed: those replays are stale now.
    forgetOthers(name, null);
    return bound().call(name, body);
  }
  const key = guardKey(name, body);
  try {
    forgetOthers(name, key);
    if (key === null) return Promise.resolve(bound().call(name, body));
    const cooldownMs = cooldownOf(guard);
    const held = guarded.get(key);
    if (held && (held.settledAt === null || Date.now() - held.settledAt < cooldownMs)) {
      // A join waits on the request already out; a replay answers after a turn.
      return held.settledAt === null
        ? held.promise.then(copyOf)
        : held.promise.then((result) => nextTurn().then(() => copyOf(result)));
    }
    if (held) guarded.delete(key);
    if (!makeRoom()) return Promise.resolve(bound().call(name, body));
    const entry = { promise: null, settledAt: null };
    // Only the entry that is still the map's own may remove itself: a rejection
    // or a timer from an old entry (or from before bindKernel cleared the map)
    // must never delete a newer one under the same key.
    const leave = () => {
      if (guarded.get(key) === entry) guarded.delete(key);
    };
    entry.promise = Promise.resolve(bound().call(name, body)).then(
      (result) => {
        if (cooldownMs > 0 && guarded.get(key) === entry) {
          entry.settledAt = Date.now();
          setTimeout(leave, cooldownMs);
        } else leave();
        return result;
      },
      (err) => {
        leave();
        throw err;
      },
    );
    guarded.set(key, entry);
    // The entry keeps the kernel's own object; EVERY caller, the first too,
    // gets a copy, so none can change what the others or a replay receive.
    return entry.promise.then(copyOf);
  } catch (err) {
    return Promise.reject(err);
  }
};

import { createElement, lazy, Suspense, useEffect, useState } from "react";
import { Button as FallbackButton } from "pristine/button";
import { assetUrl as artUrl } from "./kit/_shared/records.js";
// WHO is signed in — the platform's own answer at the reserved `-/viewer`
// endpoint, the same one ctx.viewer carries to a function: { kind: "owner",
// name } for the app's owner (always, in the editor preview), { kind:
// "member", member: { id, username, name } } for a signed-in member of a
// member-gated app, { kind: "anonymous" } otherwise. Read once a page load; a
// failed read answers anonymous and is asked again next time.
let viewerRead = null;
export function viewer() {
  viewerRead ??= fetch(new URL("-/viewer", document.baseURI))
    .then((resp) => (resp.ok ? resp.json() : { kind: "anonymous" }))
    .catch(() => {
      viewerRead = null;
      return { kind: "anonymous" };
    });
  return viewerRead;
}

import { Flyout } from "pristine/flyout";
import { PristineIcon } from "pristine/icons";
import { MenuButton } from "pristine/menu-button";
import { DragList as PristineDragList, DragScope as PristineDragScope } from "pristine/drag";

// Kit-only: pristine's drag scope and lists over the app's ROWS. A written
// app's rows are the database's JSON, untyped in JavaScript, so pristine's
// item type (anything with an id) would type renderItem's row, onMove's item
// and canDrop's item as a bare `{ id }` and refuse `row.title`. Here the item
// is the app's own row.
/** @type {(props: import("pristine/drag").DragListProps<any>) => import("react").JSX.Element} */
export const DragList = PristineDragList;
/** @type {(props: import("pristine/drag").DragScopeProps<any>) => import("react").JSX.Element} */
export const DragScope = PristineDragScope;

// The app's OWN ART — the pieces drawn for this app by name (game pieces,
// card faces, a fixed icon set; server/app-art/app-art.ts). The space's
// art.json maps each name to its stored image; it lands after the app does,
// or never, so a name with no image yet reads undefined and the app shows
// its own placeholder (an emoji or an icon) instead. Read once per page load.
/** @typedef {Record<string, { ref?: unknown }>} ArtManifest */
/** @type {Promise<ArtManifest> | null} */
let artManifest = null;
/** @returns {Promise<ArtManifest>} */
const loadArt = () =>
  (artManifest ??= fetch("art.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : {}))
    .then((m) => /** @type {ArtManifest} */ (m && typeof m === "object" ? m : {}))
    .catch(() => /** @type {ArtManifest} */ ({})));
/**
 * The art's image URLs by name — `const art = useArt(); art["Red Fox"]` — at
 * about `width` pixels wide (default 500). Empty until art.json has loaded.
 * @param {number} [width]
 * @returns {Record<string, string>}
 */
export function useArt(width = 500) {
  const [manifest, setManifest] = useState(/** @type {ArtManifest | null} */ (null));
  useEffect(() => {
    let live = true;
    loadArt().then((m) => {
      if (live) setManifest(m);
    });
    return () => {
      live = false;
    };
  }, []);
  /** @type {Record<string, string>} */
  const urls = {};
  for (const [name, entry] of Object.entries(manifest ?? {})) {
    const url = artUrl(entry?.ref, width);
    if (url) urls[name] = url;
  }
  return urls;
}

// Kit-only: a "⋯" button opening a list of actions — the same
// { label, onSelect, danger?, disabled? } items RecordRow's `menu` takes.
// Pristine builds exactly this inside RecordRow but exports no standalone
// one; if builds use it well, it belongs in pristine.
/**
 * @param {{ items: { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean }[]; label?: string; size?: "small" | "medium" }} props
 */
export function ActionsMenu({ items, label = "More actions", size = "small" }) {
  return createElement(MenuButton, {
    ariaLabel: label,
    icon: createElement(PristineIcon, { name: "dots" }),
    variant: "ghost",
    size,
    align: "end",
    children: items.map((item, i) =>
      createElement(Flyout.Item, {
        key: `${item.label}-${i}`,
        danger: item.danger,
        disabled: item.disabled,
        onClick: () => item.onSelect(),
        children: item.label,
      }),
    ),
  });
}
