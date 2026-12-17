"use client";
import { FormDef, FormResponse, Payment } from "@/lib/types";
import { formatINR } from "@/lib/payments";

interface Props {
  form: FormDef;
  payments: Payment[];
  responses: FormResponse[];
  onViewResponse: (responseId: string) => void;
  onRefund: (paymentId: string) => void;
}

export default function PaymentsView({ form, payments, responses, onViewResponse, onRefund }: Props) {
  const paid = payments.filter((p) => p.status === "paid");
  const totalCollected = paid.reduce((sum, p) => sum + p.amount, 0);

  return (
    <section className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-extrabold mr-auto">{form.title}</h2>
        <span className="text-xs text-slate2 font-semibold">
          {paid.length} paid · {formatINR(totalCollected)} collected
        </span>
        <span className="chip warning">Razorpay simulation. No money moved.</span>
      </div>
      <div className="mt-4 overflow-auto max-h-[65dvh] rounded-xl border border-bordergrey">
        <table className="sheet-grid w-full min-w-[760px]">
          <thead className="sticky top-0 z-10">
            <tr>
              <th>Payment ID</th>
              <th>Order ID</th>
              <th>Amount</th>
              <th>Method</th>
              <th>Status</th>
              <th>Created</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => {
              const linked = responses.find((r) => r.paymentId === p.paymentId);
              const badge = p.status === "paid" ? "positive" : p.status === "refunded" ? "bg-lavender text-slate2" : "negative";
              return (
                <tr key={p.id}>
                  <td>
                    {p.paymentId}
                    {linked && (
                      <button className="block underline text-royal py-1" onClick={() => onViewResponse(linked.id)}>
                        View registration
                      </button>
                    )}
                  </td>
                  <td>{p.orderId}</td>
                  <td>{formatINR(p.amount)}</td>
                  <td>{p.method}</td>
                  <td><span className={`chip ${badge}`}>{p.status}</span></td>
                  <td>{new Date(p.createdAt).toLocaleString("en-IN")}</td>
                  <td>
                    {p.status === "paid" ? (
                      <button className="btn-ghost !min-h-[40px]" onClick={() => onRefund(p.id)}>
                        Simulate refund
                      </button>
                    ) : "—"}
                  </td>
                </tr>
              );
            })}
            {payments.length === 0 && <tr><td colSpan={7} className="text-slate2">No payments yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="help mt-3">Refunds update this local ledger. Existing registrations still count toward capacity.</p>
    </section>
  );
}
