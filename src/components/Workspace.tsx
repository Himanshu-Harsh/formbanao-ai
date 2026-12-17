"use client";
import { useRef, useState, ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ExternalLink, MoreHorizontal, Trash2, Undo2, Blocks, ChevronDown, CircleHelp, Eye, FileSpreadsheet, HardDrive, Inbox, LayoutDashboard, Menu, PanelLeft, Plus, Settings, Sparkles, Wallet, X } from "lucide-react";
import { FormDef } from "@/lib/types";

const views = {
  dashboard: ["Dashboard", LayoutDashboard], builder: ["Builder", Sparkles],
  respond: ["Preview", Eye], responses: ["Responses", Inbox], sheets: ["Google Sheets", FileSpreadsheet],
  payments: ["Payments", Wallet], settings: ["Settings", Settings],
} as const;
export type View = keyof typeof views;

interface Props {
  view: View;
  form?: FormDef;
  forms: FormDef[];
  open: (id: string, page: View) => void;
  children: ReactNode;
  busy: boolean;
  undo: () => void;
  canUndo: boolean;
  publish: () => void;
  replaceForm: (form: FormDef) => void;
  deleteForm: (form: FormDef) => void;
}

export default function Workspace({ view, form, forms, open, children, busy, undo, canUndo, publish, replaceForm, deleteForm }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const actions = useRef<HTMLDialogElement>(null);
  const home = view === "dashboard" || !form;
  const full = view === "builder" || view === "responses" || view === "sheets";
  const reduced = useReducedMotion();
  function go(page: View, id = form?.id ?? "", anchor?: string) {
    drawer.current?.close();
    open(id, page);
    requestAnimationFrame(() => {
      if (anchor) {
        const target = document.getElementById(anchor);
        target?.focus(); target?.scrollIntoView({ block: "center" });
      } else {
        document.getElementById("workspace")?.focus({preventScroll:true});
        document.getElementById("workspace")?.scrollTo(0, 0);
      }
    });
  }
  function link(page: View) {
    const [label, Icon] = views[page];
    return <button key={page} title={label} aria-label={label} disabled={busy} aria-current={view === page ? "page" : undefined} onClick={() => go(page)}><Icon/><span>{label}</span></button>;
  }
  const picker = form && <label className="picker"><select aria-label="Active form" title={form.title} value={form.id} disabled={busy} onChange={e => go(home ? "builder" : view, e.target.value)}>
    {forms.map(f => <option key={f.id} value={f.id}>{f.title || "Untitled form"}</option>)}
  </select><ChevronDown size={16}/></label>;
  const nav = <nav aria-label="Workspace navigation">
    <div className="brand"><svg width="33" height="33" viewBox="0 0 36 36" aria-hidden>
      <path fill="var(--orange)" d="M3 8Q3 3 8 3H34L28 12H12V28L3 34Z"/>
      <path fill="var(--orange)" d="M15 15H28L22 24H15Z"/></svg>FormBanao <span>AI</span>
      <button className="icon-btn mobile ml-auto" aria-label="Close navigation" onClick={() => drawer.current?.close()}><X/></button>
    </div>
    <button className="new" disabled={busy} onClick={() => go("dashboard", undefined, "prompt")}><Plus/>New form</button>
    {link("dashboard")}
    <button disabled={busy} onClick={() => go("dashboard", undefined, "templates")}><Blocks/>Templates</button>
    {form && <>
      <p className="nav-caption">Active form</p>
      {picker}
      {link("builder")}{link("respond")}{link("responses")}{link("sheets")}{link("payments")}
    </>}
    <div className="mt-auto pt-6">{form && link("settings")}</div>
    <div className="account"><span>FB</span><div>My workspace<small>Local demo</small></div></div>
  </nav>;
  return <div className={`app-shell h-[100dvh] w-full overflow-hidden flex flex-col ${home ? collapsed ? "workspace collapsed" : "workspace" : ""}`}>
    <a href="#workspace" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-white">Skip navigation</a>
    {home && <aside>{nav}</aside>}
    <dialog className="drawer" aria-label="Menu" ref={drawer}>{nav}</dialog>
    {home ? <header className="toolbar shrink-0">
      <button className="icon-btn desktop" aria-label="Toggle navigation" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><PanelLeft size={19}/></button>
      <button className="icon-btn mobile" aria-label="Open navigation" onClick={() => drawer.current?.showModal()}><Menu size={21}/></button>
      <span className="crumb"><span className="desktop">{view === "dashboard" ? "Dashboard" : form?.title}</span><span className="mobile">FormBanao AI</span></span>
      <span className="ml-auto text-slate2 text-xs flex gap-2 items-center"><HardDrive size={16}/>Local mode</span>
      <button className="icon-btn" aria-label="Help" onClick={() => help.current?.showModal()}><CircleHelp size={20}/></button>
    </header> : <header className="shell-bar flex items-center shrink-0 h-12 border-b border-border bg-white px-2 gap-1">
      <button disabled={busy} className="icon-btn desktop" aria-label="My forms" title="My forms" onClick={() => go("dashboard")}><ArrowLeft/></button>
      <button className="icon-btn mobile" aria-label="Open navigation" onClick={() => drawer.current?.showModal()}><Menu/></button>
      {picker}
      <span className="version text-xs text-slate2" title={form.status}>v{form.version}</span>
      <button className="icon-btn" aria-label="Undo" title="Undo" disabled={busy || !canUndo} onClick={undo}><Undo2/></button>
      <div className="modules desktop" role="navigation" aria-label="Workspace">
        {link("builder")}{link("sheets")}{link("responses")}{link("payments")}{link("settings")}
      </div>
      <button className="icon-btn desktop" aria-label="Test form" title="Test form" aria-pressed={view === "respond"} disabled={busy} onClick={() => go("respond")}><Eye/></button>
      {form.status === "published" && <a className="local-link" aria-label="Open local link" title="Open local link in this browser" href={`/f/${form.slug}`} target="_blank" rel="noreferrer"><ExternalLink/><span>Open local link</span></a>}
      <button className="btn-primary publish" disabled={busy} onClick={publish}>{form.status === "published" && form.paused ? "Reopen" : "Publish"}</button>
      <button className="icon-btn desktop hover:text-[var(--rose)]" aria-label="Delete form" title="Delete this form" disabled={busy} onClick={() => deleteForm(form)}><Trash2/></button>
      <button className="icon-btn" aria-label="Form actions" title="Form actions" disabled={busy} onClick={() => actions.current?.showModal()}><MoreHorizontal/></button>
      <dialog className="popup" ref={actions} aria-label="Form actions">
        <div className="flex items-start gap-2"><h2 className="flex-1">{form.title || "Untitled form"}</h2>
          <button className="icon-btn" aria-label="Close actions" onClick={() => actions.current?.close()}><X/></button></div>
        <p className="text-sm my-3">Version {form.version} · {form.status === "draft" ? "Draft" : form.paused ? "Paused" : "Published"} · Saved in this browser</p>
        <div className="grid gap-2">
          <button className="btn-ghost" onClick={() => { actions.current?.close(); go("respond"); }}>Test form</button>
          {form.status === "published" && <>
            <button className="btn-ghost" onClick={() => { replaceForm({...form, paused: !form.paused}); actions.current?.close(); }}>{form.paused ? "Resume" : "Pause"} responses</button>
            <button className="btn-ghost" onClick={() => { replaceForm({...form, status: "draft"}); actions.current?.close(); }}>Save as draft</button>
          </>}
          <button className="btn-ghost" onClick={() => { actions.current?.close(); help.current?.showModal(); }}>Help</button>
          <button className="btn-danger" onClick={() => { actions.current?.close(); deleteForm(form); }}><Trash2 size={16}/>Delete this form</button>
        </div>
      </dialog>
    </header>}
    <dialog ref={help} className="popup" aria-label="Workspace help">
      <div className="flex justify-between items-center mb-3"><h2>Using FormBanao</h2><button aria-label="Close help" className="icon-btn" onClick={() => help.current?.close()}><X/></button></div>
      <div className="text-sm space-y-3"><p>Describe a form or pick a template. Try “Admission form banao with class, parent mobile and ₹500 fee”. Use Ctrl or ⌘ + Enter to generate.</p>
        <p>Choose the active form to edit questions, test a response or check payments. Test submissions are saved. Payments are simulated.</p>
        <p>Forms and respondent links work in this browser only. Export responses before clearing site data. Check Google Sheets for delivery status.</p></div>
    </dialog>
    <main id="workspace" key={view + (home ? "" : form.id)} className={full ? "min-h-0 flex-1 overflow-hidden" : "min-h-0 flex-1 overflow-auto"} tabIndex={-1} aria-label={views[view][0]}>
      <motion.div className={full ? "h-full min-h-0" : "page-content"} initial={reduced || view === "dashboard" ? false : { opacity: .82, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .22 }}>
        {!home && !full && <div className="page-heading"><h1>{views[view][0]}</h1>
          <button className="btn-ghost" disabled={busy} onClick={() => go("dashboard")}>My forms</button></div>}
        {children}
      </motion.div>
    </main>
  </div>;
}
