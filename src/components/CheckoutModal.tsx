"use client";
import { useEffect, useRef, useState } from "react";
import { PAYMENT_METHODS, formatINR } from "@/lib/payments";

interface Props {
  amount: number;
  title: string;
  onClose: () => void;
  onOutcome: (outcome: "paid" | "failed" | "cancelled", method: string) => void;
}

/** Simulated Razorpay checkout — clearly labelled, no real money moves. */
export default function CheckoutModal({ amount, title, onClose, onOutcome }: Props) {
  const [method, setMethod] = useState<string>("UPI");
  const [processing, setProcessing] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => { clearTimeout(timer.current); dialog.close(); };
  }, []);
  const act = (outcome: "paid" | "failed" | "cancelled") => {
    if (outcome === "cancelled") return onOutcome(outcome, method);
    setProcessing(true);
    timer.current = setTimeout(() => onOutcome(outcome, method), 700);
  };
  return (
    <dialog ref={ref} className="rounded-2xl w-[94%] max-w-md backdrop:bg-black/50" aria-label="Simulated Razorpay checkout"
      onCancel={e => { e.preventDefault(); if (!processing) onClose(); }}>
      <div className="card w-full max-w-md p-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-bold text-lg">Razorpay Checkout</p>
            <p className="text-sm text-slate2">{title}</p>
          </div>
          <span className="chip bg-amber-100 text-amber-800">SIMULATED · LOCAL</span>
        </div>
        <p className="mt-3 text-3xl font-extrabold">{formatINR(amount)}</p>
        <p className="help">This is a local simulation. No real money moves and no bank/UPI app opens.</p>
        <div className="mt-4 grid grid-cols-2 gap-2" role="group" aria-label="Payment method">
          {PAYMENT_METHODS.map((m) => (
            <button key={m} disabled={processing} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}
              className={`btn border min-h-[48px] ${method === m ? "bg-royal text-white border-royal" : "bg-white border-bordergrey"}`}>{m}</button>
          ))}
        </div>
        {method === "UPI" && <p className="help mt-3">UPI: in real mode Razorpay shows QR / collect request for apps like GPay, PhonePe, Paytm.</p>}
        {method === "Card" && <p className="help mt-3">Card: in real mode Razorpay hosts the card fields — never collect card numbers in your own form.</p>}
        <div className="mt-5 space-y-2">
          <button className="btn-primary w-full" disabled={processing} onClick={() => act("paid")}>
            {processing ? "Processing…" : `Pay ${formatINR(amount)} (simulate success)`}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-ghost" disabled={processing} onClick={() => act("failed")}>Simulate failure</button>
            <button className="btn-ghost" disabled={processing} onClick={() => act("cancelled")}>Cancel</button>
          </div>
          <button className="btn w-full text-slate2" disabled={processing} onClick={onClose}>Close</button>
        </div>
      </div>
    </dialog>
  );
}
