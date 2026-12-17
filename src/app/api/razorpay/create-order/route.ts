import { NextRequest, NextResponse } from "next/server";
import { simulateOrder } from "@/lib/payments";

/**
 * PAYMENT_MODE=simulate (default): returns a local simulated order.
 * PAYMENT_MODE=razorpay: creates a real Razorpay order via REST API using
 * RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (server-only, never exposed).
 */
export async function POST(req: NextRequest) {
  const { amount, receipt } = await req.json().catch(() => ({}));
  const rupees = Number(amount);
  if (!Number.isSafeInteger(Math.round(rupees * 100)) || Math.round(rupees * 100) <= 0) return NextResponse.json({ error: "amount (INR) must be > 0" }, { status: 400 });

  if ((process.env.PAYMENT_MODE ?? "simulate") !== "razorpay") {
    return NextResponse.json({ ...simulateOrder(rupees), keyId: "rzp_test_simulated_local" });
  }
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return NextResponse.json({ error: "Razorpay keys not configured on server" }, { status: 500 });
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount: Math.round(rupees * 100), currency: "INR", receipt: receipt ?? `rcpt_${Date.now()}` }),
  });
  const data = await res.json();
  if (!res.ok) return NextResponse.json({ error: "Razorpay order failed", detail: data }, { status: 502 });
  return NextResponse.json({ orderId: data.id, amount: rupees, currency: "INR", simulated: false, keyId });
}
