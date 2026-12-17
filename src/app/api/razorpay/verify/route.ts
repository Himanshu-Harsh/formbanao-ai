import { NextRequest, NextResponse } from "next/server";
import { verifySignature } from "@/lib/razorpayServer";


export async function POST(req: NextRequest) {
  const { orderId, paymentId, signature } = await req.json().catch(() => ({}));
  if ((process.env.PAYMENT_MODE ?? "simulate") !== "razorpay") {
    return NextResponse.json({ verified: true, simulated: true, note: "Local simulation — no real signature check." });
  }
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret || !orderId || !paymentId || !signature)
    return NextResponse.json({ verified: false, error: "Missing secret or payment fields" }, { status: 400 });
  try {
    return NextResponse.json({ verified: verifySignature(orderId, paymentId, signature, secret), simulated: false });
  } catch {
    return NextResponse.json({ verified: false }, { status: 400 });
  }
}
