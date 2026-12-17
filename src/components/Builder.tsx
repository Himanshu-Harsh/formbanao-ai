"use client";
import { ReactNode, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUp, Check, CodeXml, List, Monitor, Palette, PanelLeft, PanelRight, Plus, SlidersHorizontal, Smartphone, Sparkles, X } from "lucide-react";
import { FormDef, THEMES, uid } from "@/lib/types";
import { formSurfaceVars, resolveFormStyle } from "@/lib/themes";
import FormRenderer from "./FormRenderer";
import FieldInspector from "./FieldInspector";
import ThemeEditor from "./ThemeEditor";
import VoiceMicButton from "./VoiceMicButton";

export interface AiActivity {
  id: number;
  steps: string[];
  fieldIds: string[];
}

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
  aiActivity?: AiActivity | null;
  toast?: (message: string) => void;
}

const THINKING_PHASES = [
  "Understanding form & pricing intent…",
  "Structuring fields, tiers & logic…",
  "Applying validation & theme preview…",
];

function Copilot({ chat, setChat, chatLog, clarify, sendChat, busy, toast }: Pick<Props, "chat" | "setChat" | "chatLog" | "clarify" | "sendChat" | "busy" | "toast">) {
  const log = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState(0);
  const [voiceActive, setVoiceActive] = useState(false);
  useEffect(() => {
    if (!busy) { setPhase(0); return; }
    const timer = setInterval(() => setPhase((p) => (p + 1) % THINKING_PHASES.length), 750);
    return () => clearInterval(timer);
  }, [busy]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [chatLog, busy, phase]);
  return <>
    <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3" ref={log} role="log" tabIndex={0} aria-label="Conversation">
      {!chatLog.length && <div className="suggestions">
        <Sparkles className="text-royal mb-3" size={24}/>
        <h2>What should change?</h2>
        <p className="mt-2 mb-5 text-slate2">Build a new form or edit anything in English, Hindi or Hinglish.</p>
        {["Add parent email", "Mobile optional karo", "Create farewell form with ₹400 without hoodie and ₹750 with hoodie", "Apply Midnight Dark theme"].map(prompt =>
          <button key={prompt} onClick={() => {setChat(prompt); document.getElementById("chat")?.focus();}}>{prompt}</button>)}
      </div>}
      {chatLog.map((m,i) => <p key={i} className={m.role === "you" ? "bg-lavender rounded-xl px-3 py-2 ml-6" : "mr-3"}>{m.text}</p>)}
      {clarify?.options?.map(o => <button key={o} className="btn-ghost" disabled={busy} onClick={() => sendChat(o)}>{o}</button>)}
      {busy && (
        <div role="status" className="ai-live-pill flex items-center gap-2 rounded-xl border border-border bg-lavender px-3 py-2 text-xs font-semibold text-navy">
          <Sparkles size={14} className="text-royal shrink-0" />
          <span>{THINKING_PHASES[phase]}</span>
        </div>
      )}
    </div>
    <div className="chat-box">
      <textarea id="chat" rows={2} aria-label="Message AI" placeholder={clarify ? "Reply to the question…" : "Describe a form or edit…"} value={chat} onChange={e => setChat(e.target.value)}
        onKeyDown={e => { if (!e.nativeEvent.isComposing && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); } }}/>
      <div className="flex justify-between items-center gap-2 pl-1">
        <VoiceMicButton
          value={chat}
          onChange={setChat}
          onAutoSend={(text) => sendChat(text)}
          onError={toast}
          onActiveChange={setVoiceActive}
          disabled={busy}
        />
        {!voiceActive && (
          <>
            <span className="text-xs text-slate2 mr-auto">Shift + Enter for new line</span>
            <button className="btn-primary" aria-label="Send" disabled={busy || !chat.trim()} onClick={() => sendChat()}><ArrowUp/></button>
          </>
        )}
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
type RightTab = "inspector" | "theme" | "json";

export default function Builder(props: Props) {
  const {form, seats, busy, replaceForm, answers, answer, aiActivity} = props;
  const [left, setLeft] = useState(() => !narrow());
  const [right, setRight] = useState(() => !narrow());
  const [outline, setOutline] = useState(false);
  const [rightTab, setRightTab] = useState<RightTab>("inspector");
  const [mobile, setMobile] = useState(false);
  const [selected, setSelected] = useState("");
  const [activeAiFieldId, setActiveAiFieldId] = useState<string | null>(null);
  const [activeStepIdx, setActiveStepIdx] = useState<number>(-1);
  const [showSteps, setShowSteps] = useState(false);
  const reduced = useReducedMotion();

  const field = form.fields.find(f => f.id === selected) ?? form.fields[0];
  const formStyle = resolveFormStyle(form);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 980px)");
    function adapt() { setLeft(!query.matches); setRight(!query.matches); }
    query.addEventListener("change", adapt);
    return () => query.removeEventListener("change", adapt);
  }, []);

  // Real-time sequential replay animation when AI updates or creates fields
  useEffect(() => {
    if (!aiActivity) return;
    setShowSteps(true);
    if (reduced || !aiActivity.fieldIds.length) {
      setActiveAiFieldId(null);
      setActiveStepIdx(aiActivity.steps.length - 1);
      const doneTimer = setTimeout(() => setShowSteps(false), 2600);
      return () => clearTimeout(doneTimer);
    }
    let idx = 0;
    setActiveAiFieldId(aiActivity.fieldIds[0]);
    setActiveStepIdx(0);
    const stepTimer = setInterval(() => {
      idx += 1;
      if (idx >= aiActivity.fieldIds.length) {
        clearInterval(stepTimer);
        setActiveAiFieldId(null);
        setActiveStepIdx(aiActivity.steps.length - 1);
        return;
      }
      const nextId = aiActivity.fieldIds[idx];
      setActiveAiFieldId(nextId);
      setActiveStepIdx(Math.min(idx, Math.max(0, aiActivity.steps.length - 1)));
      document.getElementById("preview-" + nextId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 220);
    const hideTimer = setTimeout(() => setShowSteps(false), Math.max(2400, aiActivity.fieldIds.length * 220 + 1200));
    return () => {
      clearInterval(stepTimer);
      clearTimeout(hideTimer);
    };
  }, [aiActivity, reduced]);

  function select(id: string) {
    setSelected(id);
    if (rightTab === "json") setRightTab("inspector");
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
        <button className="icon-btn" title="Inspector, theme and JSON" aria-label="Toggle inspector" aria-controls="right" aria-expanded={right} onClick={() => {setRight(!right); if(narrow()) setLeft(false);}}><PanelRight/></button>
      </div>
      <div className="viewport overflow-y-auto flex-1 min-h-0" tabIndex={0} role="region" aria-label="Live form canvas">
        <fieldset disabled={busy} className={mobile ? "preview mobile-width" : "preview"}>
          <div className="flex gap-2 items-center justify-between flex-wrap mb-3">
            <span className={form.status === "published" && !form.paused ? "text-[var(--green)]" : "text-slate2"}>{form.paused && form.status === "published" ? "Paused" : form.status === "published" ? "Published" : "Draft"} · Local</span>
            <div className="flex items-center gap-2">
              <div className="swatches flex" role="group" aria-label="Theme colours">
                {THEMES.map(c => <button key={c} aria-label={"Theme " + c} aria-pressed={form.theme === c} onClick={() => replaceForm({...form, theme:c})}>
                  <span style={{background:c}}>{form.theme === c && <Check/>}</span>
                </button>)}
              </div>
              <button type="button" className="btn-ghost !min-h-[32px] !px-2.5 !py-1 text-xs" onClick={() => { setRightTab("theme"); setRight(true); }}>
                <Palette size={14} /><span>Customize</span>
              </button>
            </div>
          </div>

          <AnimatePresence>
            {(busy || (showSteps && aiActivity?.steps.length)) && (
              <motion.div
                initial={reduced ? false : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? undefined : { opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                role="status"
                className="mb-3 rounded-xl border border-border bg-white px-3 py-2 text-xs flex flex-wrap items-center gap-2 shadow-soft"
              >
                <Sparkles size={14} className="text-royal shrink-0" />
                {busy ? (
                  <span className="font-semibold text-navy">AI agent is updating your form…</span>
                ) : (
                  aiActivity?.steps.map((step, i) => (
                    <span
                      key={step + i}
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${i <= activeStepIdx ? "bg-[var(--active)] text-royal font-semibold" : "bg-lavender text-slate2"}`}
                    >
                      {i <= activeStepIdx && <Check size={12} />}
                      {step}
                    </span>
                  ))
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="paper form-themed overflow-hidden" style={formSurfaceVars(form)}>
            {formStyle.header === "banner" && (
              <div className="ft-banner -mx-6 -mt-6 sm:-mx-9 sm:-mt-9 mb-6 px-6 py-5 sm:px-9">
                {formStyle.badge && <span className="ft-header-badge mb-2 inline-block">{formStyle.badge}</span>}
                <textarea rows={1} className="title ft-title" aria-label="Form title" placeholder="Form title" value={form.title} onChange={e => replaceForm({...form, title:e.target.value.replace(/\r?\n/g," ")})}/>
                <textarea rows={2} className="ft-desc" aria-label="Form description" placeholder="Add a description…" value={form.description} onChange={e => replaceForm({...form, description:e.target.value})}/>
              </div>
            )}
            {formStyle.header !== "banner" && <>
              {formStyle.badge && <span className="ft-header-badge mb-2 inline-block">{formStyle.badge}</span>}
              <textarea rows={1} className="title ft-title" aria-label="Form title" placeholder="Form title" value={form.title} onChange={e => replaceForm({...form, title:e.target.value.replace(/\r?\n/g," ")})}/>
              <textarea rows={2} className="ft-desc" aria-label="Form description" placeholder="Add a description…" value={form.description} onChange={e => replaceForm({...form, description:e.target.value})}/>
            </>}
            <FormRenderer
              form={form}
              answers={answers}
              onChange={answer}
              selectedId={field?.id}
              onSelect={id => {setSelected(id); if (rightTab === "json") setRightTab("inspector");}}
              animateFields
              activeAiFieldId={activeAiFieldId}
            />
            <button className="btn-ghost ft-add mt-6 w-full" onClick={add}><Plus/>Add field</button>
          </div>
          <p className="help">Edits save in this browser. Use Test form to submit a response.</p>
        </fieldset>
      </div>
    </div>
    <SidePane side="right" open={right} close={() => setRight(false)} tabs={<>
      <button aria-pressed={rightTab === "inspector"} onClick={() => setRightTab("inspector")}><SlidersHorizontal/>Inspector</button>
      <button aria-pressed={rightTab === "theme"} onClick={() => setRightTab("theme")}><Palette/>Theme</button>
      <button aria-pressed={rightTab === "json"} onClick={() => setRightTab("json")}><CodeXml/>JSON</button>
    </>}>
      {rightTab === "json" ? <pre className="min-h-0 flex-1 overflow-auto text-xs p-4" tabIndex={0}>{JSON.stringify(form,null,2)}</pre> :
       rightTab === "theme" ? <fieldset disabled={busy} className="overflow-y-auto flex-1 min-h-0 min-w-0">
          <ThemeEditor form={form} replaceForm={replaceForm}/>
        </fieldset> :
        <fieldset disabled={busy} className="overflow-y-auto flex-1 min-h-0 min-w-0" key={field?.id}>
          <FieldInspector form={form} field={field} seats={seats} replaceForm={replaceForm} select={select}/>
        </fieldset>}
    </SidePane>
    {!right && <div className="icon-rail border-l border-border" role="toolbar" aria-label="Open right pane">
      <button className="icon-btn" title="Open Inspector" aria-label="Open Inspector" onClick={() => { setRightTab("inspector"); setRight(true); }}><SlidersHorizontal/></button>
      <button className="icon-btn" title="Open Theme Engine" aria-label="Open Theme Engine" onClick={() => { setRightTab("theme"); setRight(true); }}><Palette/></button>
      <button className="icon-btn" title="Open JSON schema" aria-label="Open JSON schema" onClick={() => { setRightTab("json"); setRight(true); }}><CodeXml/></button>
    </div>}
  </section>;
}
