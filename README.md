# IPL Mega Auction Simulator

A full-stack, real-time multiplayer IPL Mega Auction web application built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Node.js**, and **Socket.io**.

## Features

- **Broadcast-Grade Dark Sports UI:** Obsidian/navy auction room aesthetic with gold/amber sold hammers, electric blue & emerald active bid controls, Web Audio API gavel/countdown sound effects, animated 5–15s countdown bar with last-3s urgent pulse, and marquee confetti bursts.
- **All 10 Official IPL Franchises:** CSK, MI, RCB, KKR, SRH, RR, DC, PBKS, LSG, and GT with authentic colors and custom SVG shields (`components/TeamBadge.tsx`).
- **Real-Time Multiplayer Rooms, RTM & Shareable Links:**
  - Create custom rooms with 5s–15s bid timers, optional **Snipe Protection** (resets follow-up bids to ≥4s), configurable team purse (default ₹120 Cr), **Right to Match (RTM) Cards** (0–3 per franchise, including the official one-time final counter-raise), Mega Squad (18–25) or Quick XI (11) rules, and overseas cap (default 8).
  - Shareable 6-character room code & one-click **Copy Group Invite Link** (`/room/[code]`).
  - **Live War Room Chat & Emoji Reactions** in both the lobby and live auction room.
  - **Auto-Save & Resume Rooms:** Rooms automatically persist to `data/rooms-store.json` and can be resumed from the homepage after a server restart.
  - **Instant Solo / Demo Mode** button on the homepage to jump straight into a 1 Human + 9 AI live auction.
- **Smart AI Auto-Fill & Bidding Engine (`lib/ai-bidder.ts`):**
  - Every unclaimed franchise is automatically taken over by an intelligent AI Director when the auction begins.
  - Valuates players by recent form, IPL legacy, Indian core scarcity premium, auction set, role/slot needs, and strict purse reserve discipline, with human-like 1–3s reaction pacing.
  - Host controls to pause/resume, fast-track/skip lots, replace disconnected humans with AI seamlessly, or auto-complete remaining lots.
- **200 Real IPL Players + Web Sync (`/api/players/sync`):**
  - Pre-seeded verified JSON (`data/players.json`) across 7 sets: Marquee, Batters, All-Rounders, Wicketkeepers, Fast Bowlers, Spinners, and Uncapped Gems.
  - One-click **"Sync Latest Players from Web"** button with graceful fallback to the local dataset when offline or rate-limited.
- **Post-Auction Hub (`components/PostAuctionHub.tsx`):**
  - **Playing XI & Impact Player Builder:** Exact 1–11 batting order, Captain (`C`), Wicketkeeper (`WK`), up to **4 Impact Player Substitutes (`⚡ IMP`)**, and one-click **Export PNG / Copy Shareable Summary**.
  - **1v1 T20 Match Simulator (`lib/match-simulator.ts`):** Toss + pitch condition impact (Flat, Spin, Seam, Dew), automatic **Official IPL Impact Player** deployment (respecting the max-4 overseas rule), suspenseful 5-over checkpoints, **Over-by-Over Worm & Manhattan Run-Rate Graphs**, full batting/bowling scorecards, Player of the Match, and 5-category tactical breakdown.
  - **Full 10-Team IPL Tournament (`lib/tournament-engine.ts`):** Single (45) or Double (90) round-robin toggle, NRR Points Table, Playoffs bracket (Qualifier 1, Eliminator, Qualifier 2, Final), Orange Cap, Purple Cap, MVP leaderboard, Champion trophy screen with **Export Champion PNG**, and clickable match scorecards.

## Quick Start

### Prerequisites
- Node.js 18+ and npm

### 1. Install dependencies
```bash
npm install
```

### 2. Start the app (one command)
```bash
npm run dev
```
This launches the unified Next.js + Socket.io server on **http://localhost:3000**.

### Optional Environment Variables
No external database or API keys are required for local play. You can optionally configure:
- `PORT` — Server port (defaults to `3000`)
- `HOSTNAME` — Bind hostname (defaults to `0.0.0.0` so friends on your LAN can join via your local IP)

### Production Build
```bash
npm run build
npm start
```

## Project Structure

```
├── app/
│   ├── api/players/route.ts         # Serves current player pool
│   ├── api/players/sync/route.ts    # Web roster sync with graceful local fallback
│   ├── room/[code]/page.tsx         # Live multiplayer room (Lobby -> War Room -> Post-Auction)
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx                     # Homepage Lobby + Solo Demo Mode
├── components/
│   ├── AuctionWarRoom.tsx           # 3-column live auction room
│   ├── GavelOverlay.tsx             # Animated SOLD/UNSOLD gavel + confetti
│   ├── HomeLobby.tsx                # Create/Join room + Solo Demo + Web Sync
│   ├── MatchScorecardView.tsx       # 5-over checkpoints + full scorecard + tactical analysis
│   ├── PostAuctionHub.tsx           # Playing XI, 1v1 Simulator & Full IPL Tournament
│   ├── PreAuctionLobby.tsx          # Team claiming & invite link screen
│   ├── SquadDrawer.tsx              # Franchise squad & role needs inspector
│   └── TeamBadge.tsx                # Custom SVG crests for all 10 IPL franchises
├── data/
│   └── players.json                 # 200 pre-seeded real IPL players across 7 sets
├── lib/
│   ├── ai-bidder.ts                 # Valuation model, squad needs & AI pacing engine
│   ├── auction-utils.ts             # INR formatting, bid increments & eligibility rules
│   ├── match-simulator.ts           # Ball-by-ball 20-over T20 simulation engine
│   ├── player-store.ts              # Dataset loader & auction set shuffler
│   ├── room-manager.ts              # Server-authoritative real-time auction state machine
│   ├── socket-client.ts             # Socket.io client singleton
│   ├── sound.ts                     # Web Audio API gavel/bid/countdown SFX
│   ├── teams.ts                     # All 10 IPL franchises metadata
│   ├── tournament-engine.ts         # Round-robin, NRR table, Playoffs & Season Awards
│   └── types.ts                     # Shared TypeScript interfaces
└── server.ts                        # Custom Node.js + Next.js + Socket.io server
```
