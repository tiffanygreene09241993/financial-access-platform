// App Kit — CSV import/export, the PURE half. Plain ESM, no React, no network:
// copied into every New Writer app beside kit.js (kit/csv.js) and imported by
// it, so a published app carries it with no dependency of its own. What is
// here: the parser, the serializer, the spreadsheet-formula guard, the header
// mapping and the per-cell reads a preview shows BEFORE anything is written.
// What is NOT here: authorization, the schema's real validation and the write —
// those are the app's manage-<list> function (server/app-builder/generate.ts),
// which re-checks every row at commit and never trusts a preview.
//
// A model is one ENTITY (see kit/_shared/records.js): `fields` in display
// order, `{ name, type, label, required?, options? }`. A CSV's headers are the
// fields' `name`s — the stable column names the wire already uses.

/** The limits, enforced again at the server (the manager's import). A person's
 *  list import is a few hundred rows of text, not a data load: 500 rows keeps
 *  one commit a single small INSERT inside the function's 10 s budget; 1 MB
 *  holds 500 generous rows with room; 5,000 characters is a long description,
 *  not an essay or a payload; 50 columns is wider than any app's list. */
export const CSV_LIMITS = Object.freeze({
  maxBytes: 1_000_000,
  maxRows: 500,
  maxColumns: 50,
  maxCellChars: 5000,
});

/** The most rows one export writes. Past it the export REFUSES (it never
 *  silently truncates): the person narrows the list first. */
export const EXPORT_MAX_ROWS = 10_000;

/** The fields a CSV carries, in the model's order. */
export function csvFields(model) {
  return model.fields.filter((f) => CSV_FIELD_TYPES.includes(f.type));
}

/** Whether a list can be IMPORTED: every field a record can't be saved
 *  without is one a CSV carries (a required link or upload has no column). */
export function importBlocker(model) {
  const missing = model.fields.filter((f) => f.required && !CSV_FIELD_TYPES.includes(f.type));
  return missing.length
    ? `Import isn't available for this list: ${missing.map((f) => f.label).join(", ")} can't be filled from a CSV.`
    : null;
}

// ── Spreadsheet-formula guard ───────────────────────────────────────────

// Characters a spreadsheet skips before it decides a cell is a formula:
// whitespace, C0/C1 controls, no-break and zero-width spaces, the BOM.
const SKIPPED = /^[\u0000- \u007f- ​-‍⁠﻿]*/;
const FORMULA_START = new Set(["=", "+", "-", "@", "＝", "＋", "－", "＠"]);

/** Whether a spreadsheet could run this text as a formula: its first
 *  character past the ones a spreadsheet skips is = + - @ (or their
 *  full-width forms), or it opens with a tab or carriage return. A leading
 *  apostrophe on such text counts too, so the guard below is one-to-one. */
export function isFormulaLike(text) {
  if (text.startsWith("\t") || text.startsWith("\r")) return true;
  if (text.startsWith("'")) return isFormulaLike(text.slice(1));
  const rest = text.slice(SKIPPED.exec(text)[0].length);
  return rest.length > 0 && FORMULA_START.has(rest[0]);
}

/** Text safe to hand a spreadsheet: formula-like text gets a leading
 *  apostrophe, the standard defence (OWASP). A spreadsheet loading a CSV keeps
 *  the apostrophe as a visible character, and import takes it off again. CSV
 *  quoting alone doesn't stop a formula — Excel runs `"=1+1"` as one. */
export function guardFormula(text) {
  return isFormulaLike(text) ? `'${text}` : text;
}

/** The inverse, for an import: a leading apostrophe on text that would
 *  otherwise be formula-like is the guard's own, and comes off. */
export function unguardFormula(text) {
  return text.startsWith("'") && isFormulaLike(text.slice(1)) ? text.slice(1) : text;
}

// ── Serializing ─────────────────────────────────────────────────────────

const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;
const WHOLE_DAY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}(:?\d{2})?)$/;

// ── Field codecs ────────────────────────────────────────────────────────
// ONE table says how each field type crosses the CSV boundary. `write(value)`
// is a stored value as its cell text; `read(text, field)` is a trimmed,
// non-empty cell as `{ value }` or `{ problem }`. A new importable type is one
// entry here — and its name in the manager's IMPORTABLE_TYPES
// (server/app-builder/generate.ts), which a test holds equal to these keys.
// An upload or link has no entry, so it has no column.

const TEXT = {
  // Text is the one kind a spreadsheet could run, so it passes the guard.
  write: (v) => (typeof v === "string" ? guardFormula(v) : ""),
  read: (_text, _field, raw) => ({ value: unguardFormula(raw) }),
};
// A number JavaScript prints as 1e-7 or 1e+21 is written in plain decimal, which
// the import reads: an export must come back in.
const plain = (n) =>
  /e/i.test(String(n))
    ? n.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 100 })
    : String(n);
const NUMBER = {
  // A number is written bare — a negative amount stays a number, never guarded.
  write: (v) => {
    if (typeof v === "number") return Number.isFinite(v) ? plain(v) : "";
    if (typeof v === "string" && /^-?\d+(\.\d+)?e[+-]?\d+$/i.test(v)) return plain(Number(v));
    return typeof v === "string" && PLAIN_NUMBER.test(v) ? v : TEXT.write(v);
  },
  read: (text) => {
    if (!PLAIN_NUMBER.test(text)) return { problem: "isn't a plain number" };
    if (/^-?0\d/.test(text)) return { problem: "has a leading zero — map it to a text field" };
    return { value: Number(text) };
  },
};
const stamp = (pattern, like) => ({
  // A date is its `YYYY-MM-DD`, a datetime its ISO instant in UTC, as stored.
  write: (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v : TEXT.write(v)),
  read: (text) => (pattern.test(text) ? { value: text } : { problem: `isn't ${like}` }),
});
const CODECS = {
  text: TEXT,
  longtext: TEXT,
  url: TEXT,
  email: TEXT,
  phone: TEXT,
  number: NUMBER,
  money: NUMBER,
  year: NUMBER,
  date: stamp(WHOLE_DAY, "a date like 2026-10-01"),
  datetime: stamp(INSTANT, "a date and time with its UTC offset, like 2026-10-01T09:00:00Z"),
  boolean: {
    write: (v) => (typeof v === "boolean" ? String(v) : ""),
    read: (text) => {
      const t = text.toLowerCase();
      return t === "true" || t === "false" ? { value: t === "true" } : { problem: "isn't true or false" };
    },
  },
  select: {
    write: (v) => TEXT.write(v),
    // A choice such as "+18" is written guarded ('+18); take the apostrophe off
    // before looking it up, as a text cell does.
    read: (text, field) => {
      const value = unguardFormula(text);
      return (field.options ?? []).includes(value)
        ? { value }
        : { problem: `isn't one of: ${(field.options ?? []).join(", ")}` };
    },
  },
};

/** The field types a CSV carries — the codecs' keys. Uploads (image, file,
 *  images, files) and links (ref, refs) are not: a file's bytes live in
 *  storage and a link is another list's record id. */
export const CSV_FIELD_TYPES = Object.freeze(Object.keys(CODECS));

/** One stored value as its CSV text. Null and missing are an empty cell; a
 *  boolean is `true` / `false`; a number is bare; a string passes the formula
 *  guard unless its type writes it bare (a date, a number). */
export function cellText(field, value) {
  if (value === null || value === undefined) return "";
  const codec = CODECS[field.type];
  return codec ? codec.write(value) : "";
}

function quote(cell) {
  return /[",\r\n]/.test(cell) || cell !== cell.trim() ? `"${cell.replaceAll('"', '""')}"` : cell;
}

/** Rows of cell text as a CSV document: CRLF line ends (RFC 4180), a field
 *  quoted only when it must be, a UTF-8 BOM so Excel reads Unicode. */
export function serializeCsv(rows) {
  return `﻿${rows.map((row) => row.map(quote).join(",")).join("\r\n")}\r\n`;
}

/** A list's records as a CSV document — a header row of the fields' names,
 *  then one row per record, the fields in the model's order. Throws, naming
 *  the cap, past EXPORT_MAX_ROWS: never a quietly shortened file. */
export function recordsToCsv(model, records) {
  if (records.length > EXPORT_MAX_ROWS) {
    throw new Error(
      `This list has ${records.length} records; an export holds at most ${EXPORT_MAX_ROWS}. Narrow the list first.`,
    );
  }
  const fields = csvFields(model);
  return serializeCsv([
    fields.map((f) => f.name),
    ...records.map((r) => fields.map((f) => cellText(f, r[f.name]))),
  ]);
}

// ── Parsing ─────────────────────────────────────────────────────────────

/** A CSV document as rows of cells — a state machine over the text, so a
 *  quoted field may hold commas, doubled quotes and line breaks. A leading
 *  BOM is dropped; a line break is CRLF, LF or CR; a trailing newline and
 *  wholly blank lines make no row; `lines[i]` is the line row `i` starts on.
 *  Malformed input — a quote left open, a
 *  quote in the middle of an unquoted field, text after a closing quote —
 *  answers `{ error }` naming the line, never a guess. */
export function parseCsv(input) {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows = [];
  const lines = []; // the line each row starts on, as the person's editor counts
  let rowLine = 1;
  let row = [];
  let cell = "";
  let quoted = false; // inside a quoted field
  let closed = false; // a quoted field just ended
  let line = 1;
  let started = false; // the current row has any content or comma
  const endCell = () => {
    row.push(cell);
    cell = "";
    closed = false;
  };
  const endRow = () => {
    endCell();
    if (!(row.length === 1 && row[0] === "" && !started)) {
      rows.push(row);
      lines.push(rowLine);
    }
    row = [];
    started = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        if (c === "\n" || (c === "\r" && text[i + 1] !== "\n")) line++;
        cell += c;
      }
      continue;
    }
    if (c === ",") {
      started = true;
      endCell();
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
    } else if (c === '"') {
      if (cell !== "" || closed) return { error: `Line ${line}: a quote in the middle of a field.` };
      quoted = true;
      started = true;
    } else if (closed) {
      return { error: `Line ${line}: text after a closing quote.` };
    } else {
      cell += c;
      started = true;
    }
  }
  if (quoted) return { error: `Line ${line}: a quoted field is never closed.` };
  if (started || cell !== "" || row.length > 0) endRow();
  return { rows, lines };
}

const SPREADSHEET_NAME = /\.(xlsx|xlsm|xlsb|xls|ods|numbers)$/i;
const SAVE_AS = "In your spreadsheet choose Save As (or Download) and pick “CSV UTF-8”.";

/** A sentence when the file is a spreadsheet, not a CSV — by its name, or by
 *  the bytes every .xlsx / .ods (a zip: PK and its record marker) and .xls (an OLE
 *  file) opens with — or
 *  null. `head` is the file's first bytes. */
export function spreadsheetProblem(name, head) {
  // A zip opens with PK and a record marker (3 4, 5 6 or 7 8) — "PK" alone is
  // also a CSV that starts with a column named PK.
  const zip =
    head[0] === 0x50 &&
    head[1] === 0x4b &&
    ((head[2] === 3 && head[3] === 4) || (head[2] === 5 && head[3] === 6) || (head[2] === 7 && head[3] === 8));
  const ole = head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0;
  return SPREADSHEET_NAME.test(name) || zip || ole
    ? `That's a spreadsheet file, not a CSV. ${SAVE_AS}`
    : null;
}

/** A sentence when the header line is separated by semicolons or tabs — Excel
 *  does this in many locales — instead of commas, or null. Only the header
 *  line outside quotes is read, and only when it holds no comma at all. */
export function delimiterProblem(text) {
  const header = text.replace(/^\ufeff/, "").split(/\r\n|\n|\r/, 1)[0].replace(/"[^"]*"/g, "");
  if (header.includes(",")) return null;
  const other = header.includes(";") ? "semicolons" : header.includes("\t") ? "tabs" : null;
  return other ? `That file is separated by ${other}, not commas. ${SAVE_AS}` : null;
}

/** The file's own size, row, column and cell limits, as a sentence or null.
 *  `rows` includes the header. */
export function limitProblem(bytes, rows) {
  if (bytes > CSV_LIMITS.maxBytes) {
    return `That file is ${(bytes / 1e6).toFixed(1)} MB; an import takes at most ${CSV_LIMITS.maxBytes / 1e6} MB.`;
  }
  if (rows.length - 1 > CSV_LIMITS.maxRows) {
    return `That file has ${rows.length - 1} rows; an import takes at most ${CSV_LIMITS.maxRows}. Split it and import each part.`;
  }
  const width = Math.max(0, ...rows.map((r) => r.length));
  if (width > CSV_LIMITS.maxColumns) {
    return `That file has ${width} columns; an import takes at most ${CSV_LIMITS.maxColumns}.`;
  }
  const longest = rows.findIndex((r) => r.some((c) => c.length > CSV_LIMITS.maxCellChars));
  if (longest >= 0) {
    return `Line ${longest + 1} has a cell over ${CSV_LIMITS.maxCellChars} characters.`;
  }
  return null;
}

// ── Mapping ─────────────────────────────────────────────────────────────

// Headers compare ignoring case, edges and the separator: `signed_up`, `Signed Up`
// and `signed-up` are one name.
const norm = (s) => s.trim().toLowerCase().replace(/[\s_-]+/g, " ");

/** Which column feeds which field. A header matches a field when it is the
 *  field's name, or its label ignoring case and surrounding space — and only
 *  when that match is the one: a header two columns share, or two fields
 *  claim, matches none, and the person picks. Answers `{ mapping, duplicates }`:
 *  `mapping` is `{ [fieldName]: columnIndex | null }`, `duplicates` the header
 *  names a field could take that appear twice. */
export function autoMap(header, fields) {
  const counts = new Map();
  for (const h of header) counts.set(norm(h), (counts.get(norm(h)) ?? 0) + 1);
  // A repeated header only matters when a field could take it: two blank or
  // unrelated columns the person leaves on "Don't import" block nothing.
  const wanted = new Set(fields.flatMap((f) => [norm(f.name), norm(f.label)]));
  const duplicates = [
    ...new Set(header.filter((h) => counts.get(norm(h)) > 1 && wanted.has(norm(h)))),
  ];
  const mapping = {};
  const claimed = new Map();
  for (const f of fields) {
    const hits = header
      .map((h, i) => (norm(h) === norm(f.name) || norm(h) === norm(f.label) ? i : -1))
      .filter((i) => i >= 0 && counts.get(norm(header[i])) === 1);
    mapping[f.name] = hits.length === 1 ? hits[0] : null;
    if (hits.length === 1) claimed.set(hits[0], (claimed.get(hits[0]) ?? 0) + 1);
  }
  for (const f of fields) {
    if (mapping[f.name] !== null && claimed.get(mapping[f.name]) > 1) mapping[f.name] = null;
  }
  return { mapping, duplicates };
}

// ── Reading cells ───────────────────────────────────────────────────────

/** One CSV cell as the wire value the manager takes, or `{ problem }`. Reads
 *  nothing it would have to guess: an empty cell is null; a number is plain
 *  digits (no thousands separators, no `007` — that is an identifier, map it
 *  to a text field); a boolean is `true` / `false`; a date is `YYYY-MM-DD`; a
 *  datetime is ISO 8601 with its UTC offset; a choice is one of the field's
 *  options. The server's own checks (a real calendar day, bounds) re-run at
 *  commit. */
export function readCell(field, raw) {
  const text = raw.trim();
  if (text === "") return { value: null };
  return (CODECS[field.type] ?? TEXT).read(text, field, raw);
}

/** The file's data rows read through a mapping, ready to preview and to send:
 *  `{ records, issues }`. A record holds only mapped fields, keyed by field
 *  name — an `id`, a member or a workspace column in the file is never
 *  carried. An issue is `{ line, column, message }`, `line` being the file's
 *  own line number — `lines` from parseCsv, which counts a quoted cell's
 *  breaks and skips no blank line — so the person finds it in their editor. Rows shorter or longer than the header are an issue each. */
export function readRows(rows, fields, mapping, lines = []) {
  const [header, ...data] = rows;
  const records = [];
  const issues = [];
  data.forEach((cells, i) => {
    const line = lines[i + 1] ?? i + 2;
    if (cells.length !== header.length) {
      issues.push({
        line,
        column: null,
        message: `has ${cells.length} cells but the header has ${header.length}`,
      });
    }
    const record = {};
    for (const f of fields) {
      const col = mapping[f.name];
      if (col === null || col === undefined) continue;
      const read = readCell(f, cells[col] ?? "");
      if (read.problem) {
        const raw = (cells[col] ?? "").trim();
        const shown = raw.length > 40 ? `${raw.slice(0, 40)}…` : raw;
        issues.push({ line, column: f.label, message: `${f.label} “${shown}” ${read.problem}` });
      }
      else record[f.name] = read.value;
    }
    for (const f of fields) {
      const col = mapping[f.name];
      if (f.required && col !== null && col !== undefined && record[f.name] === null) {
        issues.push({ line, column: f.label, message: `${f.label} is required` });
      }
    }
    records.push(record);
  });
  return { records, issues };
}

/** The required fields no column feeds — a reason the import can't start. */
export function unmappedRequired(fields, mapping) {
  return fields.filter((f) => f.required && (mapping[f.name] ?? null) === null);
}
