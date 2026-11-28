import { Router } from "express";
import { cols } from "../db.js";
import { verifyJWT } from "../middleware/auth.js";
import { ah } from "../utils.js";

const router = Router();

// Home hero numbers
router.get(
  "/public",
  ah(async (req, res) => {
    const { prompts } = await cols();
    const [agg] = await prompts
      .aggregate([
        { $match: { status: "approved" } },
        {
          $group: {
            _id: null,
            prompts: { $sum: 1 },
            copies: { $sum: "$copyCount" },
            creators: { $addToSet: "$creatorEmail" },
          },
        },
        { $project: { _id: 0, prompts: 1, copies: 1, creators: { $size: "$creators" } } },
      ])
      .toArray();
    res.json(agg || { prompts: 0, copies: 0, creators: 0 });
  })
);

// Home: top creators (aggregation: group + sort + limit)
router.get(
  "/top-creators",
  ah(async (req, res) => {
    const { prompts } = await cols();
    const items = await prompts
      .aggregate([
        { $match: { status: "approved" } },
        { $sort: { createdAt: -1 } },
        {
          $group: {
            _id: "$creatorEmail",
            name: { $first: "$creatorName" },
            photo: { $first: "$creatorPhoto" },
            promptCount: { $sum: 1 },
            totalCopies: { $sum: "$copyCount" },
            avgRating: { $avg: "$avgRating" },
          },
        },
        { $sort: { totalCopies: -1, promptCount: -1 } },
        { $limit: 6 },
        {
          $project: {
            _id: 0, // email is never exposed publicly
            name: 1,
            photo: 1,
            promptCount: 1,
            totalCopies: 1,
            avgRating: { $round: ["$avgRating", 1] },
          },
        },
      ])
      .toArray();
    res.json(items);
  })
);

// Creator dashboard analytics
router.get(
  "/creator",
  verifyJWT,
  ah(async (req, res) => {
    const { prompts } = await cols();
    const email = req.user.email;

    const [totals] = await prompts
      .aggregate([
        { $match: { creatorEmail: email } },
        {
          $group: {
            _id: null,
            totalPrompts: { $sum: 1 },
            totalCopies: { $sum: "$copyCount" },
            totalBookmarks: { $sum: "$bookmarkCount" },
          },
        },
      ])
      .toArray();

    const copiesPerPrompt = await prompts
      .find({ creatorEmail: email }, { projection: { title: 1, copyCount: 1 } })
      .sort({ copyCount: -1 })
      .limit(8)
      .toArray();

    const monthly = await prompts
      .aggregate([
        { $match: { creatorEmail: email } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ])
      .toArray();
    let running = 0;
    const growth = monthly.map((m) => {
      running += m.count;
      return { month: m._id, prompts: running };
    });

    res.json({
      totalPrompts: totals?.totalPrompts || 0,
      totalCopies: totals?.totalCopies || 0,
      totalBookmarks: totals?.totalBookmarks || 0,
      copiesPerPrompt: copiesPerPrompt.map((p) => ({ title: p.title, copies: p.copyCount || 0 })),
      growth,
    });
  })
);

export default router;
