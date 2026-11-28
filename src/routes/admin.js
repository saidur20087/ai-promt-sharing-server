import { Router } from "express";
import { cols } from "../db.js";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import {
  ah,
  HttpError,
  mustId,
  idFilter,
  escapeRegex,
  pagination,
  paged,
  str,
  deletePromptCascade,
} from "../utils.js";

const router = Router();
router.use(verifyJWT, requireRole("admin")); // every admin route: valid JWT + admin role

const ROLES = ["user", "creator", "admin"];
const STATUSES = ["pending", "approved", "rejected"];

/* ------------------------------- USERS ------------------------------ */

router.get(
  "/users",
  ah(async (req, res) => {
    const { users } = await cols();
    const pg = pagination(req, 10, 50);
    const filter = {};
    const q = str(req.query.search, 60);
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ name: rx }, { email: rx }];
    }
    const [items, total] = await Promise.all([
      users
        .find(filter, { projection: { name: 1, email: 1, image: 1, role: 1, isPremium: 1, subscription: 1, createdAt: 1, warnings: 1 } })
        .sort({ createdAt: -1 })
        .skip(pg.skip)
        .limit(pg.limit)
        .toArray(),
      users.countDocuments(filter),
    ]);
    res.json(
      paged(
        items.map((u) => ({
          ...u,
          role: ["user", "creator", "admin"].includes(String(u.role).toLowerCase()) ? String(u.role).toLowerCase() : "user",
          isPremium: !!u.isPremium || u.subscription === "Premium" || String(u.role).toLowerCase() === "pro",
        })),
        total,
        pg
      )
    );
  })
);

router.patch(
  "/users/:id/role",
  ah(async (req, res) => {
    const { users } = await cols();
    const role = str(req.body?.role, 20);
    if (!ROLES.includes(role)) throw new HttpError(400, "Invalid role");
    const target = await users.findOne(idFilter(req.params.id));
    if (!target) throw new HttpError(404, "User not found");
    if (target.email === req.user.email) throw new HttpError(400, "You cannot change your own role");
    await users.updateOne({ _id: target._id }, { $set: { role } });
    res.json({ updated: true, role });
  })
);

router.delete(
  "/users/:id",
  ah(async (req, res) => {
    const c = await cols();
    const target = await c.users.findOne(idFilter(req.params.id));
    if (!target) throw new HttpError(404, "User not found");
    if (target.email === req.user.email) throw new HttpError(400, "You cannot delete your own account");

    // remove the user's content too, so nothing orphaned stays in the marketplace
    const theirPrompts = await c.prompts.find({ creatorEmail: target.email }, { projection: { _id: 1 } }).toArray();
    for (const p of theirPrompts) await deletePromptCascade(c, p._id);
    await Promise.all([
      c.reviews.deleteMany({ userEmail: target.email }),
      c.bookmarks.deleteMany({ userEmail: target.email }),
      c.db.collection("session").deleteMany({ $or: [{ userId: target._id }, { userId: String(target._id) }] }),
      c.db.collection("account").deleteMany({ $or: [{ userId: target._id }, { userId: String(target._id) }] }),
      c.users.deleteOne({ _id: target._id }),
    ]);
    res.json({ deleted: true });
  })
);

/* ------------------------------ PROMPTS ----------------------------- */

router.get(
  "/prompts",
  ah(async (req, res) => {
    const { prompts } = await cols();
    const pg = pagination(req, 10, 50);
    const filter = {};
    const status = str(req.query.status, 20);
    if (STATUSES.includes(status)) filter.status = status;
    const q = str(req.query.search, 80);
    if (q) {
      const rx = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ title: rx }, { creatorName: rx }, { aiTool: rx }];
    }
    const [items, total] = await Promise.all([
      prompts.find(filter, { projection: { promptContent: 0 } }).sort({ createdAt: -1 }).skip(pg.skip).limit(pg.limit).toArray(),
      prompts.countDocuments(filter),
    ]);
    res.json(paged(items, total, pg));
  })
);

router.patch(
  "/prompts/:id/status",
  ah(async (req, res) => {
    const { prompts } = await cols();
    const _id = mustId(req.params.id);
    const status = str(req.body?.status, 20);
    if (!["approved", "rejected"].includes(status)) throw new HttpError(400, "Status must be approved or rejected");

    const set = { status, updatedAt: new Date() };
    if (status === "rejected") {
      const feedback = str(req.body?.feedback, 500);
      if (feedback.length < 5) throw new HttpError(400, "Please give rejection feedback (min 5 characters)");
      set.rejectionFeedback = feedback;
      set.featured = false;
    } else {
      set.rejectionFeedback = "";
    }
    const r = await prompts.updateOne({ _id }, { $set: set });
    if (!r.matchedCount) throw new HttpError(404, "Prompt not found");
    res.json({ updated: true, status });
  })
);

router.patch(
  "/prompts/:id/feature",
  ah(async (req, res) => {
    const { prompts } = await cols();
    const _id = mustId(req.params.id);
    const prompt = await prompts.findOne({ _id });
    if (!prompt) throw new HttpError(404, "Prompt not found");
    if (prompt.status !== "approved") throw new HttpError(400, "Only approved prompts can be featured");
    const featured = !prompt.featured;
    await prompts.updateOne({ _id }, { $set: { featured } });
    res.json({ featured });
  })
);

/* ------------------------------ PAYMENTS ---------------------------- */

router.get(
  "/payments",
  ah(async (req, res) => {
    const { payments } = await cols();
    const pg = pagination(req, 10, 50);
    const [items, total, [sum]] = await Promise.all([
      payments.find({}).sort({ date: -1 }).skip(pg.skip).limit(pg.limit).toArray(),
      payments.countDocuments({}),
      payments.aggregate([{ $group: { _id: null, revenue: { $sum: "$amount" } } }]).toArray(),
    ]);
    res.json({ ...paged(items, total, pg), revenue: sum?.revenue || 0 });
  })
);

/* ------------------------------ REPORTS ----------------------------- */

router.get(
  "/reports",
  ah(async (req, res) => {
    const { reports } = await cols();
    const status = str(req.query.status, 20);
    const match = ["pending", "removed", "warned", "dismissed"].includes(status) ? { status } : {};
    const items = await reports
      .aggregate([
        { $match: match },
        { $sort: { createdAt: -1 } },
        { $limit: 100 },
        { $lookup: { from: "prompts", localField: "promptId", foreignField: "_id", as: "prompt" } },
        { $addFields: { promptExists: { $gt: [{ $size: "$prompt" }, 0] } } },
        { $project: { prompt: 0 } },
      ])
      .toArray();
    res.json(items);
  })
);

router.patch(
  "/reports/:id",
  ah(async (req, res) => {
    const c = await cols();
    const _id = mustId(req.params.id);
    const action = str(req.body?.action, 20); // remove | warn | dismiss
    const report = await c.reports.findOne({ _id });
    if (!report) throw new HttpError(404, "Report not found");

    if (action === "remove") {
      await deletePromptCascade(c, report.promptId);
      await c.reports.updateMany({ promptId: report.promptId }, { $set: { status: "removed", resolvedAt: new Date() } });
    } else if (action === "warn") {
      await c.users.updateOne({ email: report.creatorEmail }, { $inc: { warnings: 1 } });
      await c.reports.updateOne({ _id }, { $set: { status: "warned", resolvedAt: new Date() } });
    } else if (action === "dismiss") {
      await c.reports.updateOne({ _id }, { $set: { status: "dismissed", resolvedAt: new Date() } });
    } else {
      throw new HttpError(400, "Action must be remove, warn or dismiss");
    }
    res.json({ done: true, action });
  })
);

/* ------------------------------ ANALYTICS --------------------------- */

router.get(
  "/analytics",
  ah(async (req, res) => {
    const { users, prompts, reviews, payments } = await cols();
    const [totalUsers, totalPrompts, totalReviews, [copies], promptsByStatus, topTools, [rev]] = await Promise.all([
      users.countDocuments({}),
      prompts.countDocuments({}),
      reviews.countDocuments({}),
      prompts.aggregate([{ $group: { _id: null, total: { $sum: "$copyCount" } } }]).toArray(),
      prompts.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]).toArray(),
      prompts
        .aggregate([
          { $match: { status: "approved" } },
          { $group: { _id: "$aiTool", prompts: { $sum: 1 }, copies: { $sum: "$copyCount" } } },
          { $sort: { copies: -1 } },
          { $limit: 6 },
        ])
        .toArray(),
      payments.aggregate([{ $group: { _id: null, revenue: { $sum: "$amount" } } }]).toArray(),
    ]);
    res.json({
      totalUsers,
      totalPrompts,
      totalReviews,
      totalCopies: copies?.total || 0,
      totalRevenue: rev?.revenue || 0,
      promptsByStatus: STATUSES.map((s) => ({ status: s, count: promptsByStatus.find((x) => x._id === s)?.count || 0 })),
      topTools: topTools.map((t) => ({ tool: t._id || "Other", prompts: t.prompts, copies: t.copies })),
    });
  })
);

export default router;
