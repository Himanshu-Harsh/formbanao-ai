import crypto from "crypto";
/** Verify Razorpay checkout signature: HMAC_SHA256(order_id|payment_id, key_secret). */
export function verifySignature(orderId: string, paymentId: string, signature: string, secret: string): boolean {
  const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}
