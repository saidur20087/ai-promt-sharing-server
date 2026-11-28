// Usage: npm run make-admin -- you@example.com
// 1) register that email on the website first, 2) run this once.
import "dotenv/config";
import { cols } from "../src/db.js";

const email = process.argv[2];
if (!email) {
  console.error("Usage: npm run make-admin -- <email>");
  process.exit(1);
}
const { users } = await cols();
const r = await users.updateOne({ email }, { $set: { role: "admin" } });
console.log(r.matchedCount ? `OK: ${email} is now admin` : `No user found with email ${email} (register first)`);
process.exit(0);
