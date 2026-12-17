"use client";
import { use, useEffect, useState } from "react";
import Intake from "@/components/Intake";
import { KEY, loadState } from "@/lib/store";
import { AppState } from "@/lib/types";

export default function RespondentPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    function read(event?: StorageEvent) {
      if (event?.key && event.key !== KEY) return;
      try { setState(loadState()); setError(false); } catch { setError(true); }
    }
    read();
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, []);
  const form = state?.forms.find(x => x.slug === slug);
  return <main className="mx-auto max-w-2xl px-4 py-8">
    <h1 className="mb-5 font-bold text-xl">FormBanao AI</h1>
    {error ? <p role="alert">Could not read browser storage. Check browser permissions and reload.</p>
      : !state ? "Loading form…" : !form ? <div className="card p-6">
        <h2 className="text-xl font-bold">Form unavailable</h2>
        <p className="my-3">Local forms only open in the browser where they were created.</p>
        <a href="/" className="btn-primary">Go to dashboard</a>
      </div> : <Intake key={form.id} state={state} form={form} refresh={setState}/>}
  </main>;
}
