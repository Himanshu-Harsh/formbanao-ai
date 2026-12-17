import { FormDef, Payment, uid } from "./types";
import { visibleFields } from "./agent";

/**
 * Razorpay integration boundary.
 * - PAYMENT_MODE=simulate (default): local simulated checkout, no real money.
 * - PAYMENT_MODE=razorpay: server routes create real orders with
 *   RAZORPAY_KEY_ID/KEY_SECRET, verify signatures, and handle webhooks.
 * The UI calls the same helpers either way.
 */
export const PAYMENT_METHODS = ["UPI", "Card", "Netbanking", "Wallet"] as const;

export function simulateOrder(amount: number): { orderId: string; amount: number; currency: "INR"; simulated: true } {
  return { orderId: `order_${uid("sim").slice(4)}`, amount, currency: "INR", simulated: true };
}

export function simulatePayment(input: {
  formId: string; amount: number; method: string;
  outcome: "paid" | "failed" | "cancelled"; responseId?: string;
}): Payment {
  const order = simulateOrder(input.amount);
  return {
    id: uid("pay"), formId: input.formId, responseId: input.responseId,
    amount: input.amount, method: input.method, status: input.outcome,
    orderId: order.orderId, paymentId: `pay_${uid("sim").slice(4)}`,
    createdAt: new Date().toISOString(), simulated: true,
  };
}

export function simulateRefund(payment: Payment): Payment {
  return { ...payment, status: "refunded" };
}

/**
 * Computes the effective INR payment amount for the current answers,
 * supporting fixed fees, option-tiered pricing (e.g. Without Hoodie / With Hoodie),
 * multi-select add-ons, and optional quantity multiplication.
 */
export function resolvePaymentAmount(form: FormDef, answers: Record<string, string>): number {
  const visible = visibleFields(form, answers);
  const fee = visible.find((f) => f.type === "payment");
  if (!fee) return 0;

  let unitAmount = fee.amount ?? 0;
  if (fee.priceFieldId) {
    const pricingField = visible.find((f) => f.id === fee.priceFieldId);
    if (pricingField?.optionPrices) {
      const raw = (answers[pricingField.id] ?? "").trim();
      if (raw) {
        const selected = pricingField.type === "checkboxes"
          ? raw.split(",").map((s) => s.trim()).filter(Boolean)
          : [raw];
        const sum = selected.reduce((acc, opt) => acc + (pricingField.optionPrices?.[opt] ?? 0), 0);
        if (sum > 0) unitAmount = sum;
      } else {
        const prices = Object.values(pricingField.optionPrices).filter((n) => n > 0);
        if (prices.length && unitAmount <= 0) unitAmount = Math.min(...prices);
      }
    }
  }

  if (fee.multiplyByQuantity && form.quantityFieldId) {
    const qty = Number(answers[form.quantityFieldId]);
    if (Number.isFinite(qty) && qty >= 1) return Math.round(unitAmount * Math.floor(qty));
  }
  return unitAmount;
}

export const formatINR = (n: number) => `₹${n.toLocaleString("en-IN")}`;
