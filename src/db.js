import { MongoClient } from "mongodb";

let clientPromise;
let indexesReady;

export async function getDb() {
  if (!process.env.MONGO_DB_URI) throw new Error("MONGO_DB_URI is missing in .env");
  if (!clientPromise) {
    clientPromise = new MongoClient(process.env.MONGO_DB_URI).connect().catch((err) => {
      clientPromise = undefined;
      throw err;
    });
  }
  const client = await clientPromise;
  const db = client.db(process.env.DB_NAME || "ai_prompt_sharing");
  indexesReady ??= createIndexes(db).catch((e) => console.error("Index error:", e.message));
  await indexesReady;
  return db;
}

async function createIndexes(db) {
  await Promise.all([
    db.collection("bookmarks").createIndex({ userEmail: 1, promptId: 1 }, { unique: true }),
    db.collection("reviews").createIndex({ userEmail: 1, promptId: 1 }, { unique: true }),
    // partial: old payment docs from the first version have no sessionId
    db.collection("payments").createIndex(
      { sessionId: 1 },
      { unique: true, partialFilterExpression: { sessionId: { $type: "string" } } }
    ),
    db.collection("prompts").createIndex({ status: 1, createdAt: -1 }),
    db.collection("prompts").createIndex({ creatorEmail: 1 }),
  ]);
}

// "user" is the collection better-auth (Next.js client) stores users in.
export async function cols() {
  const db = await getDb();
  return {
    db,
    users: db.collection("user"),
    prompts: db.collection("prompts"),
    reviews: db.collection("reviews"),
    bookmarks: db.collection("bookmarks"),
    reports: db.collection("reports"),
    payments: db.collection("payments"),
  };
}
