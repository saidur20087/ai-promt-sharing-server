import { Router } from "express";
import { cols } from "../db.js";
import { verifyJWT } from "../middleware/auth.js";
import { ah, HttpError, mustId } from "../utils.js";

const router = Router();

// Toggle: add if missing, remove if present (unique index also blocks duplicates)
router.post(
  "/toggle",
  verifyJWT,
  ah(async (req, res) => {
    const { prompts, bookmarks } = await cols();
    const promptId = mustId(req.body?.promptId);
    const prompt = await prompts.findOne({ _id: promptId }, { projection: { _id: 1, status: 1, creatorEmail: 1 } });
    if (!prompt) throw new HttpError(404, "Prompt not found");
    if (prompt.status !== "approved" && prompt.creatorEmail !== req.user.email && req.user.role !== "admin") {
      throw new HttpError(404, "Prompt not found");
    }

    const existing = await bookmarks.findOne({ userEmail: req.user.email, promptId });
    if (existing) {
      await bookmarks.deleteOne({ _id: existing._id });
      await prompts.updateOne({ _id: promptId, bookmarkCount: { $gt: 0 } }, { $inc: { bookmarkCount: -1 } });
      return res.json({ bookmarked: false });
    }
    try {
      await bookmarks.insertOne({ userEmail: req.user.email, promptId, createdAt: new Date() });
      await prompts.updateOne({ _id: promptId }, { $inc: { bookmarkCount: 1 } });
    } catch (err) {
      if (err.code !== 11000) throw err; // duplicate from a double click: already bookmarked
    }
    res.json({ bookmarked: true });
  })
);

router.get(
  "/mine",
  verifyJWT,
  ah(async (req, res) => {
    const { bookmarks } = await cols();
    const items = await bookmarks
      .aggregate([
        { $match: { userEmail: req.user.email } },
        { $sort: { createdAt: -1 } },
        { $lookup: { from: "prompts", localField: "promptId", foreignField: "_id", as: "prompt" } },
        { $unwind: "$prompt" },
        { $replaceRoot: { newRoot: { $mergeObjects: ["$prompt", { savedAt: "$createdAt" }] } } },
        { $project: { promptContent: 0 } },
      ])
      .toArray();
    res.json(items);
  })
);

export default router;
