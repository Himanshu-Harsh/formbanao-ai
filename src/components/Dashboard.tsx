"use client";
import { useState } from "react";
import { ArrowUpRight, BriefcaseBusiness, CalendarDays, Copy, Ellipsis, FileText, GraduationCap, Languages, LayoutGrid, List, MessageSquareText, Presentation, Search, Sparkles, Trash2, X } from "lucide-react";
import { AppState, FormDef, uid } from "@/lib/types";
import { TEMPLATES } from "@/lib/store";
import { remaining } from "@/lib/intake";
import VoiceMicButton from "./VoiceMicButton";

interface Props {
  query: string;
  setQuery: (value: string) => void;
  grid: boolean;
  setGrid: (value: boolean) => void;
  state: AppState;
  open: (id: string, page: "builder" | "responses") => void;
  update: (fn: (s: AppState) => AppState) => boolean;
  toast: (message: string) => void;
  busy: boolean;
  generate: (prompt: string) => void;
}

const icons = [GraduationCap, Presentation, MessageSquareText, CalendarDays, BriefcaseBusiness];

export default function Dashboard({ state, open, update, toast, busy, generate, query, setQuery, grid, setGrid }: Props) {
  const [prompt, setPrompt] = useState("");
  const [voiceActive, setVoiceActive] = useState(false);
  const [menu, setMenu] = useState<FormDef | null>(null);
  const forms = state.forms.filter(f => f.title.toLowerCase().includes(query.trim().toLowerCase()));
  function duplicate(form: FormDef) {
    const id = uid("form");
    const now = new Date().toISOString();
    const copy: FormDef = { ...form, id, title: form.title + " (copy)", slug: form.slug + "-" + id,
      createdAt: now, updatedAt: now, status: "draft", paused: false, sheet: undefined, demo: false };
    if (update(s => ({ ...s, forms: [copy, ...s.forms] }))) toast("Duplicated as a draft.");
    setMenu(null);
  }
  function remove(form: FormDef) {
    if (!confirm("Delete “" + form.title + "” and its local responses, simulated payments and sync history? This cannot be undone.")) return;
    if (update(s => ({ forms: s.forms.filter(f => f.id !== form.id), responses: s.responses.filter(r => r.formId !== form.id),
      payments: s.payments.filter(p => p.formId !== form.id), syncJobs: s.syncJobs.filter(j => j.formId !== form.id) }))) toast("Form deleted.");
    setMenu(null);
  }

  return <div className="dashboard">
    <section className="hero">
      <div className="hero-content">
        <h1>Create a form with <span>AI<svg viewBox="0 0 58 10" aria-hidden><path d="M2 8Q18 0 55 4Q23 5 2 8" fill="var(--orange)" stroke="var(--orange)" strokeWidth="2"/></svg></span></h1>
        <p>Describe what you need in English or Hinglish.</p>
        <form className="composer" onSubmit={e => { e.preventDefault(); if (!busy && prompt.trim()) generate(prompt); }}>
          <textarea id="prompt" rows={2} aria-label="Describe your form" placeholder="Workshop ke liye registration form banao with a ₹500 fee…" value={prompt} onChange={e => setPrompt(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit(); }}/>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            {!voiceActive && (
              <span className="flex items-center gap-2 text-xs text-slate2"><Languages size={17}/> English / Hinglish / हिन्दी</span>
            )}
            <div className={voiceActive ? "flex flex-1 items-center gap-2" : "flex items-center gap-2"}>
              <VoiceMicButton
                label="Speak"
                value={prompt}
                onChange={setPrompt}
                onAutoSend={(text) => { if (!busy && text.trim()) generate(text); }}
                onError={toast}
                onActiveChange={setVoiceActive}
                disabled={busy}
              />
              {!voiceActive && (
                <button className="generate" disabled={busy} onClick={() => { if (!prompt.trim()) { document.getElementById("prompt")?.focus(); toast("Describe your form or choose a template below."); } }}>
                  <Sparkles size={17} />{busy ? "Creating…" : "Generate form"}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
      <img className="mascot" src="/paper.svg" width="430" height="310" alt=""/>
    </section>
    <section id="templates" tabIndex={-1}>
      <h2>Start with a template</h2>
      <div className="templates">
        {TEMPLATES.map((t, i) => {
          const Icon = icons[i];
          return <button key={t.name} className="template card" title={t.blurb} disabled={busy} onClick={() => generate(t.prompt)}>
            <span className={"tile tone-" + i}><Icon size={22}/></span><ArrowUpRight size={17}/>
            <span>{t.name}</span>
          </button>;
        })}
      </div>
    </section>
    <section aria-label="Your forms">
      <div className="flex flex-wrap gap-3 items-center mb-4">
        <h2 className="mr-auto">My forms <span className="count">{state.forms.length}</span></h2>
        <div className="search"><Search size={17}/><input id="form-search" aria-label="Search forms" placeholder="Search forms…" value={query} onChange={e => setQuery(e.target.value)}/>
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={16}/></button>}
        </div>
        <div className="switch">{[List, LayoutGrid].map((Icon, i) => <button key={i} aria-label={i ? "Grid view" : "List view"} aria-pressed={grid === !!i} onClick={() => setGrid(!!i)}><Icon size={18}/></button>)}</div>
      </div>
      {!forms.length ? <div className="card text-center p-8">{query ? <>No matching forms. <button className="underline" onClick={() => setQuery("")}>Clear search</button></> : "Create your first form above."}</div> :
        <div className={grid ? "form-grid" : "form-list"}>
          {!grid && <div className="form-row headings"><span>Form name</span><span>Status</span><span>Responses</span><span>Last edited</span></div>}
          {forms.map(f => {
            const count = state.responses.filter(r => r.formId === f.id).length;
            const unit = count === 1 ? "response" : "responses";
            const status = f.status === "draft" ? "Draft" : f.paused ? "Paused" : !remaining(f, state.responses) ? "Full" : "Published";
            return <article key={f.id} className={"form-row " + (grid ? "card" : "")}>
              <button className="form-title" onClick={() => open(f.id, "builder")}>
                <span className="tile" style={{ color: f.theme, backgroundColor: f.theme + "16" }}><FileText size={19}/></span>
                <span>{f.demo ? f.title.replace(/ \(Demo\)$/, "") : f.title || "Untitled form"}{f.demo && <small>Demo</small>}</span>
              </button>
              <span className={"status " + status}>{status}</span>
              <button className="response-link" onClick={() => open(f.id, "responses")} aria-label={count + " " + unit + " for " + f.title}>{count} <span>{unit}</span></button>
              <time dateTime={f.updatedAt}>{new Date(f.updatedAt).toLocaleDateString("en-IN", { day:"numeric", month:"short", year:"numeric" })}</time>
              <button className="icon-btn more" aria-label={"Actions for " + f.title} onClick={() => setMenu(f)}><Ellipsis size={20}/></button>
            </article>;
          })}
        </div>}
    </section>
    {menu && <dialog ref={el => { if (el && !el.open) el.showModal(); }} aria-label="Form actions" className="popup" onCancel={() => setMenu(null)}>
      <div className="flex items-center justify-between gap-3 mb-4"><h2>{menu.title}</h2><button className="icon-btn" aria-label="Close" onClick={() => setMenu(null)}><X/></button></div>
      <div className="grid gap-2"><button className="btn-primary" onClick={() => open(menu.id,"builder")}>Open builder</button>
        <button className="btn-ghost" onClick={() => open(menu.id,"responses")}>Responses</button>
        <button className="btn-ghost" onClick={() => duplicate(menu)}><Copy size={16}/>Duplicate</button>
        <button className="btn-danger" onClick={() => remove(menu)}><Trash2 size={16}/>Delete form</button>
      </div>
    </dialog>}
  </div>;
}
