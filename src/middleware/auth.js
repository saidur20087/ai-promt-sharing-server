import { createRemoteJWKSet, jwtVerify } from "jose";
import { cols } from "../db.js";
import { ah, HttpError } from "../utils.js";

let jwks;
function getJWKS() {
  if (!jwks) {
    const url = process.env.AUTH_JWKS_URL;
    if (!url) throw new Error("AUTH_JWKS_URL is missing in .env");
    jwks = createRemoteJWKSet(new URL(url));
  }
  return jwks;
}

/**
 * 1. Verifies the JWT (signed by better-auth on the client app) using its public JWKS.
 * 2. Loads the user from MongoDB, so role / premium always come from the database,
 *    never from the token.
 */
export const verifyJWT = ah(async (req, res, next) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) throw new HttpError(401, "Missing token");

  let payload;
  try {
    ({ payload } = await jwtVerify(token, getJWKS()));
  } catch {
    throw new HttpError(401, "Invalid or expired token");
  }
  if (!payload.email) throw new HttpError(401, "Invalid token");

  const { users } = await cols();
  const doc = await users.findOne({ email: payload.email });
  if (!doc) throw new HttpError(401, "User not found");

  // tolerate old data: "USER" / "Admin" casing and the legacy "pro" role
  let role = String(doc.role || "user").toLowerCase();
  const legacyPro = role === "pro";
  if (!["user", "creator", "admin"].includes(role)) role = "user";

  req.user = {
    id: String(doc._id),
    email: doc.email,
    name: doc.name,
    image: doc.image || "",
    role,
    isPremium: !!doc.isPremium || doc.subscription === "Premium" || legacyPro,
  };
  next();
});

export const requireRole =
  (...roles) =>
  (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new HttpError(403, "You do not have permission to do this"));
    }
    next();
  };
