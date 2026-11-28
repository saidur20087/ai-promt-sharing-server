# PromptCraft: Server

REST API for the **AI Prompt Sharing & Marketplace Platform** (Express + MongoDB + JWT + Stripe).

- **Live API:** `https://YOUR-SERVER.vercel.app`
- **Client repo:** link your client repository here

## Features
- JWT authentication: every private route verifies the token (signed by better-auth on the client app) against its public JWKS
- Role-based access control (`user`, `creator`, `admin`). Role and premium status always come from MongoDB, never from the token
- Prompts: create, update, delete, copy counter, moderation (pending / approved / rejected with feedback), feature
- Server-side search, filters, sorting and pagination
- MongoDB aggregation: trending tags, top creators, creator analytics, reviews with `$lookup`, admin analytics
- Reviews and ratings, bookmark toggle (unique index prevents duplicates), reports (remove / warn / dismiss)
- Stripe Checkout: one-time $5 premium, verified server-side, saved to `payments`
- Premium prompt content is never sent to users without access

## NPM packages
`express`, `cors`, `dotenv`, `mongodb`, `jose`, `stripe`, `nodemon` (dev)

## Setup
```bash
npm install
cp .env.example .env     # fill in your values
npm run dev              # http://localhost:5000
npm run seed             # optional demo data
npm run make-admin -- you@example.com   # after registering on the site
```

## Deploy (Vercel)
Add every variable from `.env.example` in the Vercel project settings, set `CLIENT_URL` to the deployed client URL and `AUTH_JWKS_URL` to `https://YOUR-CLIENT.vercel.app/api/auth/jwks`.
