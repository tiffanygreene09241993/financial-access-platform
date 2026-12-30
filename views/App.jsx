import { useEffect, useMemo, useState } from "react";
import { Button, SelectField, TextField, DateTimeField, Dialog, DialogActions, ConfirmDialog, InlineMessage, TabBar, ActionsMenu, UploadButton, Panel, formatAmount, plural, assetUrl, api, onError, isEmailAddress } from "../kit.js";

const CURRENCY = "USD";
const STATUSES = [["received", "Received"], ["in_review", "In review"], ["pathway_chosen", "Pathway chosen"], ["submitted", "Submitted"], ["funds_accessed", "Funds accessed"], ["stopped", "Stopped"]];
const STATUS = Object.fromEntries(STATUSES);
const RESULTS = [["pending", "Pending"], ["clear", "Clear"], ["flagged", "Flagged"]];
const RESULT = Object.fromEntries(RESULTS);
const TYPES = [["check", "Check"], ["money_order", "Money order"], ["bank_draft", "Bank draft"], ["other", "Other"]];
const TYPE = Object.fromEntries(TYPES);
const METHODS = [["deposit", "Deposit"], ["collection", "Collection"], ["transfer", "Transfer"], ["other", "Other"]];
const METHOD = Object.fromEntries(METHODS);
const CURRENCIES = [["usd", "USD"], ["cad", "CAD"], ["mxn", "MXN"]];
const CUR = Object.fromEntries(CURRENCIES);
const curCode = (i) => (i?.currency || "usd").toUpperCase();
const COUNTRIES = ["United States", "Canada", "Mexico"];
const COUNTRY_CUR = { "United States": "usd", Canada: "cad", Mexico: "mxn" };
const ELIGIBILITY = [["needs_review", "Needs review"], ["eligible", "Eligible"], ["restricted", "Restricted"]];
const ELIG = Object.fromEntries(ELIGIBILITY);
const countryOpts = COUNTRIES.map((c) => ({ value: c, label: c }));
const opts = (a) => a.map(([value, label]) => ({ value, label }));

const fmtDate = (d) => {
  if (!d) return "";
  const [y, m, day] = String(d).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};
const first = (n) => (n || "").trim().split(/\s+/)[0] || "Unnamed";

const CSS = `
.fa{max-width:640px;margin:0 auto;padding:calc(var(--pristine-size-gap)*5) var(--pristine-size-panel) calc(var(--pristine-size-gap)*10);font-size:17px;line-height:1.6;color:var(--pristine-fg);font-family:var(--pristine-font);display:flex;flex-direction:column;gap:calc(var(--pristine-size-gap)*4)}
.fa h1,.fa h2,.fa h3{margin:0;font-family:var(--pristine-type-display-family);font-weight:600;font-size:26px;line-height:1.25}
.fa h3{font-size:20px}
.fa .lbl{font-size:14px;font-weight:500;color:var(--pristine-fg-muted)}
.fa .mut{color:var(--pristine-fg-muted)}
.fa .num{font-variant-numeric:tabular-nums}
.fa .stack{display:flex;flex-direction:column;gap:calc(var(--pristine-size-gap)*2)}
.fa .row{display:flex;gap:var(--pristine-size-gap);align-items:center;justify-content:space-between;flex-wrap:wrap}
.fa .card{background:#fff;border:1px solid var(--pristine-stroke);border-radius:var(--pristine-radius-card);padding:calc(var(--pristine-size-gap)*3);animation:fade 200ms ease}
.fa .item{display:flex;width:100%;text-align:left;font:inherit;color:inherit;background:#fff;border:1px solid var(--pristine-stroke);border-radius:var(--pristine-radius-card);padding:calc(var(--pristine-size-gap)*2.5) calc(var(--pristine-size-gap)*3);cursor:pointer;justify-content:space-between;gap:var(--pristine-size-gap);align-items:center;min-height:64px;transition:transform 200ms ease,border-color 200ms ease}
.fa .item:hover{transform:translateY(-2px);border-color:var(--pristine-accent)}
.fa .item:focus-visible,.fa button:focus-visible{outline:2px solid var(--pristine-accent);outline-offset:2px}
.fa .note{background:var(--app-note-amber,color-mix(in srgb,var(--pristine-warning) 18%,var(--pristine-bg-canvas)));color:var(--app-note-amber-ink,var(--pristine-fg));border-radius:6px 16px 16px 16px;padding:calc(var(--pristine-size-gap)*2) calc(var(--pristine-size-gap)*3);display:flex;gap:var(--pristine-size-gap);justify-content:space-between;align-items:center;flex-wrap:wrap;animation:fade 200ms ease}
.fa .note.btn{border:0;width:100%;text-align:left;font:inherit;cursor:pointer;transition:transform 200ms ease}
.fa .note.btn:hover{transform:translateY(-2px)}
.fa .thumb{width:96px;height:72px;border-radius:12px;object-fit:cover;background:var(--pristine-bg-muted);display:flex;align-items:center;justify-content:center;font-size:26px;color:var(--pristine-fg-muted);flex:none}
.fa .tl{border-left:1px solid var(--pristine-stroke);margin-left:6px;padding-left:calc(var(--pristine-size-gap)*2);display:flex;flex-direction:column;gap:var(--pristine-size-gap)}
.fa .link{background:none;border:0;padding:0;font:inherit;color:var(--pristine-accent);cursor:pointer;text-decoration:underline;text-align:left}
@keyframes fade{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
`;

function Thumb({ upload, name }) {
  return upload?.ref
    ? <img className="thumb" src={assetUrl(upload.ref, 480)} alt={upload.name || name} />
    : <div className="thumb" aria-hidden="true">{(name || "?").trim()[0]?.toUpperCase()}</div>;
}

function Field({ f, v, set, err }) {
  if (f.type === "select") return <SelectField label={f.label} value={v ?? ""} onChange={set} options={f.options} required={f.required} placeholder="Choose" error={err} />;
  if (f.type === "date") return <DateTimeField label={f.label} mode="date" value={v || null} onChange={set} required={f.required} />;
  if (f.type === "image") {
    return (
      <div className="stack" style={{ gap: 8 }}>
        <span className="lbl">{f.label}</span>
        <div className="row" style={{ justifyContent: "flex-start" }}>
          <Thumb upload={v} name={f.name} />
          <UploadButton accept="image/*" label={v ? "Replace photo" : "Add a photo"} onFiles={async (files) => {
            try { const u = await api.entity("instruments").upload(files[0], "image"); set({ ref: u.ref, name: u.name, uploadedAt: u.uploadedAt }); } catch (e) { onError(e); }
          }} />
          {v && <Button variant="ghost" onClick={() => set(null)}>Remove</Button>}
        </div>
      </div>
    );
  }
  return <TextField label={f.label} value={v ?? ""} onChange={set} type={f.type === "email" ? "email" : f.type === "money" ? "number" : "text"} multiline={f.type === "textarea"} rows={4} required={f.required} error={err} />;
}

function Editor({ spec, onClose, onSaved }) {
  const { kind, record, fields, title } = spec;
  const [vals, setVals] = useState(() => Object.fromEntries(fields.map((f) => [f.key, record?.[f.key] ?? spec.preset?.[f.key] ?? f.def ?? (f.type === "money" ? "" : null)])));
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const submit = async () => {
    const e = {};
    const body = {};
    for (const f of fields) {
      let v = vals[f.key];
      if (typeof v === "string") v = v.trim();
      if (f.required && !v) e[f.key] = "This is needed.";
      if (f.type === "email" && v && v !== record?.[f.key] && !isEmailAddress(v)) e[f.key] = "Enter an email address, like name@example.com";
      if (f.type === "money") v = v === "" || v == null ? null : Number(v);
      else if (v === "" || v === undefined) v = null;
      body[f.key] = v;
    }
    setErrs(e); setMsg("");
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const ent = api.entity(kind);
      const r = record ? await ent.save(record.id, body) : await ent.create(body);
      onSaved(kind, r.record);
    } catch (x) { setMsg(x.message || "Couldn't save."); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={title} size="wide" closeButton onSubmit={submit}>
      {fields.map((f) => <Field key={f.key} f={{ ...f, name: vals.name }} v={vals[f.key]} err={errs[f.key]} set={(v) => { setVals((o) => ({ ...o, [f.key]: v })); setErrs((o) => ({ ...o, [f.key]: undefined })); }} />)}
      {msg && <InlineMessage state="error" title={msg} />}
      <DialogActions><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" busy={busy}>Save</Button></DialogActions>
    </Dialog>
  );
}

export default function App() {
  const [data, setData] = useState({ cases: [], pathways: [], instruments: [], checks: [] });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("cases");
  const [stack, setStack] = useState([]);
  const [edit, setEdit] = useState(null);
  const [del, setDel] = useState(null);
  const [fCase, setFCase] = useState("");
  const [fPath, setFPath] = useState("");

  const load = () => Promise.all([
    api.entity("cases").list(), api.entity("pathways").list(), api.entity("instruments").list(), api.entity("compliance_checks").list(),
  ]).then(([a, b, c, d]) => setData({ cases: a.records, pathways: b.records, instruments: c.records, checks: d.records })).catch(onError).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);

  const { cases, pathways, instruments, checks } = data;
  const caseById = useMemo(() => Object.fromEntries(cases.map((c) => [c.id, c])), [cases]);
  const pathById = useMemo(() => Object.fromEntries(pathways.map((c) => [c.id, c])), [pathways]);
  const curCode = (i) => (i?.currency || COUNTRY_CUR[caseById[i?.case_id]?.country] || "usd").toUpperCase();
  const view = stack[stack.length - 1] || null;
  const open = (k, id) => setStack((s) => [...s, { k, id }]);
  const back = () => setStack((s) => s.slice(0, -1));
  const caseAmount = (id) => instruments.filter((i) => i.case_id === id).reduce((s, i) => s + (Number(i.amount) || 0), 0);
  const flaggedFor = (id) => checks.filter((c) => c.case_id === id && c.result === "flagged");

  const keyOf = { cases: "cases", pathways: "pathways", instruments: "instruments", compliance_checks: "checks" };
  const saved = (kind, rec) => {
    const k = keyOf[kind];
    setData((d) => ({ ...d, [k]: d[k].some((x) => x.id === rec.id) ? d[k].map((x) => (x.id === rec.id ? rec : x)) : [rec, ...d[k]] }));
    setEdit(null);
  };
  const quick = async (kind, id, fields) => {
    try { const r = await api.entity(kind).save(id, fields); saved(kind, r.record); } catch (e) { onError(e); }
  };

  const caseOptions = cases.map((c) => ({ value: c.id, label: c.customer_name }));
  const specs = {
    cases: (r) => ({ kind: "cases", record: r, title: r ? "Edit case" : "Add a case", fields: [
      { key: "customer_name", label: "Customer name", required: true },
      { key: "customer_email", label: "Customer email", type: "email" },
      { key: "country", label: "Country", type: "select", options: [{ value: "", label: "Not set" }, ...countryOpts] },
      { key: "opened_on", label: "Opened on", type: "date" },
      { key: "pathway_id", label: "Chosen pathway", type: "select", options: [{ value: "", label: "None yet" }, ...pathways.map((p) => ({ value: p.id, label: p.name }))] },
      { key: "status", label: "Status", type: "select", options: opts(STATUSES), def: "received" },
      { key: "legal_eligibility", label: "Legal eligibility", type: "select", options: opts(ELIGIBILITY), def: "needs_review" },
      { key: "notes", label: "Notes", type: "textarea" }] }),
    instruments: (r, preset) => ({ kind: "instruments", record: r, preset, title: r ? "Edit check" : "Add a check", fields: [
      { key: "name", label: "Name", required: true },
      { key: "case_id", label: "Case", type: "select", options: caseOptions, required: true },
      { key: "type", label: "Type", type: "select", options: opts(TYPES), def: "check" },
      { key: "amount", label: "Amount", type: "money" },
      { key: "currency", label: "Currency", type: "select", options: opts(CURRENCIES), def: "usd" },
      { key: "issuer", label: "Issuer" },
      { key: "issue_date", label: "Issue date", type: "date" },
      { key: "image", label: "Photo", type: "image" }] }),
    compliance_checks: (r, preset) => ({ kind: "compliance_checks", record: r, preset, title: r ? "Edit note" : "Add a note", fields: [
      { key: "name", label: "Name", required: true },
      { key: "case_id", label: "Case", type: "select", options: caseOptions, required: true },
      { key: "result", label: "Result", type: "select", options: opts(RESULTS), def: "pending" },
      { key: "checked_on", label: "Checked on", type: "date" },
      { key: "details", label: "Details", type: "textarea" }] }),
    pathways: (r) => ({ kind: "pathways", record: r, title: r ? "Edit pathway" : "Add a pathway", fields: [
      { key: "name", label: "Name", required: true },
      { key: "jurisdiction", label: "Jurisdiction", type: "select", options: [{ value: "", label: "Not set" }, ...countryOpts] },
      { key: "method", label: "Method", type: "select", options: opts(METHODS), def: "deposit" },
      { key: "typical_time", label: "Typical time" },
      { key: "notes", label: "Notes", type: "textarea" }] }),
  };
  const startEdit = (kind, r, preset) => setEdit(specs[kind](r, preset));

  const doDelete = async () => {
    const t = del; setDel(null);
    try { await api.entity(t.kind).remove(t.id); setStack((s) => s.slice(0, -1)); await load(); } catch (e) { onError(e); }
  };

  const Menu = ({ kind, rec, label }) => (
    <div className="row" style={{ justifyContent: "flex-end" }}>
      <Button variant="primary" onClick={() => startEdit(kind, rec)}>Edit</Button>
      <ActionsMenu items={[{ label: "Delete", danger: true, onSelect: () => setDel({ kind, id: rec.id, label }) }]} />
    </div>
  );
  const Back = () => <div><Button variant="ghost" onClick={back}>← Back</Button></div>;
  const Detail = ({ label, children }) => children ? <div><div className="lbl">{label}</div><div>{children}</div></div> : null;

  /* ---------- screens ---------- */
  const casesScreen = () => {
    const shown = cases.filter((c) => !fCase || c.country === fCase);
    const flagged = shown.filter((c) => flaggedFor(c.id).length);
    const rest = shown.filter((c) => !flaggedFor(c.id).length);
    const row = (c, note) => (
      <button key={c.id} className={note ? "note btn" : "item"} onClick={() => open("case", c.id)}>
        <span>
          <strong style={{ fontWeight: 600 }}>{c.customer_name}</strong>
          <div className="mut" style={{ fontSize: 14, color: note ? "inherit" : undefined }}>{note ? flaggedFor(c.id)[0].name : c.country || "—"}</div>
        </span>
        <span style={{ textAlign: "right" }}>
          <div className="num">{caseAmount(c.id) ? `${Number(caseAmount(c.id)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${(instruments.find((i) => i.case_id === c.id && i.currency)?.currency || COUNTRY_CUR[c.country] || "usd").toUpperCase()}` : "No amount yet"}</div>
          <div style={{ fontSize: 14 }}>{STATUS[c.status]}</div>
          <div className="mut" style={{ fontSize: 14 }}>{ELIG[c.legal_eligibility] || "Needs review"}</div>
        </span>
      </button>
    );
    return (
      <>
        <div className="row"><h1>Cases</h1><Button variant="primary" onClick={() => startEdit("cases")}>Add a case</Button></div>
        <p className="mut" style={{ margin: 0 }}>This app only keeps records. It doesn't move money or connect to any bank.</p>
        <SelectField label="Country" value={fCase} onChange={setFCase} options={[{ value: "", label: "All countries" }, ...countryOpts]} />
        {loading ? <p className="mut">Opening the ledger…</p> : !cases.length ? <p className="mut">No cases yet. Add the first check you're keeping track of.</p> : !shown.length ? <p className="mut">No cases in {fCase} yet.</p> : (
          <>
            {flagged.length > 0 && <div className="stack"><h3>Needs a second look</h3>{flagged.map((c) => row(c, true))}</div>}
            {STATUSES.map(([s, l]) => { const g = rest.filter((c) => c.status === s); return g.length ? <div key={s} className="stack"><h3>{l}</h3>{g.map((c) => row(c))}</div> : null; })}
          </>
        )}
      </>
    );
  };

  const caseView = (c) => {
    const ins = instruments.filter((i) => i.case_id === c.id);
    const chk = checks.filter((k) => k.case_id === c.id);
    const flagged = chk.filter((k) => k.result === "flagged");
    const path = pathById[c.pathway_id];
    const events = [
      { t: c.created_at, s: `Case opened${c.opened_on ? " · " + fmtDate(c.opened_on) : ""}` },
      ...ins.map((i) => ({ t: i.created_at, s: `${i.name} recorded` })),
      ...chk.map((k) => ({ t: k.created_at, s: `${k.name} noted as ${RESULT[k.result].toLowerCase()}` })),
    ].sort((a, b) => String(a.t).localeCompare(String(b.t)));
    return (
      <>
        <Back />
        <div className="row"><div><div className="lbl">Case</div><h1>{first(c.customer_name)}'s case</h1></div><Menu kind="cases" rec={c} label={c.customer_name} /></div>
        {flagged.map((k) => (
          <div className="note" key={k.id}>
            <span><strong style={{ fontWeight: 600 }}>{k.name}.</strong> {k.details || "This one needs a second look."}</span>
            <Button variant="secondary" onClick={() => quick("compliance_checks", k.id, { result: "clear" })}>Mark as reviewed</Button>
          </div>
        ))}
        <div className="card stack">
          <SelectField label="Status" value={c.status} onChange={(v) => quick("cases", c.id, { status: v })} options={opts(STATUSES)} />
          <Detail label="Legal eligibility">{ELIG[c.legal_eligibility] || "Needs review"}</Detail>
          <Detail label="Customer email">{c.customer_email}</Detail>
          <Detail label="Country">{c.country}</Detail>
          <Detail label="Opened on"><span className="num">{fmtDate(c.opened_on)}</span></Detail>
          <Detail label="Chosen pathway">{path ? <button className="link" onClick={() => open("pathway", path.id)}>{path.name}</button> : "None chosen yet"}</Detail>
          <Detail label="Notes">{c.notes}</Detail>
        </div>
        <div className="stack">
          <div className="row"><h3>Checks kept</h3><Button variant="primary" onClick={() => startEdit("instruments", null, { case_id: c.id })}>Add a check</Button></div>
          {!ins.length && <p className="mut" style={{ margin: 0 }}>Nothing recorded for this case yet.</p>}
          {ins.map((i) => (
            <button key={i.id} className="item" onClick={() => open("instrument", i.id)}>
              <span className="row" style={{ justifyContent: "flex-start", flexWrap: "nowrap" }}><Thumb upload={i.image} name={i.name} /><span><strong style={{ fontWeight: 600 }}>{i.name}</strong><div className="mut" style={{ fontSize: 14 }}>{TYPE[i.type]}{i.issuer ? ` · ${i.issuer}` : ""}</div></span></span>
              <span className="num">{i.amount != null ? formatAmount(i.amount, curCode(i)) : "—"}</span>
            </button>
          ))}
        </div>
        <div className="stack">
          <div className="row"><h3>Review notes</h3><Button variant="secondary" onClick={() => startEdit("compliance_checks", null, { case_id: c.id })}>Add a note</Button></div>
          {!chk.length && <p className="mut" style={{ margin: 0 }}>No review notes yet.</p>}
          {chk.map((k) => (
            <button key={k.id} className="item" onClick={() => open("check", k.id)}>
              <span><strong style={{ fontWeight: 600 }}>{k.name}</strong><div className="mut num" style={{ fontSize: 14 }}>{k.checked_on ? fmtDate(k.checked_on) : "Not dated"}</div></span>
              <span style={{ fontSize: 14 }}>{RESULT[k.result]}</span>
            </button>
          ))}
        </div>
        <div className="stack">
          <h3>What's been recorded</h3>
          <div className="tl">{events.map((e, i) => <div key={i}>{e.s}<div className="mut num" style={{ fontSize: 14 }}>{e.t ? fmtDate(e.t) : ""}</div></div>)}</div>
        </div>
      </>
    );
  };

  const instrumentView = (i) => {
    const c = caseById[i.case_id];
    return (
      <>
        <Back />
        <div className="row"><div><div className="lbl">Check</div><h1>{i.name}</h1></div><Menu kind="instruments" rec={i} label={i.name} /></div>
        <div className="card stack">
          {i.image?.ref ? <img src={assetUrl(i.image.ref, 480)} alt={i.name} style={{ width: "100%", borderRadius: 12 }} /> : <div className="thumb" style={{ width: "100%", height: 140 }}>{i.name[0]?.toUpperCase()}</div>}
          <Detail label="Amount"><span className="num">{i.amount != null ? formatAmount(i.amount, curCode(i)) : "Not recorded"}</span></Detail>
          <Detail label="Currency">{CUR[i.currency]}</Detail>
          <Detail label="Type">{TYPE[i.type]}</Detail>
          <Detail label="Issuer">{i.issuer}</Detail>
          <Detail label="Issue date"><span className="num">{fmtDate(i.issue_date)}</span></Detail>
          <Detail label="Case">{c ? <button className="link" onClick={() => open("case", c.id)}>{c.customer_name}</button> : "No case"}</Detail>
        </div>
      </>
    );
  };

  const checkView = (k) => {
    const c = caseById[k.case_id];
    return (
      <>
        <Back />
        <div className="row"><div><div className="lbl">Review note</div><h1>{k.name}</h1></div><Menu kind="compliance_checks" rec={k} label={k.name} /></div>
        {k.result === "flagged" && <div className="note"><span>{k.details || "This one needs a second look."}</span><Button variant="secondary" onClick={() => quick("compliance_checks", k.id, { result: "clear" })}>Mark as reviewed</Button></div>}
        <div className="card stack">
          <SelectField label="Result" value={k.result} onChange={(v) => quick("compliance_checks", k.id, { result: v })} options={opts(RESULTS)} />
          <Detail label="Case">{c ? <button className="link" onClick={() => open("case", c.id)}>{c.customer_name}</button> : "No case"}</Detail>
          <Detail label="Checked on"><span className="num">{fmtDate(k.checked_on)}</span></Detail>
          <Detail label="Details">{k.details}</Detail>
        </div>
      </>
    );
  };

  const pathwaysScreen = () => {
    const groups = {};
    pathways.filter((p) => !fPath || p.jurisdiction === fPath).forEach((p) => { (groups[p.jurisdiction || "Anywhere"] ||= []).push(p); });
    return (
      <>
        <div className="row"><h1>Pathways</h1><Button variant="primary" onClick={() => startEdit("pathways")}>Add a pathway</Button></div>
        <SelectField label="Country" value={fPath} onChange={setFPath} options={[{ value: "", label: "All countries" }, ...countryOpts]} />
        {loading ? <p className="mut">Opening the ledger…</p> : !pathways.length ? <p className="mut">No pathways yet. Add the first one you're keeping track of.</p> : !Object.keys(groups).length ? <p className="mut">No pathways for {fPath} yet.</p> :
          Object.keys(groups).sort().map((j) => (
            <div key={j} className="stack"><h3>{j}</h3>
              {groups[j].map((p) => <button key={p.id} className="item" onClick={() => open("pathway", p.id)}><span><strong style={{ fontWeight: 600 }}>{p.name}</strong><div className="mut" style={{ fontSize: 14 }}>{p.typical_time || "Time not noted"}</div></span><span style={{ fontSize: 14 }}>{METHOD[p.method] || ""}</span></button>)}
            </div>
          ))}
      </>
    );
  };

  const pathwayView = (p) => {
    const used = cases.filter((c) => c.pathway_id === p.id);
    return (
      <>
        <Back />
        <div className="row"><div><div className="lbl">Pathway</div><h1>{p.name}</h1></div><Menu kind="pathways" rec={p} label={p.name} /></div>
        <div className="card stack">
          <Detail label="Jurisdiction">{p.jurisdiction}</Detail>
          <Detail label="Method">{METHOD[p.method]}</Detail>
          <Detail label="Typical time">{p.typical_time}</Detail>
          <Detail label="Notes">{p.notes}</Detail>
        </div>
        <div className="stack"><h3>Cases on this pathway</h3>
          {!used.length && <p className="mut" style={{ margin: 0 }}>No cases use it yet.</p>}
          {used.map((c) => <button key={c.id} className="item" onClick={() => open("case", c.id)}><strong style={{ fontWeight: 600 }}>{c.customer_name}</strong><span style={{ fontSize: 14 }}>{STATUS[c.status]}</span></button>)}
        </div>
      </>
    );
  };

  const complianceScreen = () => {
    const list = checks.filter((k) => k.result !== "clear").sort((a, b) => (a.result === b.result ? 0 : a.result === "flagged" ? -1 : 1));
    return (
      <>
        <h1>Compliance</h1>
        <p className="mut" style={{ margin: 0 }}>Every note still waiting or needing a second look, across all cases.</p>
        {loading ? <p className="mut">Opening the ledger…</p> : !list.length ? <p className="mut">Nothing waiting. Every note has been looked at.</p> :
          <div className="stack">{list.map((k) => (
            <button key={k.id} className={k.result === "flagged" ? "note btn" : "item"} onClick={() => open("check", k.id)}>
              <span><strong style={{ fontWeight: 600 }}>{k.name}</strong><div style={{ fontSize: 14 }} className={k.result === "flagged" ? "" : "mut"}>{caseById[k.case_id]?.customer_name || "No case"}</div></span>
              <span style={{ fontSize: 14 }}>{RESULT[k.result]}</span>
            </button>))}
          </div>}
      </>
    );
  };

  let body;
  if (view) {
    const m = { case: [caseById, caseView], pathway: [pathById, pathwayView], instrument: [Object.fromEntries(instruments.map((x) => [x.id, x])), instrumentView], check: [Object.fromEntries(checks.map((x) => [x.id, x])), checkView] }[view.k];
    const rec = m[0][view.id];
    body = rec ? m[1](rec) : <><Back /><p className="mut">This record is no longer here.</p></>;
  } else body = tab === "cases" ? casesScreen() : tab === "pathways" ? pathwaysScreen() : complianceScreen();

  return (
    <div className="fa">
      <style>{CSS}</style>
      <TabBar items={[{ id: "cases", label: "Cases" }, { id: "pathways", label: "Pathways" }, { id: "compliance", label: "Compliance" }]} activeId={tab} onChange={(t) => { setTab(t); setStack([]); }} />
      {body}
      {edit && <Editor spec={edit} onClose={() => setEdit(null)} onSaved={saved} />}
      <ConfirmDialog open={!!del} onCancel={() => setDel(null)} onConfirm={doDelete} title={`Delete “${del?.label || ""}”?`} description="It's removed from the ledger for good." confirmLabel="Delete" />
    </div>
  );
}
