// Usage: npm run seed
// Adds demo creators, prompts and reviews so the site is not empty.
// Safe to run again: it removes the previous demo data first (docs flagged seeded:true).
import "dotenv/config";
import { cols } from "../src/db.js";
import { recomputeRating } from "../src/utils.js";

const avatar = (name) => `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(name)}`;

const creators = [
  { name: "Ayesha Rahman", email: "ayesha.seed@promptcraft.dev" },
  { name: "Tanvir Hasan", email: "tanvir.seed@promptcraft.dev" },
  { name: "Maya Chen", email: "maya.seed@promptcraft.dev" },
  { name: "Rafi Ahmed", email: "rafi.seed@promptcraft.dev" },
  { name: "Sofia Alvarez", email: "sofia.seed@promptcraft.dev" },
  { name: "Daniel Okafor", email: "daniel.seed@promptcraft.dev" },
];

// [creatorIndex, title, description, content, usage, category, aiTool, difficulty, visibility, tags, copies, featured]
const prompts = [
  [0, "Blog Post Outline Architect", "Turns a rough topic into a clear, SEO-friendly blog outline with hooks and CTAs.",
    "Act as a senior content strategist. Create a detailed blog outline for the topic: [TOPIC]. Include: a hook, 5-7 H2 sections with 2-3 bullet points each, a FAQ block, and a closing CTA. Target audience: [AUDIENCE]. Tone: [TONE].",
    "Replace the bracketed values. Ask for a second pass focused on keywords.", "Writing", "ChatGPT", "Beginner", "public", ["blogging", "seo", "writing"], 842, true],
  [1, "Senior Code Reviewer", "Reviews a pull request for bugs, security, performance and readability.",
    "You are a senior software engineer doing a strict but kind code review. Review the following diff. Group feedback into: Bugs, Security, Performance, Readability, Tests. For each point give the line, the problem and a concrete fix. End with a 3-line summary.\n\n[PASTE DIFF]",
    "Paste a diff, not the whole repository. Works best with Claude or GPT-4 class models.", "Coding", "Claude", "Intermediate", "public", ["code-review", "javascript", "quality"], 1290, true],
  [2, "Cinematic Product Photography", "Studio-quality product shots with soft light and a premium look.",
    "[PRODUCT] on a matte black surface, soft diffused studio lighting, subtle rim light, shallow depth of field, 85mm lens, ultra detailed, commercial photography, 8k --ar 4:5 --style raw",
    "Replace [PRODUCT]. Change the surface colour to match your brand.", "Photography", "Midjourney", "Intermediate", "public", ["product", "photography", "midjourney"], 976, true],
  [3, "Cold Email That Gets Replies", "A short, human cold email framework for B2B outreach.",
    "Write 3 cold email variations for selling [PRODUCT] to [JOB TITLE] at [COMPANY TYPE]. Rules: under 90 words, no buzzwords, one specific pain point, one clear low-friction question as the CTA, and a subject line under 6 words.",
    "Run it three times and A/B test the subject lines.", "Marketing", "ChatGPT", "Beginner", "public", ["email", "sales", "outreach"], 655, false],
  [4, "Data Analyst Copilot", "Explains a dataset, finds patterns and suggests the next charts.",
    "You are a data analyst. I will paste a CSV sample. 1) Describe each column. 2) Flag data quality problems. 3) List 5 insights worth checking. 4) Suggest 3 charts with the exact columns to use. Keep it practical.\n\n[PASTE CSV SAMPLE]",
    "Paste 20-50 rows. Never paste personal data.", "Data & Analytics", "Gemini", "Intermediate", "public", ["data", "csv", "analysis"], 512, false],
  [5, "Study Plan Generator", "Builds a realistic weekly study plan around your exam date.",
    "Create a 4-week study plan for [SUBJECT]. My exam is on [DATE]. I can study [HOURS] hours per day. Break it down by week and day, add spaced-repetition reviews, 2 practice tests, and one rest day each week.",
    "Be honest about your available hours.", "Education", "Gemini", "Beginner", "public", ["study", "planning", "exam"], 433, false],
  [0, "LinkedIn Thought-Leader Post", "Writes a scroll-stopping LinkedIn post from one raw idea.",
    "Turn this idea into a LinkedIn post: [IDEA]. Structure: bold first line hook, 3 short story beats, one lesson, one question to drive comments. Max 180 words. No hashtags spam (3 max).",
    "Add a personal detail before posting so it sounds like you.", "Social Media", "ChatGPT", "Beginner", "public", ["linkedin", "personal-brand", "social"], 389, false],
  [1, "SQL Query Optimizer", "Rewrites slow SQL and explains why it is faster.",
    "Act as a database performance engineer. Here is a slow SQL query and its table schema. Rewrite it for speed, explain every change, propose indexes, and show the expected EXPLAIN improvement.\n\nSCHEMA: [SCHEMA]\nQUERY: [QUERY]",
    "Include row counts for better advice.", "Coding", "ChatGPT", "Pro", "private", ["sql", "database", "performance"], 721, true],
  [2, "Brand Identity Moodboard", "Generates a consistent visual identity prompt set for a brand.",
    "Brand moodboard for [BRAND], a [INDUSTRY] company. Palette of 5 colours, minimal geometric logo shapes, modern editorial typography, textured paper background, flat lay arrangement, soft natural light --ar 3:2 --v 6",
    "Use the same seed to keep all brand images consistent.", "Design & Art", "Midjourney", "Intermediate", "private", ["branding", "moodboard", "design"], 604, false],
  [3, "Startup Idea Validator", "Stress-tests a startup idea like a skeptical investor.",
    "You are a skeptical seed-stage investor. Evaluate this startup idea: [IDEA]. Score 1-10 on: problem urgency, market size, differentiation, distribution, and founder fit. Then list the 3 biggest risks and the cheapest experiment to test each.",
    "Be specific about the target customer.", "Business", "Claude", "Pro", "private", ["startup", "validation", "business"], 548, true],
  [4, "Meeting Notes to Action Items", "Converts messy meeting notes into owners, deadlines and decisions.",
    "Turn these raw meeting notes into: Decisions made, Action items (owner, deadline), Open questions, and a 3-sentence summary I can send to the team.\n\n[NOTES]",
    "Add names next to tasks in your notes for better owners.", "Productivity", "Claude", "Beginner", "public", ["meetings", "productivity", "notes"], 467, false],
  [5, "Research Paper Explainer", "Explains a research paper in plain English with key takeaways.",
    "Explain this research paper to a smart 15-year-old. Cover: the problem, the method, the main result, why it matters, and 3 limitations. Then give me 5 quiz questions.\n\n[PASTE ABSTRACT OR TEXT]",
    "Paste the abstract plus the conclusion.", "Education", "Perplexity", "Beginner", "public", ["research", "learning", "papers"], 318, false],
  [0, "Landing Page Copywriter", "Writes hero, benefits and CTA copy using a proven structure.",
    "Write landing page copy for [PRODUCT] aimed at [AUDIENCE]. Provide: 3 headline options, a subheadline, 3 benefit blocks (benefit first, feature second), social-proof line, FAQ (4 items) and a CTA button label.",
    "Feed it real customer quotes for sharper copy.", "Marketing", "ChatGPT", "Intermediate", "public", ["copywriting", "landing-page", "conversion"], 701, false],
  [1, "React Component Generator", "Builds an accessible React component with tests.",
    "Create a production-ready React component: [DESCRIPTION]. Requirements: functional component with hooks, accessible (ARIA + keyboard), Tailwind styling, prop types documented, and 3 unit tests with React Testing Library.",
    "Mention your React and Tailwind version.", "Coding", "Gemini", "Intermediate", "public", ["react", "components", "tailwind"], 590, false],
];

const reviewers = [
  ["Nadia Karim", "nadia.review@example.com"], ["Omar Faruk", "omar.review@example.com"],
  ["Lina Park", "lina.review@example.com"], ["Joel Martins", "joel.review@example.com"],
  ["Priya Nair", "priya.review@example.com"], ["Sam Whitaker", "sam.review@example.com"],
];
const comments = [
  "Worked on the first try. Saved me a lot of time.", "Clear structure and the output quality is excellent.",
  "Great starting point, I tweaked a few lines for my use case.", "Easily the best prompt I have used for this task.",
  "Solid prompt. The usage tips were really helpful.", "Simple, practical and well written.",
];

const c = await cols();

// remove previous demo data
await Promise.all([
  c.users.deleteMany({ seeded: true }),
  c.prompts.deleteMany({ seeded: true }),
  c.reviews.deleteMany({ seeded: true }),
]);

const now = Date.now();
await c.users.insertMany(
  creators.map((u) => ({
    name: u.name, email: u.email, image: avatar(u.name), emailVerified: true, role: "creator",
    isPremium: false, seeded: true, createdAt: new Date(now - 40 * 864e5), updatedAt: new Date(),
  }))
);

const docs = prompts.map((p, i) => {
  const [ci, title, description, promptContent, usageInstructions, category, aiTool, difficulty, visibility, tags, copyCount, featured] = p;
  const cr = creators[ci];
  return {
    title, description, promptContent, usageInstructions, category, aiTool, difficulty, visibility, tags,
    thumbnail: "", copyCount, featured, status: "approved", rejectionFeedback: "",
    avgRating: 0, reviewCount: 0, bookmarkCount: Math.round(copyCount / 12),
    creatorEmail: cr.email, creatorName: cr.name, creatorPhoto: avatar(cr.name),
    seeded: true, createdAt: new Date(now - (prompts.length - i) * 2.5 * 864e5), updatedAt: new Date(),
  };
});
const inserted = await c.prompts.insertMany(docs);
const ids = Object.values(inserted.insertedIds);

const reviewDocs = [];
ids.forEach((promptId, i) => {
  const n = 2 + (i % 3);
  for (let k = 0; k < n; k++) {
    const [name, email] = reviewers[(i + k) % reviewers.length];
    reviewDocs.push({
      promptId, userEmail: email, userName: name, userPhoto: avatar(name),
      rating: 4 + ((i + k) % 2), comment: comments[(i * 2 + k) % comments.length],
      seeded: true, createdAt: new Date(now - (i * 3 + k) * 864e5), updatedAt: new Date(),
    });
  }
});
await c.reviews.insertMany(reviewDocs);
for (const id of ids) await recomputeRating(c.prompts, c.reviews, id);

console.log(`Seeded ${creators.length} creators, ${docs.length} prompts, ${reviewDocs.length} reviews.`);
process.exit(0);
