import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";

/**
 * Razorpay webhook. In real mode set RAZORPAY_WEBHOOK_SECRET and point the
 * Razorpay dashboard webhook to /api/razorpay/webhook. Signature is
 * HMAC_SHA256(rawBody, webhookSecret). Persist events to your DB here.
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if ((process.env.PAYMENT_MODE ?? "simulate") === "razorpay") {
    if (!secret) return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
    const signature = req.headers.get("x-razorpay-signature") ?? "";
    const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
    if (!/^[a-f0-9]{64}$/.test(signature) || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }
  let event;
  try { event = JSON.parse(raw || "{}"); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  return NextResponse.json({ received: true, event: event?.event ?? "simulated", simulated: (process.env.PAYMENT_MODE ?? "simulate") !== "razorpay" });
}
