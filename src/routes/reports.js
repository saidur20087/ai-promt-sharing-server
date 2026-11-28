import { Router } from "express";
import { cols } from "../db.js";
import { verifyJWT } from "../middleware/auth.js";
import { ah, HttpError, mustId, str } from "../utils.js";

const router = Router();
const REASONS = ["Inappropriate Content", "Spam", "Copyright Violation", "Misleading or Low Quality", "Other"];

router.post(
  "/",
  verifyJWT,
  ah(async (req, res) => {
    const { prompts, reports } = await cols();
    const promptId = mustId(req.body?.promptId);
    const reason = str(req.body?.reason, 60);
    const description = str(req.body?.description, 500);
    if (!REASONS.includes(reason)) throw new HttpError(400, "Please select a valid reason");

    const prompt = await prompts.findOne({ _id: promptId });
    if (!prompt) throw new HttpError(404, "Prompt not found");
    if (prompt.creatorEmail === req.user.email) throw new HttpError(403, "You cannot report your own prompt");

    const duplicate = await reports.findOne({ promptId, reporterEmail: req.user.email, status: "pending" });
    if (duplicate) throw new HttpError(409, "You already reported this prompt");

    await reports.insertOne({
      promptId,
      promptTitle: prompt.title,
      creatorEmail: prompt.creatorEmail,
      creatorName: prompt.creatorName,
      reporterEmail: req.user.email,
      reporterName: req.user.name,
      reason,
      description,
      status: "pending",
      createdAt: new Date(),
    });
    res.status(201).json({ reported: true });
  })
);

export default router;
