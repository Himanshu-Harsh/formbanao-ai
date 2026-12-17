"use client";
import { ReactNode, useEffect, useRef, useState } from "react";
import { ArrowUp, Check, CodeXml, List, Monitor, PanelLeft, PanelRight, Plus, SlidersHorizontal, Smartphone, Sparkles, X } from "lucide-react";
import { FormDef, THEMES, uid } from "@/lib/types";
import FormRenderer from "./FormRenderer";
import FieldInspector from "./FieldInspector";

interface Props {
  form: FormDef;
  seats: number;
  replaceForm: (form: FormDef) => void;
  busy: boolean;
  answers: Record<string, string>;
  answer: (id: string, value: string) => void;
  chat: string;
  setChat: (value: string) => void;
  chatLog: {role: string; text: string}[];
  clarify: {options?: string[]} | null;
  sendChat: (text?: string) => void;
}

function Copilot({ chat, setChat, chatLog, clarify, sendChat, busy }: Pick<Props, "chat" | "setChat" | "chatLog" | "clarify" | "sendChat" | "busy">) {
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [chatLog, busy]);
  return <>
    <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3" ref={log} role="log" tabIndex={0} aria-label="Conversation">
      {!chatLog.length && <div className="suggestions">
        <Sparkles className="text-royal mb-3" size={24}/>
        <h2>What should change?</h2>
        <p className="mt-2 mb-5 text-slate2">Describe an edit in English, Hindi or Hinglish. Try one of these to start.</p>
        {["Add parent email", "Mobile optional karo", "ईमेल निकाल दो", "Change the theme to green"].map(prompt =>
          <button key={prompt} onClick={() => {setChat(prompt); document.getElementById("chat")?.focus();}}>{prompt}</button>)}
      </div>}
      {chatLog.map((m,i) => <p key={i} className={m.role === "you" ? "bg-lavender rounded-xl px-3 py-2 ml-6" : "mr-3"}>{m.text}</p>)}
      {clarify?.options?.map(o => <button key={o} className="btn-ghost" disabled={busy} onClick={() => sendChat(o)}>{o}</button>)}
      {busy && <p role="status">Updating your form…</p>}
    </div>
    <div className="chat-box">
      <textarea id="chat" rows={2} aria-label="Message AI" placeholder={clarify ? "Reply to the question…" : "Describe an edit…"} value={chat} onChange={e => setChat(e.target.value)}
        onKeyDown={e => { if (!e.nativeEvent.isComposing && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); } }}/>
      <div className="flex justify-between items-center pl-1">
        <span className="text-xs text-slate2">Shift + Enter for a new line</span>
        <button className="btn-primary" aria-label="Send" disabled={busy || !chat.trim()} onClick={() => sendChat()}><ArrowUp/></button>
      </div>
    </div>
  </>;
}

function SidePane({ side, open, close, tabs, children }: {
  side: "left" | "right"; open: boolean; close: () => void; tabs: ReactNode; children: ReactNode;
}) {
  const left = side === "left";
  const name = left ? "AI chat and fields" : "Inspector";
  const [width, setWidth] = useState(left ? 300 : 320);
  const [max, setMax] = useState(480);
  useEffect(() => {
    const measure = () => setMax(Math.max(260, Math.min(480, Math.floor(window.innerWidth * .31))));
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  const size = Math.min(width, max);
  const resize = (px: number) => setWidth(Math.max(260, Math.min(max, px)));
  return <section id={side} aria-label={name} className="side-pane" data-open={open} inert={!open} style={{width: open ? size : 0}}>
    <div className="side-pane-body flex h-full flex-col min-w-0 overflow-hidden">
      <div className="module-bar">
        {tabs}
        <button className="icon-btn ml-auto" aria-label={"Close " + name} onClick={close}><X/></button>
      </div>
      {children}
    </div>
    {open && <div role="separator" tabIndex={0} className="splitter" aria-label={"Resize " + name} aria-orientation="vertical"
      aria-valuenow={size} aria-valuemin={260} aria-valuemax={max} aria-controls={side}
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(left ? e.clientX : window.innerWidth - e.clientX); }}
      onKeyDown={e => {
        const step = left ? 16 : -16;
        if (e.key === "ArrowLeft") resize(size - step);
        else if (e.key === "ArrowRight") resize(size + step);
        else if (e.key === "Home") resize(260);
        else if (e.key === "End") resize(max);
        else return;
        e.preventDefault();
      }}/>}
  </section>;
}

const narrow = () => typeof window !== "undefined" && window.matchMedia("(max-width: 980px)").matches;

export default function Builder(props: Props) {
  const {form, seats, busy, replaceForm, answers, answer} = props;
  const [left, setLeft] = useState(() => !narrow());
  const [right, setRight] = useState(() => !narrow());
  const [outline, setOutline] = useState(false);
  const [json, setJson] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [selected, setSelected] = useState("");
  const field = form.fields.find(f => f.id === selected) ?? form.fields[0];
  useEffect(() => {
    const query = window.matchMedia("(max-width: 980px)");
    function adapt() { setLeft(!query.matches); setRight(!query.matches); }
    query.addEventListener("change", adapt);
    return () => query.removeEventListener("change", adapt);
  }, []);
  function select(id: string) {
    setSelected(id); setJson(false);
    if (narrow()) setLeft(false);
    setRight(true);
    requestAnimationFrame(() => document.getElementById("preview-" + id)?.scrollIntoView({block:"nearest"}));
  }
  function add() {
    const id = uid("f");
    replaceForm({...form, fields: [...form.fields, {id, type:"text", label:"New question", required:false}]});
    select(id);
  }
  return <section className="studio" aria-label="Form builder">
    {!left && <div className="icon-rail border-r border-border" role="toolbar" aria-label="Open left pane">
      <button className="icon-btn" title="Open AI Chat" aria-label="Open AI Chat" onClick={() => { setOutline(false); setLeft(true); }}><Sparkles/></button>
      <button className="icon-btn" title="Open Fields outline" aria-label="Open Fields outline" onClick={() => { setOutline(true); setLeft(true); }}><List/></button>
    </div>}
    <SidePane side="left" open={left} close={() => setLeft(false)} tabs={<>
      <button aria-pressed={!outline} onClick={() => setOutline(false)}><Sparkles/>AI Chat</button>
      <button aria-pressed={outline} onClick={() => setOutline(true)}><List/>Fields</button>
    </>}>
      {outline ? <div className="outline-list min-h-0 flex-1 overflow-y-auto p-3">
        {form.fields.map((f,i) => <button key={f.id} aria-pressed={field?.id === f.id} onClick={() => select(f.id)}>
          <span className="text-xs w-5 shrink-0">{i+1}</span>{f.label || "Untitled field"}
        </button>)}
        <button className="btn-ghost w-full mt-3" disabled={busy} onClick={add}><Plus/>Add field</button>
      </div> : <Copilot {...props}/>}
    </SidePane>
    <div className="canvas flex flex-col min-w-0 min-h-0 flex-1">
      <div className="module-bar justify-between">
        <button className="icon-btn" title="AI Chat and fields" aria-label="Toggle AI Chat and fields" aria-controls="left" aria-expanded={left} onClick={() => {setLeft(!left); if (narrow()) setRight(false);}}><PanelLeft/></button>
        <div className="flex gap-1" role="group" aria-label="Preview width">
          <button aria-pressed={!mobile} aria-label="Desktop" title="Desktop" onClick={() => setMobile(false)}><Monitor/><span>Desktop</span></button>
          <button aria-pressed={mobile} aria-label="Mobile" title="Mobile" onClick={() => setMobile(true)}><Smartphone/><span>Mobile</span></button>
        </div>
        <button className="icon-btn" title="Inspector and JSON" aria-label="Toggle inspector" aria-controls="right" aria-expanded={right} onClick={() => {setRight(!right); if(narrow()) setLeft(false);}}><PanelRight/></button>
      </div>
      <div className="viewport overflow-y-auto flex-1 min-h-0" tabIndex={0} role="region" aria-label="Live form canvas">
        <fieldset disabled={busy} className={mobile ? "preview mobile-width" : "preview"}>
          <div className="flex gap-2 items-center justify-between flex-wrap mb-3">
            <span className={form.status === "published" && !form.paused ? "text-[var(--green)]" : "text-slate2"}>{form.paused && form.status === "published" ? "Paused" : form.status === "published" ? "Published" : "Draft"} · Local</span>
            <div className="swatches flex" role="group" aria-label="Theme colours">
              {THEMES.map(c => <button key={c} aria-label={"Theme " + c} aria-pressed={form.theme === c} onClick={() => replaceForm({...form, theme:c})}>
                <span style={{background:c}}>{form.theme === c && <Check/>}</span>
              </button>)}
            </div>
          </div>
          <div className="paper" style={{borderTopColor:form.theme}}>
            <textarea rows={1} className="title" aria-label="Form title" placeholder="Form title" value={form.title} onChange={e => replaceForm({...form, title:e.target.value.replace(/\r?\n/g," ")})}/>
            <textarea rows={2} aria-label="Form description" placeholder="Add a description…" value={form.description} onChange={e => replaceForm({...form, description:e.target.value})}/>
            <FormRenderer form={form} answers={answers} onChange={answer} selectedId={field?.id} onSelect={id => {setSelected(id); setJson(false);}}/>
            <button className="btn-ghost mt-6 w-full" onClick={add}><Plus/>Add field</button>
          </div>
          <p className="help">Edits save in this browser. Use Test form to submit a response.</p>
        </fieldset>
      </div>
    </div>
    <SidePane side="right" open={right} close={() => setRight(false)} tabs={<>
      <button aria-pressed={!json} onClick={() => setJson(false)}><SlidersHorizontal/>Inspector</button>
      <button aria-pressed={json} onClick={() => setJson(true)}><CodeXml/>JSON</button>
    </>}>
      {json ? <pre className="min-h-0 flex-1 overflow-auto text-xs p-4" tabIndex={0}>{JSON.stringify(form,null,2)}</pre> :
        <fieldset disabled={busy} className="overflow-y-auto flex-1 min-h-0 min-w-0" key={field?.id}>
          <FieldInspector form={form} field={field} seats={seats} replaceForm={replaceForm} select={select}/>
        </fieldset>}
    </SidePane>
    {!right && <div className="icon-rail border-l border-border" role="toolbar" aria-label="Open right pane">
      <button className="icon-btn" title="Open Inspector" aria-label="Open Inspector" onClick={() => { setJson(false); setRight(true); }}><SlidersHorizontal/></button>
      <button className="icon-btn" title="Open JSON schema" aria-label="Open JSON schema" onClick={() => { setJson(true); setRight(true); }}><CodeXml/></button>
    </div>}
  </section>;
}
