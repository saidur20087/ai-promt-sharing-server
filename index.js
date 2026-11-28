import "dotenv/config";
import express from "express";
import cors from "cors";
import { getDb } from "./src/db.js";
import { allowedOrigins } from "./src/utils.js";
import promptsRouter from "./src/routes/prompts.js";
import reviewsRouter from "./src/routes/reviews.js";
import bookmarksRouter from "./src/routes/bookmarks.js";
import reportsRouter from "./src/routes/reports.js";
import paymentsRouter from "./src/routes/payments.js";
import usersRouter from "./src/routes/users.js";
import statsRouter from "./src/routes/stats.js";
import adminRouter from "./src/routes/admin.js";

const app = express();

app.use(
  cors({
    origin(origin, cb) {
      // allow curl / server-to-server (no origin) and the configured client origins
      if (!origin || allowedOrigins().includes(origin)) return cb(null, true);
      cb(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);
app.use(express.json({ limit: "1mb" }));

// connect to MongoDB before any route runs (also works on Vercel serverless)
app.use(async (req, res, next) => {
  try {
    await getDb();
    next();
  } catch (err) {
    next(err);
  }
});

app.get("/", (req, res) => res.send("PromptCraft API is running..."));

app.use("/prompts", promptsRouter);
app.use("/reviews", reviewsRouter);
app.use("/bookmarks", bookmarksRouter);
app.use("/reports", reportsRouter);
app.use("/payments", paymentsRouter);
app.use("/users", usersRouter);
app.use("/stats", statsRouter);
app.use("/admin", adminRouter);

app.use((req, res) => res.status(404).json({ message: "Route not found" }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    message: status >= 500 ? "Something went wrong on the server" : err.message,
    code: err.code,
  });
});

if (!process.env.VERCEL) {
  const port = process.env.PORT || 5000;
  app.listen(port, () => console.log(`PromptCraft API running on port ${port}`));
}

export default app;
