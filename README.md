# FLUIDFIGHTING

A real-time 2D **Navier-Stokes Fluid Dynamic Fighting Game** with authoritative 60Hz WebSocket multiplayer, built to deploy cleanly on **Render**.

## Features

- **Real-Time 2D Navier-Stokes Fluid Engine (`shared/fluidSolver.js`)**: Every punch, dash, slam, projectile, vortex, and stage vent injects physical velocity impulses and luminous dye into a live Eulerian fluid field (Semi-Lagrangian advection + Vorticity Confinement + Pressure Projection).
- **Hydrodynamic Combat Physics (`shared/simulation.js`)**:
  - **Fluid Push & Pull**: High-pressure waves, vortices, and thermal plumes exert real forces on fighters and curve projectiles.
  - **Hydro-Boost Dash**: Dashing in the direction of a flowing current grants a **+35% speed Hydro-Boost** and bonus Fluid Meter.
  - **Perfect Parry**: Time Guard within 150ms of impact to negate damage, reflect projectiles, blast a fluid shockwave, and gain +25% Meter.
  - **Wall Bounce & 3-Hit Combo Cancels**: Cancel Light combos into Directional Heavies, Specials, and Ultimates.
  - **Fluid Velocity Vector Overlay (`V` key)**: Toggle live Navier-Stokes velocity arrows on the arena at any time.
- **5 Elemental Fluid Fighters**: **Kairo** (Hydro), **Pyra** (Plasma), **Zephyr** (Aero), **Umbra** (Ferro-Ink), and **Aetheron** (*Abyssal Sovereign*, Prismatic Boss).
- **4 Interactive Arenas**: *Sunken Sanctum* (caustic temple & floor reflections), *Vortex Foundry* (rotating turbines & thermal updraft), *Abyssal Basin* (aurora monoliths & cross-currents), and *Primordial Core* (celestial astrolabe boss sanctuary).
- **Full Singleplayer Suite (`shared/campaign.js`)**:
  - **Arcade Gauntlet**: 5-Act story ladder with VS Splash intros, rival dialogue, final boss Aetheron, and Rank `S / A / B / C` scoring.
  - **Endless Tide Survival**: Endless adaptive AI waves with roguelite **Hydro Blessing** perks drafted between waves.
  - **Fluid Trials**: 4 curated skill challenges tracking Hydro-Boosts, Perfect Parries, 5-Hit Combos, and Boss mastery.
  - **Quick Skirmish VS AI**, **Local 1v1** (same keyboard), and **Training Lab**.
- **Full Online Multiplayer (`server/RoomManager.js`)**:
  - **Quick Match** auto-matchmaking queue
  - **Private / Public Room Codes** with 1-click **Copy Invite Link** (`/?room=CODE`)
  - **Open Public Arenas Browser** & **Live Spectator Mode**
  - **Rematch voting**, lobby chat & quick emotes, live RTT ping (`ms`), and WebSocket heartbeat keep-alives.

## Play on GitHub Pages

Every merge to `main` auto-publishes the static edition to **GitHub Pages** (`.github/workflows/deploy-pages.yml`):

**https://skid-ster.github.io/fluidfighting/**

The Pages build serves `public/` + `shared/` with relative imports (works from the project subpath), auto-detects static hosting, and enables **Offline Mode** — Singleplayer (Arcade / Survival / Trials), VS AI, Local 1v1, and Training Lab are fully playable. Online WebSocket multiplayer requires a real server host — use the Render deployment below for Quick Match, rooms, and spectators.

## Running Locally

```bash
npm install
npm start
```

Open `http://localhost:3000` in two browser tabs to test online multiplayer locally.

Run the test suite:

```bash
npm test
```

## Deploying Multiplayer to Render

This repository includes a `render.yaml` Blueprint for one-click deployment on [Render](https://render.com).

### Option A: Blueprint Deploy
1. Push this repo to GitHub.
2. In Render Dashboard, click **New → Blueprint** and select your repository.
3. Render reads `render.yaml` and automatically configures:
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/health`

### Option B: Manual Web Service
1. Create a **New Web Service** on Render connected to this repository.
2. Set **Environment** to `Node`.
3. **Build Command**: `npm install`
4. **Start Command**: `npm start`
5. **Health Check Path**: `/health`

### Why Multiplayer Works Out of the Box on Render
- Single Node.js server serves both HTTP static assets and WebSocket (`wss://`) traffic on `process.env.PORT`, bound to `0.0.0.0`.
- Client automatically detects `https:` → `wss:` using `window.location.host`.
- Bidirectional heartbeats (`ping`/`pong`) keep Render reverse-proxy WebSocket connections alive and show live RTT ping (`ms`).
- Zero build-step fragility and small memory footprint suitable for Render Free Tier.
