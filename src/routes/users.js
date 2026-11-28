import { Router } from "express";
import { cols } from "../db.js";
import { verifyJWT } from "../middleware/auth.js";
import { ah } from "../utils.js";

const router = Router();

// The single source of truth for role + premium on the client
router.get(
  "/me",
  verifyJWT,
  ah(async (req, res) => {
    const { users, prompts } = await cols();
    const [doc, totalPrompts] = await Promise.all([
      users.findOne({ email: req.user.email }, { projection: { createdAt: 1, role: 1 } }),
      prompts.countDocuments({ creatorEmail: req.user.email }),
    ]);
    // normalise legacy values ("USER", "Admin", "pro") once
    if (doc && doc.role !== req.user.role) {
      await users.updateOne({ email: req.user.email }, { $set: { role: req.user.role } });
    }
    res.json({
      name: req.user.name,
      email: req.user.email,
      image: req.user.image,
      role: req.user.role,
      isPremium: req.user.isPremium,
      subscription: req.user.isPremium ? "Premium" : "Free",
      createdAt: doc?.createdAt,
      totalPrompts,
    });
  })
);

export default router;
