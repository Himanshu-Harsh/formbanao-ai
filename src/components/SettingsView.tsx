"use client";
import { Trash2 } from "lucide-react";
import { Destination, FormDef } from "@/lib/types";

export type GoogleOAuthStatus = {
  connected: boolean;
  email: string | null;
  mode: "simulate" | "google";
  configured: boolean;
  source: "env" | "file" | null;
  connectedAt: string | null;
  redirectHost?: string | null;
  tokenStorage?: "env" | "tmp" | "file";
};

interface Props {
  form: FormDef;
  oauth: GoogleOAuthStatus | null;
  oauthBusy: boolean;
  onDisconnectGoogle: () => void;
  onReplaceForm: (form: FormDef) => void;
  onDeleteForm: () => void;
  onEraseWorkspace: () => void;
}

export default function SettingsView({ form, oauth, oauthBusy, onDisconnectGoogle, onReplaceForm, onDeleteForm, onEraseWorkspace }: Props) {
  const cards = [
    {
      title: "AI agent",
      mode: "Gemini → OpenRouter → Local",
      body: "Create and edit in English, Hinglish or Hindi. Full schema, constraints, and chat history stay preserved across provider fallbacks.",
      status: "Context-preserving fallback chain",
    },
    {
      title: "Razorpay payments",
      mode: "Simulation",
      body: "Test UPI, card, netbanking or wallet payments and refunds. This checkout never moves money.",
      status: "Local ledger",
    },
    {
      title: "Google Sheets",
      mode: oauth ? `SHEETS_MODE=${oauth.mode}` : "SHEETS_MODE=simulate",
      body: "Check each form’s sync log for delivery. A mock sheet is a local preview.",
      status: oauth?.connected ? `Connected${oauth.email ? ` as ${oauth.email}` : ""}` : form.sheet ? `Linked (${form.sheet.mode})` : "Not connected",
    },
  ];

  return (
    <section className="grid gap-4 lg:grid-cols-3">
      {cards.map((c) => (
        <article key={c.title} className="card p-5">
          <h2 className="font-extrabold text-lg">{c.title}</h2>
          <p className="chip bg-lavender text-navy mt-2">{c.mode}</p>
          <p className="text-sm text-slate2 mt-3">{c.body}</p>
          <p className="mt-3 font-semibold text-sm">Status: {c.status}</p>
        </article>
      ))}
      <article className="card p-5 lg:col-span-3">
        <h2 className="font-extrabold text-lg">Connect Google Sheets</h2>
        <p className="text-sm text-slate2 mt-2">
          {oauth?.connected
            ? <>Connected{oauth.email ? <> as <strong>{oauth.email}</strong></> : ""}{oauth.source === "env" ? " (via GOOGLE_REFRESH_TOKEN in .env.local)" : ""}. Mode: <strong>SHEETS_MODE={oauth.mode}</strong>{oauth.mode === "simulate" ? ", set SHEETS_MODE=google in .env.local and restart to sync to real Sheets." : ", new forms will create real spreadsheets."}</>
            : oauth && !oauth.configured
              ? "Google access needs setup. Follow the Google Cloud setup in the README, then restart the app and connect here."
              : "Not connected yet. Connect the Google account where FormBanao should create each form’s linked spreadsheet."}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href="/api/sheets/oauth/start" className="btn-primary">
            {oauth?.connected ? "Reconnect Google Sheets" : "Connect Google Sheets"}
          </a>
          {oauth?.connected && (
            <button className="btn-ghost" disabled={oauthBusy} onClick={onDisconnectGoogle}>
              {oauthBusy ? "Disconnecting…" : "Disconnect"}
            </button>
          )}
        </div>
        <p className="help mt-3">
          With <code>drive.file</code>, FormBanao can only access spreadsheets it creates
          (or files you explicitly open with it), not your whole Drive. That is enough because
          FormBanao creates each linked sheet itself. Linking a pre-existing sheet would need
          the Google Picker. Refresh tokens stay on the server and are never shown here.
        </p>
        {oauth?.redirectHost && (
          <p className="help mt-2">
            OAuth redirect host: <code>{oauth.redirectHost}</code>
            {oauth.tokenStorage === "tmp"
              ? " · Token storage: ephemeral /tmp on this host (reconnect may be needed after redeploys/cold starts)."
              : ""}
          </p>
        )}
        <p className="help mt-2">
          While the Google OAuth app is in <strong>Testing</strong> mode, refresh tokens expire
          after <strong>7 days</strong>. You may need to reconnect weekly until the app is
          published/verified for production.
        </p>
      </article>
      <article className="card p-5 lg:col-span-3">
        <h2 className="font-extrabold text-lg">Data destination for “{form.title}”</h2>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Destination">
          {([["sheets+dashboard", "Google Sheets + Dashboard"], ["sheets-only", "Google Sheets only"], ["dashboard-only", "Dashboard only"]] as [Destination, string][]).map(([value, label]) => (
            <button key={value} aria-pressed={form.destination === value}
              onClick={() => onReplaceForm({ ...form, destination: value })}
              className={`btn border ${form.destination === value ? "bg-royal text-white border-royal" : "bg-white border-bordergrey"}`}>{label}</button>
          ))}
        </div>
        <p className="help mt-2">All modes keep a local copy in this browser. Changes to notes and statuses stay local.</p>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4">
          <button className="btn-danger" onClick={onDeleteForm}><Trash2 size={16}/>Delete this form</button>
          <button className="btn-danger" onClick={onEraseWorkspace}>Erase local workspace</button>
        </div>
      </article>
    </section>
  );
}
