"use client";
import { useState } from "react";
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
  const act = (outcome: "paid" | "failed" | "cancelled") => {
    if (outcome === "cancelled") return onOutcome(outcome, method);
    setProcessing(true);
    setTimeout(() => onOutcome(outcome, method), 700);
  };
  return (
    <div className="fixed inset-0 z-50 bg-navy/60 flex items-end sm:items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Simulated Razorpay checkout">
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
        <div className="mt-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payment method">
          {PAYMENT_METHODS.map((m) => (
            <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}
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
          <button className="btn w-full text-slate2" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
