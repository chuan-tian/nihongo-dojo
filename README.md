# Nihongo Dojo — 日本語道場

Personal, zero-stress, **\$0-runtime** Japanese learning platform built from your ICLS *Minna no Nihongo* Lessons 1–50 materials, 200 handwritten homework answer photos, 402 rendered class slides, 20 Intermediate readings, 36 Real-Life Casual Japanese dialogues, and 3,652 neural MP3 clips.

All source code (`src/backend` & `src/frontend`), assets, and your SQLite progress database (`data/nihongo.db`) live cleanly in **WSL2**:
`/home/chuantian/projects/nihongo-dojo`

---

## Project Layout & OpenAPI-First Architecture

Follows the exact `src/` + OpenAPI 3.0.3 (`redocly` + `oapi-codegen` strict server + `openapi-typescript`) + `database` / `repository` architecture of `home-manager` and `badminton-court`:

```text
nihongo-dojo/
├── Makefile                                  # OpenAPI codegen, build, test, run, and Docker targets
├── Dockerfile                                # Multi-stage build (src/frontend + src/backend, zero CGO)
├── docker-compose.yml                        # nihongo-dojo + optional cloudflared tunnel sidecar
├── data/                                     # Extracted JSONs, WebP slides, MP3 audio, and nihongo.db
├── functions/api/[[route]].ts                # Cloudflare Pages D1 adapter (Option B 24/7 cloud)
├── scripts/                                  # build_wsl.sh & prepare_cloudflare_pages.sh
└── src/
    ├── backend/
    │   ├── cmd/nihongo_dojo/main.go          # Gorilla Mux + OpenAPI StrictHandler + /data + SPA
    │   └── internal/
    │       ├── api/
    │       │   ├── handlers/                 # StrictServerInterface controller, errors, and HTTP tests
    │       │   └── openapi/                  # openapi.yaml, paths/*, components/*, bundled.yaml, generated/*
    │       ├── config/                       # CLI flag & environment configuration
    │       ├── database/                     # SetupDatabase (SQLite WAL, pragmas, schema.sql, seeds)
    │       ├── models/                       # Domain error codes & ServiceError
    │       ├── repository/                   # SQLite Repository interface & implementation
    │       └── services/                     # Business logic, L1–L50 Syllabus RAG & Gemini Free Tier
    └── frontend/
        └── src/                              # React 19 + TypeScript + Tailwind v4 PWA + types/api.gen.ts
```

### Modifying or Adding API Endpoints (OpenAPI Workflow)
1. Edit or add endpoint specs under `src/backend/internal/api/openapi/paths/` and `components/dojo.yaml`.
2. Regenerate bundled spec, Go strict server/models (`generated/*.gen.go`), and frontend TypeScript types (`src/types/api.gen.ts`):
   ```bash
   make openapi
   ```
3. Implement the new method on `StrictServerInterface` in `src/backend/internal/api/handlers/controller.go`.

---

## 1. Running Locally in WSL2 (Single Database: `data/nihongo.db`)

Both Docker Compose and the native Linux Go binary read and write the **exact same SQLite file** at `/home/chuantian/projects/nihongo-dojo/data/nihongo.db` (only run one at a time on port `8787`).

### Method A: Docker Compose (Recommended — Auto-Restarts & Ready for Remote Tunnel)
Make sure Docker Desktop (with WSL2 integration) or Docker Engine is running:
```bash
cd /home/chuantian/projects/nihongo-dojo

# Build and start in background (or: make docker-up)
docker compose up -d --build

# View logs / stop container (or: make docker-down)
docker compose logs -f
docker compose down
```
Open **http://localhost:8787** in your browser.

### Method B: Compiled Linux Go Binary (~15 MB RAM, Instant Startup)
```bash
cd /home/chuantian/projects/nihongo-dojo

# Build frontend PWA + Go binary (or: make build)
bash ./scripts/build_wsl.sh

# Run server (or: make run)
./src/backend/bin/nihongo_dojo -addr :8787 -data ./data -web ./src/frontend/dist -db ./data/nihongo.db
```
Open **http://localhost:8787** in your browser.

### Method C: Hot-Reload Dev Mode
- **Terminal 1 (Go OpenAPI Server)**: `make run`
- **Terminal 2 (Vite React Dev Server on `:5173`)**: `make dev-frontend`

---

## 2. Accessing Outside Your Network (Zero Tailscale Required)

Here are the two **\$0** ways to open Nihongo Dojo from your phone or another laptop anywhere outside your home Wi-Fi — **without installing Tailscale or any VPN app on your devices**.

### Option C (Start Here): Cloudflare Tunnel → Directly Uses Your WSL2 `data/nihongo.db`

Option C connects any browser (phone, tablet, or external laptop) straight to your running WSL2 instance and its `data/nihongo.db` while your laptop (or a future Linux Home Server) is awake.

#### C1. Quick On-Demand Tunnel (Zero Account, Zero Domain, 10 Seconds)
Whenever you're heading out and want temporary HTTPS access to your WSL2 server (`localhost:8787`), run:
```bash
docker run --rm --network host cloudflare/cloudflared:latest tunnel --url http://localhost:8787
```
- Prints a random `https://<random-words>.trycloudflare.com` URL you can open on your phone right away.
- Press **`Ctrl+C`** when done to close the tunnel completely. *(Note: Quick Tunnels don't have an email login wall, so only keep it running while you're using it.)*

#### C2. Permanent Private URL + Cloudflare Zero Trust Email Lock (\$0, Custom Domain on Cloudflare)
If you have a domain on a free Cloudflare account (e.g. `yourdomain.com`), you get a permanent URL (`https://dojo.yourdomain.com`) **locked at Cloudflare's edge to ONLY your email** via a 6-digit one-time code:

1. **Create the Tunnel**:
   - Open **Cloudflare Dashboard → Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared**.
   - Name it `nihongo-dojo` and copy the **`CLOUDFLARE_TUNNEL_TOKEN`** (`eyJh...`).
   - Under **Public Hostname**, map `dojo.yourdomain.com` → Service Type **`HTTP`**, URL **`nihongo-dojo:8787`** (resolves directly to the `nihongo-dojo` service in `docker-compose.yml`).
2. **Lock It to ONLY Your Email (Zero Trust Access — \$0 up to 50 users)**:
   - Go to **Zero Trust → Access → Applications → Add an application → Self-hosted**.
   - Set Application Domain to `dojo.yourdomain.com`.
   - Add an **Allow** policy → Selector: **Emails** → Value: **`your-email@example.com`**.
3. **Start Both Nihongo Dojo + Cloudflare Tunnel in WSL2**:
   Paste `CLOUDFLARE_TUNNEL_TOKEN=eyJh...` into `/home/chuantian/projects/nihongo-dojo/.env`, then run:
   ```bash
   cd /home/chuantian/projects/nihongo-dojo
   docker compose --profile tunnel up -d --build
   ```
4. **Offline Phone Tip**: Open `https://dojo.yourdomain.com` on your phone and tap **Add to Home Screen** — the PWA Service Worker caches the UI, JSON lessons, slides, and practiced MP3s so you can still review offline even when your laptop sleeps!

---

### Option B (Live Cloud Deployment): Cloudflare Pages + Cloudflare D1 (`https://ct-nihongo-dojo.pages.dev`)

Nihongo Dojo is deployed 24/7 for **\$0/month** on **Cloudflare Pages + Cloudflare D1** (`nihongo-dojo-db`, APAC region), configured via [`wrangler.jsonc`](./wrangler.jsonc) and [`functions/api/[[route]].ts`](./functions/api/[[route]].ts).

#### Setting or Updating Your Owner Credentials on Cloudflare Pages
Run these commands in WSL2 (prompts interactively so secrets never appear in shell history or Git):
```bash
cd /home/chuantian/projects/nihongo-dojo
npx wrangler pages secret put OWNER_USERNAME --project-name ct-nihongo-dojo
npx wrangler pages secret put OWNER_PASSWORD --project-name ct-nihongo-dojo
# Optional: Owner-only Google AI Studio Free-Tier key
npx wrangler pages secret put GEMINI_API_KEY --project-name ct-nihongo-dojo
```

#### Redeploying After Code or Lesson (`L51+`) Updates
```bash
cd /home/chuantian/projects/nihongo-dojo
make cf-deploy
```

---

## 3. Enabling the Optional \$0 Gemini Free-Tier AI Sensei

By default, **🔎 Search & AI Sensei** runs 100% offline using your local `L1–L50` Syllabus RAG. To also let it teach **unlearnt grammar** for \$0:
1. Get a free API key from Google AI Studio (**do NOT attach a billing account** — guarantees \$0.00 forever).
2. Copy `.env.example` to `.env` in `/home/chuantian/projects/nihongo-dojo/.env` and set:
   ```env
   GEMINI_API_KEY=your_free_key_here
   ```
3. Restart `docker compose up -d` (or restart `make run`).

---

## 4. Adding New Class Materials (`L51+` or Intermediate 3 Test Photos)

Drop new PPTs, PDFs, or marked homework/test photos into `C:\Users\chuantian\Documents\Nihongo\` (`/mnt/c/Users/chuantian/Documents/Nihongo/`), then tell Antigravity:
> *"I added new materials to my Nihongo folder — run the `nihongo-material-ingest` skill and rebuild."*

Antigravity runs delta-only extraction (`scan_delta.py`), 3-layer validation, hash-cached MP3 baking, and `bash ./scripts/build_wsl.sh` while keeping `/home/chuantian/projects/nihongo-dojo/data/nihongo.db` untouched.

---

## 5. Multi-User Authentication & Sharing With Friends

Nihongo Dojo includes built-in multi-user authentication and per-user SQLite/D1 partitioning so you can share a public link (via Cloudflare Tunnel or Cloudflare Pages + D1) without anyone overwriting your progress — **no Cloudflare Zero Trust Access gate required**:

1. **Unified Username & Password Login (`HttpOnly` 90-Day Session Cookie, Zero Third-Party Auth Services)**:
   - **Self-Service Member Registration (`POST /api/auth/register`)**: Friends create their own unique username (`3–64` characters: letters, numbers, `_`, `-`, case-insensitively unique) and password (`6–128` characters, salted & hashed via `PBKDF2-HMAC-SHA256`), with in-app **Change Password** (`POST /api/auth/password`).
   - **Reserved Owner Login (`OWNER_USERNAME` + `OWNER_PASSWORD` in `.env`)**: Signing into the same unified Sign-In form with your `.env` owner credentials grants the `owner` role (`user_id = 'owner'`), unlocking your personal homework mistakes (`GET /api/mistakes`) and the server's `.env` `GEMINI_API_KEY`.
2. **Multi-Tenant `user_id` Isolation & Dynamic Branding**:
   - All personal tables (`item_progress`, `focus_topics`, `custom_items`, `translation_overrides`, `user_prefs`) are partitioned by `user_id`.
   - Unauthenticated visitors see neutral **`Nihongo Dojo`**, while signed-in users get dynamic personalization (`<Name>'s Nihongo Dojo` / `おかえり、<Name>さん！` and `客（<Name>）` dialogue badges).
3. **Anonymous Guest Mode + BYOK Gemini Key**:
   - Visitors who haven't signed in practice immediately in **Anonymous Guest Mode** (`localStorage` only, zero server DB writes), and any guest progress automatically merges into their account (`POST /api/progress/merge`) when they sign in.
   - Guests and `member` accounts can click **🔑 Gemini Key** in **Search & AI** to enter their own free Google AI Studio key (stored solely in their browser `localStorage`).
