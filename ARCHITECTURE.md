# Nihongo Dojo — Architecture

Nihongo Dojo is a local-first, **\$0-runtime** Japanese learning platform built around an **offline ingestion pipeline** (which pre-bakes slides, structured JSON datasets, phonetic search indexes, and neural MP3 audio) and a **lightweight OpenAPI-first web stack** (React 19 PWA + Go strict OpenAPI server + SQLite WAL).

---

## 1. High-Level System Overview

```mermaid
flowchart LR
    subgraph Offline["Offline Ingest (.agents/skills/nihongo-material-ingest)"]
        Raw["Class Materials (PPTX, PDF, Homework Photos)"] --> Ingest["Extract, Validate & Bake TTS (VOICEVOX / edge-tts)"]
    end

    subgraph Data["Static & Persistent Storage (data/)"]
        JSON["extracted/*.json (Vocab, Grammar, Slides, Readings, Casual)"]
        Media["slides/*.webp & audio/**/*.mp3"]
        DB[("nihongo.db (SQLite WAL)")]
    end

    subgraph Runtime["Runtime Container (:8787)"]
        PWA["React 19 + Tailwind v4 PWA (src/frontend)"]
        API["Go Gorilla Mux + OpenAPI Strict Server (src/backend)"]
    end

    Ingest --> JSON
    Ingest --> Media
    PWA <-->|"/api/* (Typed OpenAPI)"| API
    PWA -->|"/data/* (Workbox Cached)"| JSON
    PWA -->|"/data/* (Range Audio & WebP)"| Media
    API <-->|"SQL"| DB
    API -.->|"Optional Free-Tier Fallback"| Gemini["Gemini API (Out-of-Syllabus Q&A)"]
```

- **Zero Runtime Compute/TTS Cost**: Heavy OCR, PowerPoint slide rendering, Janome kanji-reading indexing, and neural voice synthesis happen offline at authoring time. Runtime serves static files and lightweight SQLite queries (~15 MB RAM).
- **Deployment Targets**: Runs primarily in WSL2 via Docker Compose (`docker-compose.yml`, optionally paired with `cloudflared` for remote HTTPS access). Also includes a drop-in Cloudflare Pages + D1 serverless adapter (`functions/api/[[route]].ts`).

---

## 2. Backend Architecture (`src/backend`)

The Go backend uses an **OpenAPI 3.0.3 spec-first** contract (`make openapi`) that generates both the Go `StrictServerInterface` (`oapi-codegen`) and frontend TypeScript types (`openapi-typescript`).

```mermaid
flowchart LR
    Req["HTTP Request"] --> Mux["api/server.go (Gorilla Mux)"]
    Mux -->|"/api/*"| Gen["openapi/generated (StrictHandler)"]
    Gen --> Ctrl["api/handlers (Controller)"]
    Ctrl --> Svc["services (Business Logic & Syllabus RAG)"]
    Svc --> Repo["repository (SQLite Queries)"]
    Repo --> Setup["database (WAL, schema.sql, Seeds)"]
    Mux -->|"/data/*"| StaticData["Static JSON, WebP & MP3"]
    Mux -->|"/*"| SPA["React PWA (dist/)"]
```

| Package | Responsibility |
| :--- | :--- |
| `cmd/nihongo_dojo` | Entrypoint: parses config, initializes SQLite, loads curriculum context, starts HTTP server with graceful shutdown. |
| `internal/api/openapi` | Modular OpenAPI 3.0.3 specs (`openapi.yaml`, `paths/*`, `components/*`), bundled spec, and generated Go models/server. |
| `internal/api/handlers` | Implements `StrictServerInterface`, mapping domain errors (`internal/models`) to typed HTTP responses. |
| `internal/services` | Core domain logic, multi-user `PBKDF2-HMAC-SHA256` username/password authentication & `HttpOnly` sessions, weighted "No-Guilt" smart-queue progress buckets (`new` / `shaky` / `learning` / `solid`), L1–L50 syllabus RAG search, and role-scoped / BYOK Gemini fallback. |
| `internal/repository` | Clean `Repository` interface encapsulating `users`, `sessions`, and `user_id`-scoped SQL reads/writes (`item_progress`, `focus_topics`, `custom_items`, `translation_overrides`, `user_prefs`, and guest progress merge). |
| `internal/database` | Pure-Go SQLite (`modernc.org/sqlite`, zero CGO) setup, WAL/foreign-key pragmas, embedded `schema.sql`, and default focus-topic seeding. |

---

## 3. Frontend Architecture (`src/frontend`)

Single-page React 19 + TypeScript + Vite PWA styled with Tailwind CSS v4 CSS theme variables (`matcha` and `dark`).

```mermaid
flowchart TD
    App["App.tsx (Global Filter, Theme, Lang, Furigana & State Hydration)"]
    App --> Home["Home Dashboard + KanaChartCard"]
    App --> Modules["Study Modules (src/modules/*)"]
    Modules --> Shared["Shared Components & Utilities"]

    subgraph StudyModules["6 Study Modules"]
        M1["VocabTrainer"]
        M2["GrammarTrainer"]
        M3["ReadingDojo"]
        M4["ListeningStudio"]
        M5["CasualHub"]
        M6["SearchAndChat"]
    end

    subgraph SharedLayer["Reusable Layer"]
        C["components/ (FuriganaText, SyncedAudioPlayer, Modals)"]
        L["lib/ (api.ts, studyUtils.ts, jpSearch.ts)"]
        T["types/ (api.gen.ts + Curriculum Types)"]
    end

    Modules --- StudyModules
    Shared --- SharedLayer
```

- **Unified State & Audio Persistence**: `App.tsx` hydrates datasets and SQLite user preferences once on boot. `studyUtils.ts` and `<SyncedAudioPlayer>` synchronize audio volume, mute state, playback speed, lesson-band filtering (`[lesson_min, lesson_max]`), and weighted item selection across all tabs.
- **Unified Japanese ⇄ Romaji Search**: `jpSearch.ts` normalizes Kanji, Hiragana, Katakana, and Hepburn/Kunrei/IME romaji into canonical hiragana + consonant skeletons so romaji and Japanese queries return identical vocab and slide hits instantly in the browser.
- **Offline PWA**: `vite-plugin-pwa` precaches the app shell (auto-refreshing on new deploys) and caches `/data/extracted/*.json`, `.webp` slides, and practiced `.mp3` clips for offline review.

---

## 4. Offline Material Ingest Pipeline

When new class materials arrive, the `nihongo-material-ingest` skill updates `data/` incrementally without touching `data/nihongo.db`:

```mermaid
flowchart LR
    P1["Phase 1: Slide & Answer Extraction (PowerPoint COM -> WebP + Raw JSON)"]
    P2["Phase 2: 3-Layer Validation + Lesson Banding & Janome Phonetic Index"]
    P3["Phase 3: Hash-Cached Neural TTS (VOICEVOX Multi-Speaker & edge-tts -> MP3)"]
    P1 --> P2 --> P3 --> Out["data/slides, data/extracted, data/audio"]
```

---

## 5. Codebase Conventions

- **Spec-First API**: Never hand-edit `*.gen.go` or `api.gen.ts`; update OpenAPI YAML specs and run `make openapi`.
- **Centralized Reuse**: Shared UI primitives live in `src/frontend/src/components/`, shared study/search helpers in `src/frontend/src/lib/`, and shared Python ingest helpers in `.agents/skills/nihongo-material-ingest/scripts/common.py`.
- **Standardized File Layout**: Every non-generated source file follows top-to-bottom ordering: **`1. Imports → 2. Const / Var → 3. Interface / Struct / Types → 4. Functions`**.
