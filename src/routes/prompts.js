import { Router } from "express";
import { cols } from "../db.js";
import { verifyJWT } from "../middleware/auth.js";
import {
  ah,
  HttpError,
  mustId,
  escapeRegex,
  pagination,
  paged,
  str,
  maskEmail,
  deletePromptCascade,
} from "../utils.js";

const router = Router();

const DIFFICULTIES = ["Beginner", "Intermediate", "Pro"];
const VISIBILITIES = ["public", "private"];
const NO_CONTENT = { promptContent: 0 }; // list endpoints never leak prompt content

function validatePrompt(body = {}) {
  const data = {
    title: str(body.title, 120),
    description: str(body.description, 600),
    promptContent: str(body.promptContent, 8000),
    usageInstructions: str(body.usageInstructions, 1000),
    category: str(body.category, 60),
    aiTool: str(body.aiTool, 60),
    difficulty: str(body.difficulty, 30),
    visibility: str(body.visibility, 20) || "public",
    thumbnail: str(body.thumbnail, 500),
    tags: Array.isArray(body.tags)
      ? [...new Set(body.tags.map((t) => str(t, 30).toLowerCase()).filter(Boolean))].slice(0, 8)
      : [],
  };
  if (data.title.length < 3) throw new HttpError(400, "Title must be at least 3 characters");
  if (data.description.length < 10) throw new HttpError(400, "Description must be at least 10 characters");
  if (data.promptContent.length < 10) throw new HttpError(400, "Prompt content must be at least 10 characters");
  if (!data.category) throw new HttpError(400, "Category is required");
  if (!data.aiTool) throw new HttpError(400, "AI tool is required");
  if (!DIFFICULTIES.includes(data.difficulty)) throw new HttpError(400, "Invalid difficulty level");
  if (!VISIBILITIES.includes(data.visibility)) throw new HttpError(400, "Invalid visibility");
  if (data.thumbnail && !/^https?:\/\//i.test(data.thumbnail)) throw new HttpError(400, "Invalid thumbnail URL");
  return data;
}

const canAccessContent = (prompt, user) =>
  prompt.visibility === "public" ||
  prompt.creatorEmail === user.email ||
  user.role === "admin" ||
  user.isPremium;

/* ------------------------------ PUBLIC ------------------------------ */

// All Prompts: server-side search + filter + sort + pagination
router.get(
  "/",
  ah(async (req, res) => {
    const { prompts } = await cols();
    const pg = pagination(req, 9, 24);
    const filter = { status: "approved" };

    const q = str(req.query.search ?? req.query.q, 80);
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ title: rx }, { tags: rx }, { aiTool: rx }];
    }
    for (const key of ["category", "aiTool", "difficulty"]) {
      const v = str(req.query[key], 60);
      if (v) filter[key] = v;
    }

    const sorts = {
      popular: { avgRating: -1, reviewCount: -1, createdAt: -1 },
      copied: { copyCount: -1, createdAt: -1 },
      latest: { createdAt: -1 },
    };
    const sort = sorts[req.query.sort] || sorts.latest;

    const [items, total] = await Promise.all([
      prompts.find(filter, { projection: NO_CONTENT }).sort(sort).skip(pg.skip).limit(pg.limit).toArray(),
      prompts.countDocuments(filter),
    ]);
    res.json(paged(items, total, pg));
  })
);

// Home: 6 featured / trending prompts (MongoDB limit)
router.get(
  "/featured",
  ah(async (req, res) => {
    const { prompts } = await cols();
    const items = await prompts
      .find({ status: "approved" }, { projection: NO_CONTENT })
      .sort({ featured: -1, copyCount: -1, avgRating: -1 })
      .limit(6)
      .toArray();
    res.json(items);
  })
);

// Home: random trending tags (aggregation with $unwind / $group / $sample)
router.get(
  "/tags/trending",
  ah(async (req, res) => {
    const { prompts } = await cols();
    const tags = await prompts
      .aggregate([
        { $match: { status: "approved" } },
        { $unwind: "$tags" },
        { $group: { _id: { $toLower: "$tags" }, count: { $sum: 1 } } },
        { $sample: { size: 8 } },
      ])
      .toArray();
    res.json(tags.map((t) => t._id));
  })
);

/* ------------------------------ PRIVATE ----------------------------- */

router.get(
  "/mine",
  verifyJWT,
  ah(async (req, res) => {
    const { prompts } = await cols();
    const pg = pagination(req, 8, 30);
    const filter = { creatorEmail: req.user.email };
    const [items, total] = await Promise.all([
      prompts.find(filter, { projection: NO_CONTENT }).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).toArray(),
      prompts.countDocuments(filter),
    ]);
    res.json(paged(items, total, pg));
  })
);

router.get(
  "/:id",
  verifyJWT,
  ah(async (req, res) => {
    const { prompts, bookmarks } = await cols();
    const _id = mustId(req.params.id);
    const prompt = await prompts.findOne({ _id });
    if (!prompt) throw new HttpError(404, "Prompt not found");

    const isOwner = prompt.creatorEmail === req.user.email;
    const isAdmin = req.user.role === "admin";
    if (prompt.status !== "approved" && !isOwner && !isAdmin) throw new HttpError(404, "Prompt not found");

    const canAccess = canAccessContent(prompt, req.user);
    const bookmark = await bookmarks.findOne({ userEmail: req.user.email, promptId: _id });
    const { promptContent, ...rest } = prompt;

    res.json({
      ...rest,
      ...(canAccess ? { promptContent } : {}), // locked prompts never send their content
      locked: !canAccess,
      isBookmarked: !!bookmark,
      isOwner,
    });
  })
);

router.get(
  "/:id/reviews",
  ah(async (req, res) => {
    const { reviews } = await cols();
    const promptId = mustId(req.params.id);
    const items = await reviews.find({ promptId }).sort({ createdAt: -1 }).limit(50).toArray();
    res.json(items.map((r) => ({ ...r, userEmail: maskEmail(r.userEmail) })));
  })
);

router.get(
  "/:id/analytics",
  verifyJWT,
  ah(async (req, res) => {
    const c = await cols();
    const _id = mustId(req.params.id);
    const prompt = await c.prompts.findOne({ _id });
    if (!prompt) throw new HttpError(404, "Prompt not found");
    if (prompt.creatorEmail !== req.user.email && req.user.role !== "admin") {
      throw new HttpError(403, "Not allowed");
    }
    const breakdown = await c.reviews
      .aggregate([{ $match: { promptId: _id } }, { $group: { _id: "$rating", count: { $sum: 1 } } }])
      .toArray();
    res.json({
      title: prompt.title,
      status: prompt.status,
      copyCount: prompt.copyCount || 0,
      bookmarkCount: prompt.bookmarkCount || 0,
      reviewCount: prompt.reviewCount || 0,
      avgRating: prompt.avgRating || 0,
      createdAt: prompt.createdAt,
      ratingBreakdown: [5, 4, 3, 2, 1].map((star) => ({
        star,
        count: breakdown.find((b) => b._id === star)?.count || 0,
      })),
    });
  })
);

router.post(
  "/",
  verifyJWT,
  ah(async (req, res) => {
    const { prompts } = await cols();
    const data = validatePrompt(req.body);

    // Free users (role "user" without premium) can add only 3 prompts
    if (req.user.role === "user" && !req.user.isPremium) {
      const count = await prompts.countDocuments({ creatorEmail: req.user.email });
      if (count >= 3) {
        throw new HttpError(403, "Free users can add only 3 prompts. Upgrade to Premium to add more.", "LIMIT_REACHED");
      }
    }

    const now = new Date();
    const doc = {
      ...data,
      copyCount: 0,
      status: "pending",
      rejectionFeedback: "",
      featured: false,
      avgRating: 0,
      reviewCount: 0,
      bookmarkCount: 0,
      creatorEmail: req.user.email,
      creatorName: req.user.name,
      creatorPhoto: req.user.image,
      createdAt: now,
      updatedAt: now,
    };
    const result = await prompts.insertOne(doc);
    res.status(201).json({ _id: result.insertedId, status: "pending" });
  })
);

router.put(
  "/:id",
  verifyJWT,
  ah(async (req, res) => {
    const { prompts } = await cols();
    const _id = mustId(req.params.id);
    const prompt = await prompts.findOne({ _id });
    if (!prompt) throw new HttpError(404, "Prompt not found");
    const isAdmin = req.user.role === "admin";
    if (prompt.creatorEmail !== req.user.email && !isAdmin) throw new HttpError(403, "Not allowed");

    const data = validatePrompt(req.body);
    const set = { ...data, updatedAt: new Date() };
    // an edited prompt by its owner goes back to moderation
    if (!isAdmin) {
      set.status = "pending";
      set.rejectionFeedback = "";
    }
    await prompts.updateOne({ _id }, { $set: set });
    res.json({ updated: true, status: set.status || prompt.status });
  })
);

router.delete(
  "/:id",
  verifyJWT,
  ah(async (req, res) => {
    const c = await cols();
    const _id = mustId(req.params.id);
    const prompt = await c.prompts.findOne({ _id });
    if (!prompt) throw new HttpError(404, "Prompt not found");
    if (prompt.creatorEmail !== req.user.email && req.user.role !== "admin") {
      throw new HttpError(403, "Not allowed");
    }
    await deletePromptCascade(c, _id);
    res.json({ deleted: true });
  })
);

// copy count (premium prompts can only be copied by premium users)
router.post(
  "/:id/copy",
  verifyJWT,
  ah(async (req, res) => {
    const { prompts } = await cols();
    const _id = mustId(req.params.id);
    const prompt = await prompts.findOne({ _id });
    if (!prompt) throw new HttpError(404, "Prompt not found");
    const isOwner = prompt.creatorEmail === req.user.email;
    if (prompt.status !== "approved" && !isOwner && req.user.role !== "admin") {
      throw new HttpError(404, "Prompt not found");
    }
    if (!canAccessContent(prompt, req.user)) {
      throw new HttpError(403, "Subscribe to Premium to copy this prompt", "PREMIUM_REQUIRED");
    }
    const updated = await prompts.findOneAndUpdate(
      { _id },
      { $inc: { copyCount: 1 } },
      { returnDocument: "after", projection: { copyCount: 1 } }
    );
    res.json({ copyCount: updated?.copyCount ?? (prompt.copyCount || 0) + 1 });
  })
);

export default router;
