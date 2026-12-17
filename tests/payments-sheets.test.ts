import { describe, expect, it } from "vitest";
import crypto from "crypto";
import { simulatePayment, simulateRefund } from "@/lib/payments";
import { makeSyncJob, parseDelimited, pivot, summarise, toCSV } from "@/lib/sheets";
import { generateFormFromPrompt } from "@/lib/agent";
import { verifySignature } from "@/lib/razorpayServer";

describe("payment simulation", () => {
  it("creates paid/failed payments with ids and refunds", () => {
    const p = simulatePayment({ formId: "f1", amount: 500, method: "UPI", outcome: "paid" });
    expect(p.status).toBe("paid");
    expect(p.orderId).toMatch(/^order_/);
    expect(p.paymentId).toMatch(/^pay_/);
    expect(p.simulated).toBe(true);
    expect(simulateRefund(p).status).toBe("refunded");
  });
  it("verifies Razorpay HMAC signature helper", () => {
    const secret = "test_secret";
    const sig = crypto.createHmac("sha256", secret).update("order_1|pay_1").digest("hex");
    expect(verifySignature("order_1", "pay_1", sig, secret)).toBe(true);
    expect(() => verifySignature("order_1", "pay_1", "bad", secret)).toThrow();
  });
});

describe("sheets summaries and sync", () => {
  const { form } = generateFormFromPrompt("coaching admission form with student name, class, parent mobile, ₹500 fee");
  const classField = form.fields.find((f) => f.label === "Class")!;
  const responses = [
    { id: "r1", formId: form.id, submittedAt: new Date().toISOString(), answers: { [classField.id]: "Class 10" }, status: "Converted" as const, notes: "" },
    { id: "r2", formId: form.id, submittedAt: new Date().toISOString(), answers: { [classField.id]: "Class 10" }, status: "New" as const, notes: "" },
  ];
  const payments = [simulatePayment({ formId: form.id, amount: 500, method: "UPI", outcome: "paid" })];
  it("summarises like sheet formulas", () => {
    const s = summarise(form, responses, payments);
    expect(s.totalResponses).toBe(2);
    expect(s.paymentTotal).toBe(500);
    expect(s.conversionRate).toBe(50);
  });
  it("pivots choice fields", () => {
    expect(pivot(form, responses, classField.id)).toEqual([{ label: "Class 10", count: 2 }]);
  });
  it("parses TSV paste and writes CSV", () => {
    expect(parseDelimited("A\tB\n1\t2")).toEqual([["A", "B"], ["1", "2"]]);
    expect(toCSV([["a", 'b"c']])).toBe('"a","b""c"');
  });
  it("creates sync jobs", () => {
    expect(makeSyncJob(form.id, "response").status).toBe("synced");
    expect(makeSyncJob(form.id, "payment", false).status).toBe("failed");
  });
});
