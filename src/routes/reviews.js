import { Router } from "express";
import { cols } from "../db.js";
import { verifyJWT } from "../middleware/auth.js";
import { ah, HttpError, mustId, str, maskEmail, recomputeRating } from "../utils.js";

const router = Router();

// Home: latest good reviews (with the prompt title via $lookup)
router.get(
  "/latest",
  ah(async (req, res) => {
    const { reviews } = await cols();
    const items = await reviews
      .aggregate([
        { $match: { rating: { $gte: 4 } } },
        { $sort: { createdAt: -1 } },
        { $limit: 6 },
        { $lookup: { from: "prompts", localField: "promptId", foreignField: "_id", as: "prompt" } },
        { $unwind: "$prompt" },
        {
          $project: {
            userName: 1,
            userPhoto: 1,
            rating: 1,
            comment: 1,
            createdAt: 1,
            promptTitle: "$prompt.title",
            aiTool: "$prompt.aiTool",
          },
        },
      ])
      .toArray();
    res.json(items);
  })
);

router.get(
  "/mine",
  verifyJWT,
  ah(async (req, res) => {
    const { reviews } = await cols();
    const items = await reviews
      .aggregate([
        { $match: { userEmail: req.user.email } },
        { $sort: { createdAt: -1 } },
        { $lookup: { from: "prompts", localField: "promptId", foreignField: "_id", as: "prompt" } },
        { $unwind: { path: "$prompt", preserveNullAndEmptyArrays: true } },
        { $addFields: { promptTitle: "$prompt.title" } },
        { $project: { prompt: 0 } },
      ])
      .toArray();
    res.json(items.map((r) => ({ ...r, userEmail: maskEmail(r.userEmail) })));
  })
);

router.post(
  "/",
  verifyJWT,
  ah(async (req, res) => {
    const { prompts, reviews } = await cols();
    const promptId = mustId(req.body?.promptId);
    const rating = Number(req.body?.rating);
    const comment = str(req.body?.comment, 500);

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, "Rating must be 1 to 5");
    if (comment.length < 3) throw new HttpError(400, "Please write a short comment");

    const prompt = await prompts.findOne({ _id: promptId, status: "approved" });
    if (!prompt) throw new HttpError(404, "Prompt not found");
    if (prompt.creatorEmail === req.user.email) throw new HttpError(403, "You cannot review your own prompt");

    const canAccess = prompt.visibility === "public" || req.user.isPremium || req.user.role === "admin";
    if (!canAccess) throw new HttpError(403, "Subscribe to Premium to review this prompt", "PREMIUM_REQUIRED");

    const now = new Date();
    await reviews.updateOne(
      { promptId, userEmail: req.user.email },
      {
        $set: { rating, comment, userName: req.user.name, userPhoto: req.user.image, updatedAt: now },
        $setOnInsert: { promptId, userEmail: req.user.email, createdAt: now },
      },
      { upsert: true }
    );
    await recomputeRating(prompts, reviews, promptId);
    res.status(201).json({ saved: true });
  })
);

router.delete(
  "/:id",
  verifyJWT,
  ah(async (req, res) => {
    const { prompts, reviews } = await cols();
    const _id = mustId(req.params.id);
    const review = await reviews.findOne({ _id });
    if (!review) throw new HttpError(404, "Review not found");
    if (review.userEmail !== req.user.email && req.user.role !== "admin") throw new HttpError(403, "Not allowed");
    await reviews.deleteOne({ _id });
    await recomputeRating(prompts, reviews, review.promptId);
    res.json({ deleted: true });
  })
);

export default router;
