import { Router } from "express";
import Stripe from "stripe";
import { cols } from "../db.js";
import { verifyJWT } from "../middleware/auth.js";
import { ah, HttpError, str, safeReturnPath, pickOrigin } from "../utils.js";

const router = Router();
const PRICE_CENTS = 500; // one-time $5

let stripe;
const getStripe = () => {
  if (!process.env.STRIPE_SECRET_KEY) throw new HttpError(500, "Stripe is not configured on the server");
  return (stripe ??= new Stripe(process.env.STRIPE_SECRET_KEY));
};

// Step 1: create a Stripe Checkout session for the logged-in user
router.post(
  "/checkout",
  verifyJWT,
  ah(async (req, res) => {
    if (req.user.isPremium) throw new HttpError(400, "You already have Premium access");
    const returnTo = safeReturnPath(req.body?.returnTo);
    const origin = pickOrigin(req);

    const session = await getStripe().checkout.sessions.create({
      mode: "payment",
      customer_email: req.user.email,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: PRICE_CENTS,
            product_data: {
              name: "PromptCraft Premium",
              description: "One-time payment. Unlock every premium prompt, forever.",
            },
          },
        },
      ],
      metadata: { email: req.user.email },
      success_url: `${origin}/payment/success?session_id={CHECKOUT_SESSION_ID}&returnTo=${encodeURIComponent(returnTo)}`,
      cancel_url: `${origin}/payment?returnTo=${encodeURIComponent(returnTo)}`,
    });
    res.json({ url: session.url });
  })
);

// Step 2: after Stripe redirects back, verify the session with Stripe (never trust the client)
router.post(
  "/confirm",
  verifyJWT,
  ah(async (req, res) => {
    const sessionId = str(req.body?.sessionId, 200);
    if (!sessionId.startsWith("cs_")) throw new HttpError(400, "Invalid session id");

    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== "paid") throw new HttpError(402, "Payment was not completed");
    if (session.metadata?.email !== req.user.email) throw new HttpError(403, "This payment belongs to another account");

    const { payments, users } = await cols();
    // idempotent: refreshing the success page never creates a second transaction
    await payments.updateOne(
      { sessionId },
      {
        $setOnInsert: {
          transactionId: typeof session.payment_intent === "string" ? session.payment_intent : session.id,
          email: req.user.email,
          name: req.user.name,
          amount: (session.amount_total || PRICE_CENTS) / 100,
          currency: session.currency || "usd",
          status: "paid",
          date: new Date(),
        },
      },
      { upsert: true }
    );
    await users.updateOne(
      { email: req.user.email },
      { $set: { isPremium: true, subscription: "Premium", premiumSince: new Date() } }
    );
    const payment = await payments.findOne({ sessionId });
    res.json({ success: true, transactionId: payment?.transactionId });
  })
);

export default router;
