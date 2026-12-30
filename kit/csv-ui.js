// App Kit — CSV import/export, the SCREEN half: ONE menu over pristine, over
// the pure reads in ./csv.js. Plain ESM (createElement, no JSX), copied into
// every New Writer app beside kit.js, which re-exports it. It takes the list's
// `entity` handle (`api.entity("walks")` — the kernel's own client, so every
// call rides the manager's owner / signed-in-member gate and carries no
// authority of its own) and its `model` (the list's entity: fields in order).
//
//   <CsvMenu entity={E.walks} model={MODEL} onImported={reload} />
//   <CsvMenu entity={E.walks} model={MODEL} onImported={reload}
//            records={shown} />          // adds "Export Filtered as CSV"
//
// Put it in the list's toolbar beside its other management actions. It adds no
// permission: the server answers a visitor 401 whatever the screen shows.

import { createElement as h, useEffect, useRef, useState } from "react";
import { Button } from "pristine/button";
import { Dialog, DialogActions } from "pristine/dialog";
import { SelectField } from "pristine/select";
import { FileDropzone, FilesUploadButton } from "pristine/files";
import { Flyout } from "pristine/flyout";
import { InlineMessage } from "pristine/inline-message";
import { MenuButton } from "pristine/menu-button";
import { Panel } from "pristine/panel";
import { Table } from "pristine/table";
import { showErrorToast, showSuccessToast } from "pristine/toast";
import {
  CSV_LIMITS,
  EXPORT_MAX_ROWS,
  autoMap,
  csvFields,
  importBlocker,
  delimiterProblem,
  limitProblem,
  parseCsv,
  readRows,
  recordsToCsv,
  spreadsheetProblem,
  unmappedRequired,
} from "./csv.js";

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const stack = { display: "flex", flexDirection: "column", gap: 16 };
const danger = { color: "var(--pristine-danger, #ef4444)" };

// ── Export ──────────────────────────────────────────────────────────────

/** Downloads a list as a CSV. With `rows` it writes exactly those (the screen's
 *  filtered set); with null, the WHOLE list as the caller may read it, fetched
 *  through the manager and refused past the export cap rather than cut short.
 *  Formulas are guarded and null is an empty cell (see ./csv.js). */
async function exportCsv(entity, model, rows, scope) {
  try {
    const records = rows ?? (await entity.list({ max: EXPORT_MAX_ROWS })).records;
    const text = recordsToCsv(model, records);
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${model.plural ?? "records"}.csv`.toLowerCase().replaceAll(" ", "-");
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showSuccessToast(`Exported ${plural(records.length, "record", "records")} — ${scope}.`);
  } catch (err) {
    showErrorToast(String(err?.message ?? err));
  }
}

// ── The menu ────────────────────────────────────────────────────────────

/** A list's CSV import and export behind one menu. `records`, when given, is
 *  the screen's filtered set: the menu then offers exporting it AND the whole
 *  list, and says which is which. */
export function CsvMenu({ entity, model, records, onImported, label = "Import & Export" }) {
  const [importing, setImporting] = useState(false);
  const item = (text, onClick) => h(Flyout.Item, { key: text, onClick, children: text });
  return h(
    "div",
    null,
    h(MenuButton, {
      label,
      variant: "secondary",
      size: "small",
      showChevron: true,
      align: "end",
      children: [
        item("Import CSV…", () => setImporting(true)),
        ...(records
          ? [
              item("Export Filtered as CSV", () =>
                exportCsv(entity, model, records, `the ${plural(records.length, "record", "records")} matching your filter`),
              ),
              item("Export All as CSV", () => exportCsv(entity, model, null, "every record in this list")),
            ]
          : [item("Export CSV", () => exportCsv(entity, model, null, "every record in this list"))]),
      ],
    }),
    importing ? h(ImportDialog, { entity, model, onImported, onClose: () => setImporting(false) }) : null,
  );
}

// ── Import ──────────────────────────────────────────────────────────────

/** The label a column offers in the mapping: its header, or its position. */
const columnLabel = (header, i) => (header[i].trim() !== "" ? header[i] : `Column ${i + 1}`);

/** Whether a failed commit left the outcome unknown: the wire dropped (status
 *  0) or the server errored after it may have written. */
const outcomeUnknown = (err) => err?.status === 0 || err?.status >= 500;

const asProblems = (err) => ({
  error: String(err?.message ?? err),
  problems: err?.payload?.problems ?? [],
  // The engine names at most 50 rows and says how many more it didn't.
  more: Number(err?.payload?.moreProblems) || 0,
});

/** After an attempt whose outcome is UNKNOWN, only an answer that would have been
 *  the same for that first attempt settles it: the retry is the same body, so a
 *  refusal for the rows or the request (422, 400, 413, 415) means nothing was
 *  written. Anything else — a signed-out 401, a 408, a 429, a 5xx, a dropped
 *  wire — says nothing of the first attempt, and the dialog stays in doubt. */
const settles = (err) => [400, 413, 415, 422].includes(err?.status);

/** The import: drop or choose a file, see it read against the list's fields,
 *  and — once every row checks out on the server (nothing is written) —
 *  confirm. Create-only and all-or-nothing. A retry after a dropped connection
 *  re-sends the SAME key, which the server answers without adding anything
 *  twice. Mounted only while open, so closing discards the file. */
function ImportDialog({ entity, model, onImported, onClose }) {
  const fields = csvFields(model);
  const blocker = importBlocker(model);
  const [file, setFile] = useState(null); // { name, rows, lines, duplicates }
  const [mapping, setMapping] = useState({});
  const [editing, setEditing] = useState(false); // the column selects are open
  const [problem, setProblem] = useState(null); // a sentence about the file
  const [serverProblems, setServerProblems] = useState(null);
  const [phase, setPhase] = useState("idle"); // idle | reading | importing
  const [unsure, setUnsure] = useState(false); // the last commit's outcome is unknown
  const [result, setResult] = useState(null);
  const key = useRef(null);
  const busy = phase !== "idle";

  // WHO is importing, from the platform's own answer (the reserved `-/viewer`
  // endpoint kit.js's viewer() reads). A signed-in MEMBER works only their own
  // records, so say so before they import: the rows land in their own list, and
  // the owner sees them too.
  const [asMember, setAsMember] = useState(false);
  useEffect(() => {
    let live = true;
    try {
      fetch(new URL("-/viewer", document.baseURI))
        .then((r) => (r.ok ? r.json() : null))
        .then((v) => live && v?.kind === "member" && setAsMember(true))
        .catch(() => {});
    } catch {
      // No viewer to ask (a staged preview): nothing to say.
    }
    return () => {
      live = false;
    };
  }, []);

  const choose = async ([picked]) => {
    setFile(null);
    setProblem(null);
    setServerProblems(null);
    setEditing(false);
    if (picked.size > CSV_LIMITS.maxBytes) return setProblem(limitProblem(picked.size, [[""]]));
    setPhase("reading");
    try {
      const bytes = await picked.arrayBuffer();
      const notCsv = spreadsheetProblem(picked.name, new Uint8Array(bytes, 0, Math.min(8, bytes.byteLength)));
      if (notCsv) return setProblem(notCsv);
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        return setProblem("That file isn't UTF-8 text. Save it as “CSV UTF-8” from your spreadsheet and try again.");
      }
      const wrongDelimiter = delimiterProblem(text);
      if (wrongDelimiter) return setProblem(wrongDelimiter);
      const parsed = parseCsv(text);
      if (parsed.error) return setProblem(parsed.error);
      if (parsed.rows.length < 2) return setProblem("That file has a header row but no records.");
      const tooBig = limitProblem(picked.size, parsed.rows);
      if (tooBig) return setProblem(tooBig);
      const { mapping: auto, duplicates } = autoMap(parsed.rows[0], fields);
      key.current = crypto.randomUUID();
      setFile({ name: picked.name, rows: parsed.rows, lines: parsed.lines, duplicates });
      setMapping(auto);
    } finally {
      setPhase("idle");
    }
  };

  const read = file ? readRows(file.rows, fields, mapping, file.lines) : null;
  const missing = file ? unmappedRequired(fields, mapping) : [];
  const issues = read?.issues ?? [];
  const ready = Boolean(file) && missing.length === 0 && issues.length === 0;

  // A new mapping is a new import: its own key. The selects are locked while a
  // request is out or its outcome is unknown, so a retry can only ever re-send
  // the key whose outcome is in doubt.
  const remap = (name, value) => {
    setMapping((m) => ({ ...m, [name]: value === "" ? null : Number(value) }));
    setServerProblems(null);
    key.current = crypto.randomUUID();
  };

  // Nothing is sent until the person confirms: the rows stay in the browser
  // until Import. The server validates EVERY row and writes all or none — a
  // refusal (a row the schema won't take, a full list, a signed-out session)
  // writes nothing, comes back named, and the same file and key can be sent
  // again once the cause is fixed.
  const commit = async () => {
    const wasUnsure = unsure;
    setPhase("importing");
    setUnsure(false);
    setServerProblems(null);
    try {
      const answer = await entity.importRecords(key.current, read.records);
      setResult(answer);
      // The caller's reload is its own: its failure is no failed import.
      queueMicrotask(() => onImported?.(answer));
    } catch (err) {
      if (outcomeUnknown(err) || (wasUnsure && !settles(err))) setUnsure(true);
      else setServerProblems(asProblems(err));
    } finally {
      setPhase("idle");
    }
  };

  // Rows the engine named, plus the ones it counted but didn't name (at most 50
  // are named): the total is what the person has to fix.
  const moreRows = serverProblems?.more ?? 0;
  const fixes = [
    ...issues.map((i) => ({ line: i.line, message: i.message })),
    ...(serverProblems?.problems ?? []).map((p) => ({ line: file.lines[p.row] ?? p.row + 1, message: p.message })),
  ];
  const mapped = fields.filter((f) => mapping[f.name] !== null && mapping[f.name] !== undefined);
  const unmapped = fields.filter((f) => !mapped.includes(f));
  const showSelects = editing || missing.length > 0 || (file?.duplicates.length ?? 0) > 0;
  const options = (header) => [
    { value: "", label: "Don't import" },
    ...header.map((_, i) => ({ value: String(i), label: columnLabel(header, i) })),
  ];

  // The preview is the file as read — rows with problems first, so a bad cell
  // is seen in its row, in red, before any of it is sent.
  const badCells = new Set(issues.filter((i) => i.column).map((i) => `${i.line}|${i.column}`));
  const withIssue = new Set(issues.map((i) => i.line));
  const dataIndexes = file ? file.rows.slice(1).map((_, i) => i) : [];
  const previewIndexes = [
    ...dataIndexes.filter((i) => withIssue.has(file.lines[i + 1])),
    ...dataIndexes.filter((i) => !withIssue.has(file.lines[i + 1])),
  ]
    .slice(0, 5)
    .sort((a, b) => a - b);
  const previewRows = file
    ? previewIndexes.map((i) => ({
        id: String(i),
        line: file.lines[i + 1],
        cells: Object.fromEntries(
          mapped.map((f) => [
            f.name,
            { text: file.rows[i + 1][mapping[f.name]] ?? "", bad: badCells.has(`${file.lines[i + 1]}|${f.label}`) },
          ]),
        ),
      }))
    : [];

  const count = read?.records.length ?? 0;
  const fileRow = file
    ? h(
        "div",
        { style: { display: "flex", alignItems: "center", gap: 12 } },
        h(FilesUploadButton, {
          onFiles: choose,
          accept: ".csv,text/csv",
          multiple: false,
          label: "Choose Another File…",
          uploading: false,
          disabled: busy || unsure,
        }),
        h("span", null, file.name),
      )
    : h(FileDropzone, {
        title: phase === "reading" ? "Reading…" : "Drop a CSV Here",
        body: `Or choose one. A CSV with a header row, up to ${CSV_LIMITS.maxRows} rows and ${CSV_LIMITS.maxBytes / 1e6} MB. From Excel or Sheets, save as “CSV UTF-8”.`,
        browseLabel: "Choose CSV…",
        accept: ".csv,text/csv",
        multiple: false,
        onFiles: choose,
        disabled: busy,
      });

  const cancel = h(Button, {
    key: "cancel",
    variant: "ghost",
    onClick: onClose,
    disabled: busy,
    children: result ? "Close" : "Cancel",
  });
  let content;
  if (blocker) {
    content = h(
      "div",
      { style: stack },
      h(InlineMessage, { state: "info", title: "This list can't be imported", body: blocker }),
      h(DialogActions, { children: cancel }),
    );
  } else if (result) {
    content = h(
      "div",
      { style: stack },
      h(InlineMessage, {
        state: "success",
        title: result.replayed
          ? `Already imported — ${plural(result.replayed, "record", "records")} were in place from the first attempt`
          : `Imported ${plural(result.created, "record", "records")}`,
        body: "They're in the list now.",
      }),
      h(DialogActions, { children: h(Button, { variant: "primary", onClick: onClose, children: "Done" }) }),
    );
  } else {
    content = h(
      "div",
      { style: stack },
      asMember
        ? h(InlineMessage, {
            state: "info",
            title: "You're importing as a member",
            body: "These records are added to your own list, and the owner can see them too.",
          })
        : null,
      fileRow,
      problem ? h("div", { role: "alert" }, h(InlineMessage, { state: "error", title: "Can't use that file", body: problem })) : null,
      file && file.duplicates.length
        ? h(InlineMessage, {
            state: "warning",
            title: "Some column names repeat",
            body: `${file.duplicates.join(", ")} appears more than once, so it wasn't matched automatically. Choose the column for each field below.`,
          })
        : null,
      file && missing.length
        ? h(InlineMessage, {
            state: "warning",
            title: `Match ${missing.map((f) => f.label).join(", ")} to a column`,
            body: "A record can't be saved without it.",
          })
        : null,
      fixes.length
        ? h(
            "div",
            { role: "alert" },
            h(InlineMessage, {
              state: "error",
              title: serverProblems
                ? `Nothing was imported — ${plural(fixes.length + moreRows, "problem", "problems")} to fix`
                : `${plural(fixes.length, "problem", "problems")} to fix before importing`,
              body: h(
                "ul",
                { style: { margin: 0, paddingLeft: 18 } },
                ...fixes.slice(0, 20).map((f, i) => h("li", { key: i }, `Line ${f.line}: ${f.message}`)),
                fixes.length + moreRows > 20
                  ? h("li", { key: "more" }, `…and ${fixes.length + moreRows - 20} more`)
                  : null,
              ),
            }),
          )
        : serverProblems?.error
          ? h("div", { role: "alert" }, h(InlineMessage, {
              state: "error",
              title: "Nothing was imported",
              body: serverProblems.error,
            }))
          : null,
      unsure
        ? h(InlineMessage, {
            state: "warning",
            title: "We couldn't confirm whether the import finished",
            body: "The connection dropped. Choose Try Again: this import carries its own key, so if it already went through nothing is added twice.",
          })
        : null,
      file
        ? h(
            "div",
            { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 } },
            h(
              "span",
              null,
              `${mapped.length} of ${fields.length} fields matched${unmapped.length ? ` — not in the file: ${unmapped.map((f) => f.label).join(", ")}` : ""}`,
            ),
            missing.length || file.duplicates.length
              ? null
              : h(Button, {
                  variant: "ghost",
                  size: "small",
                  disabled: busy || unsure,
                  onClick: () => setEditing(!editing),
                  children: editing ? "Hide Columns" : "Change Columns",
                }),
          )
        : null,
      file && showSelects
        ? h(Panel, {
            title: "Match Columns",
            headingLevel: 3,
            children: h(
              "div",
              { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 } },
              ...fields.map((f) =>
                h(SelectField, {
                  key: f.name,
                  label: f.label,
                  required: Boolean(f.required),
                  disabled: busy || unsure,
                  options: options(file.rows[0]),
                  value: mapping[f.name] === null || mapping[f.name] === undefined ? "" : String(mapping[f.name]),
                  onChange: (v) => remap(f.name, v),
                  hint: f.type === "select" ? `One of: ${(f.options ?? []).join(", ")}` : undefined,
                }),
              ),
            ),
          })
        : null,
      file && mapped.length
        ? h(Panel, {
            title: `Preview — ${previewRows.length === count ? "All" : `${previewRows.length} of`} ${plural(count, "Row", "Rows")}`,
            headingLevel: 3,
            children: h(Table, {
              columns: [
                { key: "line", header: "Line", cell: (/** @type {any} */ row) => row.line },
                ...mapped.map((f) => ({
                  key: f.name,
                  header: f.label,
                  // Text only: a cell is never rendered as HTML.
                  cell: (/** @type {any} */ row) => {
                    const cell = row.cells[f.name];
                    return h("span", { style: cell.bad ? danger : undefined }, cell.text === "" ? "—" : cell.text);
                  },
                })),
              ],
              rows: /** @type {any[]} */ (previewRows),
              rowKey: (/** @type {any} */ row) => row.id,
            }),
          })
        : null,
      file
        ? h(
            "p",
            { role: "status", style: { margin: 0 } },
            unsure
              ? "Try Again re-sends this same import."
              : ready
                ? `Importing adds ${plural(count, "new record", "new records")} at once, all or none; importing this file again adds them again.`
                : "Fix the problems above to import.",
          )
        : null,
      h(DialogActions, {
        children: [
          cancel,
          file
            ? h(Button, {
                key: "go",
                variant: "primary",
                onClick: commit,
                disabled: busy || (!ready && !unsure),
                children: phase === "importing" ? "Importing…" : unsure ? "Try Again" : `Import ${plural(count, "Record", "Records")}`,
              })
            : null,
        ],
      }),
    );
  }

  return h(Dialog, {
    open: true,
    onClose: () => (busy ? undefined : onClose()),
    title: "Import CSV",
    dismissOnScrim: false,
    size: "wide",
    description: result || blocker ? undefined : "Add records from a CSV file.",
    children: content,
  });
}
