import { ObjectId } from "mongodb";

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const toId = (id) => (/^[a-f\d]{24}$/i.test(String(id)) ? new ObjectId(String(id)) : null);

export const mustId = (id) => {
  const v = toId(id);
  if (!v) throw new HttpError(400, "Invalid id");
  return v;
};

// _id of better-auth users may be ObjectId or string, match both
export const idFilter = (id) => {
  const oid = toId(id);
  return oid ? { $or: [{ _id: oid }, { _id: String(id) }] } : { _id: String(id) };
};

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// always returns a plain trimmed string (blocks object/array injection from query strings)
export const str = (v, max = 5000) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function pagination(req, def = 10, max = 50) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(max, Math.max(1, parseInt(req.query.limit, 10) || def));
  return { page, limit, skip: (page - 1) * limit };
}

export const paged = (items, total, { page, limit }) => ({
  items,
  total,
  page,
  limit,
  pages: Math.max(1, Math.ceil(total / limit)),
});

export const maskEmail = (email = "") => {
  const [name, domain] = email.split("@");
  if (!domain) return "";
  return `${name.slice(0, 2)}***@${domain}`;
};

export const safeReturnPath = (p) =>
  typeof p === "string" && p.startsWith("/") && !p.startsWith("//") ? p : "/dashboard";

export const allowedOrigins = () =>
  (process.env.CLIENT_URL || "http://localhost:3000")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean);

export async function recomputeRating(prompts, reviews, promptId) {
  const [r] = await reviews
    .aggregate([
      { $match: { promptId } },
      { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
    ])
    .toArray();
  await prompts.updateOne(
    { _id: promptId },
    { $set: { avgRating: r ? Math.round(r.avg * 10) / 10 : 0, reviewCount: r ? r.count : 0 } }
  );
}

export async function deletePromptCascade(c, promptId) {
  await Promise.all([
    c.prompts.deleteOne({ _id: promptId }),
    c.reviews.deleteMany({ promptId }),
    c.bookmarks.deleteMany({ promptId }),
    c.reports.deleteMany({ promptId }),
  ]);
}

// the client origin that made the request (if allowed), otherwise the first configured one
export function pickOrigin(req) {
  const list = allowedOrigins();
  const origin = req.headers.origin;
  return origin && list.includes(origin) ? origin : list[0];
}
