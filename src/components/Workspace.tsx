"use client";
import { useRef, useState, ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Blocks, ChevronDown, CircleHelp, Eye, FileSpreadsheet, HardDrive, Inbox, LayoutDashboard, Menu, PanelLeft, Plus, Settings, Sparkles, Wallet, X } from "lucide-react";
import { FormDef } from "@/lib/types";

const views = {
  dashboard: ["Dashboard", LayoutDashboard], builder: ["AI builder", Sparkles],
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
}

export default function Workspace({ view, form, forms, open, children, busy }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const help = useRef<HTMLDialogElement>(null);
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
        window.scrollTo(0, 0);
      }
    });
  }
  function link(page: View) {
    const [label, Icon] = views[page];
    return <button key={page} disabled={busy} aria-current={view === page ? "page" : undefined} onClick={() => go(page)}><Icon/>{label}</button>;
  }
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
      <label className="picker"><select aria-label="Active form" value={form.id} disabled={busy} onChange={e => go(view === "dashboard" ? "builder" : view, e.target.value)}>
        {forms.map(f => <option key={f.id} value={f.id}>{f.title || "Untitled form"}</option>)}
      </select><ChevronDown size={16}/></label>
      {link("builder")}{link("respond")}{link("responses")}{link("sheets")}{link("payments")}
    </>}
    <div className="mt-auto pt-6">{form && link("settings")}</div>
    <div className="account"><span>FB</span><div>My workspace<small>Local demo</small></div></div>
  </nav>;
  return <div className={collapsed ? "workspace collapsed" : "workspace"}>
    <a href="#workspace" className="sr-only focus:not-sr-only">Skip navigation</a>
    <aside>{nav}</aside>
    <dialog className="drawer" aria-label="Menu" ref={drawer}>{nav}</dialog>
    <header className="toolbar">
      <button className="icon-btn desktop" aria-label="Toggle navigation" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><PanelLeft size={19}/></button>
      <button className="icon-btn mobile" aria-label="Open navigation" onClick={() => drawer.current?.showModal()}><Menu size={21}/></button>
      <span className="crumb"><span className="desktop">{view === "dashboard" ? "Dashboard" : form?.title}</span><span className="mobile">FormBanao AI</span></span>
      <span className="ml-auto text-slate2 text-xs flex gap-2 items-center"><HardDrive size={16}/>Local mode</span>
      <button className="icon-btn" aria-label="Help" onClick={() => help.current?.showModal()}><CircleHelp size={20}/></button>
    </header>
    <dialog ref={help} className="popup" aria-label="Workspace help">
      <div className="flex justify-between items-center mb-3"><h2>Using FormBanao</h2><button aria-label="Close help" className="icon-btn" onClick={() => help.current?.close()}><X/></button></div>
      <div className="text-sm space-y-3"><p>Describe a form or pick a template. Try “Admission form banao with class, parent mobile and ₹500 fee”. Use Ctrl or ⌘ + Enter to generate.</p>
        <p>Choose the active form to edit questions, test a response or check payments. Test submissions are saved. Payments are simulated.</p>
        <p>Forms and respondent links work in this browser only. Export responses before clearing site data. Check Google Sheets for delivery status.</p></div>
    </dialog>
    <main id="workspace" tabIndex={-1}>
      <motion.div key={view} initial={reduced || view === "dashboard" ? false : { opacity: .82, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .22 }}>
        {view !== "dashboard" && <div className="page-heading"><h1>{views[view][0]}</h1>
          <button className="btn-ghost" disabled={busy} onClick={() => go("dashboard")}>My forms</button></div>}
        {children}
      </motion.div>
    </main>
  </div>;
}
