# Design: RAG Auto-Responder for QnA

Status: implemented. On 2026-12-25 the **OpenAI migration** replaced the local services, Ollama
(generation) and Infinity (embeddings), and was tested with a real key. Section 2.4 is the plan that
the migration followed. Section 4.10 has the measured results.

This document is the specification for the RAG feature. It must be enough on its own to
implement the feature. If implementation shows a flaw, update this document first, then the
code.

Terms used throughout:

- **Resource**: one thing staff register for ingestion: a syllabus page, a schedule page, a
  course repository, or the course's historical Q&A.
- **Chunk**: one piece of ingested text, stored in ChromaDB with its embedding and metadata.
- **Ingestion profile** (or "profile"): a named, per-course choice of chunking configuration and
  embedding model. Each profile has its own ChromaDB collection.
- **Pipeline**: embed a question, retrieve chunks, filter by threshold, build the prompt,
  generate the answer.

### Context a new reader needs

The feature has these requirements:

| Area | What it requires (summary) |
|---|---|
| Design | This design, written before any code, and revised after a zero-context review |
| Ingestion | Resource ingestion: syllabus and schedule by URL (upload as fallback), repositories by shallow clone (zip upload as fallback), historical Q&A from the board; re-sync; named ingestion profiles that coexist as separate ChromaDB collections; type-appropriate chunking; precise citation metadata |
| Pipeline | OpenAI API for embeddings and generation; ChromaDB in Compose; no answer below the threshold; tagged context with a guardrail prompt; matched questions get a labeled AI answer with a citation; staff accept it through the normal mechanism, with no pre-approval |
| Comparison | A fixed `/rag/compare` contract and a one-factor-at-a-time comparison along five axes (below) |
| Tests | Integration tests |
| Theming | Light/dark theming with semantic tokens across all apps |
| Deployment | One server that runs Docker Compose. No GPU and no local model. |

**The five comparison axes.** A fixed baseline, then one comparison per axis that changes
only that axis:

1. Chunking: `sliding-window` profile vs. `type-tailored` profile (same embedding model).
2. Embedding model: `text-embedding-3-small` vs. `text-embedding-3-large` (same chunking).
3. Similarity threshold: the default vs. a meaningfully different value.
4. System prompt: the baseline guardrail vs. at least two hardened alternatives.
5. Generation model: `gpt-6-luna` vs. `gpt-6.1-terra`.

Axes 1 and 2 are ingestion-time (choose a different `ingestion_profile`); axes 3–5 are
per-request fields.

**The harness.** `eval/compare_harness.py` reads
`eval/configs.json`, calls `/rag/compare` once per ground-truth question per configuration with a
180 s timeout, and writes a report. `eval/configs.json` has the shape
`{"course_id": int, "baseline": {ingestion_profile, similarity_threshold, system_prompt,
generation_model}, "comparisons": [{"dimension", "label", <exactly one of the four baseline
fields>}]}`. `eval/ground_truth.json` holds 28 questions, `q01`–`q28`. 25 of them have an
`expected_source`, and `q14`, `q27` and `q28` expect no answer; the harness counts a retrieval hit when any returned `source_url`
**contains** that path as a substring.

**Existing code this design reuses** (already in the repository): `qa_service._get_question`
(loads a question with its posts, 404 if not in the course), `qa_service.set_post_accepted`
(the accept endpoint's logic; doesn't check the author), `auth_service.authenticate_local`
(password login; returns `None` for a user without a password hash), `common.uploads.read_upload_capped`
(reads an upload with a byte cap, 413 above it), and the error handlers in
`common/exceptions.py` (turn `QnaError` subclasses into `{"error", "message"}` JSON). Redis is
already in the stack but no feature uses it; this design doesn't either.

---

## 1. Problem

QnA is a course Q&A board. Students post questions; staff and students answer them. Many
questions are already answered by the syllabus, the schedule, the course repositories, or old
threads on the board. Students still wait for a human.

We add an auto-responder. When a student posts a question, the system searches the ingested
course resources. If a chunk is similar enough to the question, the system posts an answer
that an OpenAI model writes from those chunks. The answer is labeled as AI-generated and links to
the exact source location. If no chunk is similar enough, the system does nothing and the
question waits for a human, as it does today.

We also add `POST /api/courses/{course_id}/rag/compare`. This dry-run endpoint lets the
evaluation harness (`eval/compare_harness.py`) compare RAG configurations along five axes.

OpenAI creates the embeddings and writes the answers. No AI model runs in our stack. The apps, the
API, MySQL, Redis and ChromaDB (the vector store) run in Docker Compose. ChromaDB is a database,
not a model, so it stays.

---

## 2. Technical Plan

### 2.1 Overview

```
Staff app ──► /rag/resources, /rag/profiles ──► ingestion task (BackgroundTasks)
                                                  │ fetch / clone / read upload / read board
                                                  │ structural split → fallback chunker
                                                  │ embed (OpenAI, profile's model)
                                                  ▼
                                    ChromaDB collection "c{course_id}-{profile}"

Student posts question ──► POST /questions (commit) ──► answer task (BackgroundTasks)
                                                  │ read course_rag_settings
                                                  │ run_pipeline(...)
                                                  │ matched and not a refusal?
                                                  ▼
                                    new Post(author_role=AI, kind=ANSWER, citations=[...])

Harness ──► POST /rag/compare ──► run_pipeline(...) ──► JSON response, nothing persisted
```

`run_pipeline` is one function. The auto-answer and `/rag/compare` both call it, so the
harness measures exactly what production does.

### 2.2 Main decisions

| Topic | Decision |
|---|---|
| Citation storage | Flat metadata on every ChromaDB chunk. One function builds the link at answer time. The post stores the built citations in a `Post.citations` JSON column. |
| AI author | New `post_author_role` value `AI`. A system `User` named `qna-assistant` is the author. The post is `kind=ANSWER`, so the existing accept endpoint works with no change. |
| Citations in the post | Our code adds them from the retrieved chunks. The LLM doesn't write them. |
| Background work | FastAPI `BackgroundTasks`, in the backend process. All blocking work runs in a threadpool. No Redis queue. |
| Profiles | MySQL table `ingestion_profiles`. One ChromaDB collection per (course, profile). A profile can't be changed after it is created. |
| Live settings | Per-course table `course_rag_settings`: enabled, active profile, threshold, system prompt, generation model. |
| Historical Q&A | Ingested as a resource of type `HISTORICAL_QA`. It is synced only when staff click re-sync. |
| Refusals | If the model refuses on a matched question, no post is created. The refusal is logged. |
| AI provider | OpenAI only, called over HTTPS with `httpx`. No provider switch and no local fallback. |
| Allowed models | A fixed list in `rag_defaults.py` (4.3.2). Staff can't choose a model that is not in it, because an expensive model is one typing error away. |
| Eval vs. demo | Two courses. The eval course uses uploads, so `source_url` contains the `eval/sample_data/...` path the harness checks. The demo course ingests a syllabus and schedule by URL. |

### 2.3 Files of the feature

This is the map of the whole feature, most of which exists. For the files that the OpenAI migration
changes, read section 2.4.

Backend files made for this feature:

| File | Contents |
|---|---|
| `backend/app/models/rag.py` | `IngestionProfile`, `Resource`, `ResourceIngestion`, `CourseRagSettings` |
| `backend/app/migrations/versions/002_rag.py` | New tables; `AI` added to `post_author_role`; `posts.citations` column. `downgrade()` drops the new tables and `posts.citations`, deletes posts with `author_role='AI'`, then removes `AI` from the enum (MySQL rejects removing an enum value that rows still use). |
| `backend/app/schemas/rag.py` | Profile, resource, settings, compare request and response schemas |
| `backend/app/routers/rag.py` | `APIRouter()` with no prefix (mounted at `/api` like `qa.py`), so it holds both the `/courses/{course_id}/rag/...` endpoints and `/courses/{course_id}/questions/{question_id}/ai-answer` |
| `backend/app/services/rag_defaults.py` | `DEFAULT_SIMILARITY_THRESHOLD` (4.10), `BASELINE_GUARDRAIL`, `DEFAULT_GENERATION_MODEL = "gpt-6-luna"`, and the allowed models `EMBEDDING_MODELS` and `GENERATION_MODELS` (4.3.2) |
| `backend/app/services/rag_clients.py` | Thin async client for the OpenAI API; ChromaDB client wrapper (threadpool) |
| `backend/app/services/chunking.py` | Structural splitters for markdown and PDF pages; sliding-window and semantic fallback chunkers |
| `backend/app/services/html_sections.py` | HTML normalization and the web-page splitter (4.6.3); builds the section units that `chunking.py` chunks |
| `backend/app/services/citations.py` | `build_citation(meta)` → `{resource_type, label, url}`; Text Fragment encoding |
| `backend/app/services/url_safety.py` | `check_fetch_url(url)` and `check_repo_url(url)` (4.6.3) |
| `backend/app/services/repo_sources.py` | Shallow `git clone`, safe zip extraction, the `.md`/`.pdf` file walk, PDF page text |
| `backend/app/services/qa_threads.py` | Selects historical Q&A threads and builds one chunk per thread (4.6.5) |
| `backend/app/services/ingestion_service.py` | Fetch, clone, upload handling, Q&A selection, embed, write to ChromaDB, status updates |
| `backend/app/services/rag_pipeline.py` | `run_pipeline(...)`, prompt construction, metrics |
| `backend/app/services/ai_answer_service.py` | The answer task, refusal detection, AI user lookup |
| `eval/calibrate.py` | Runs `eval/calibration.json` through `/rag/compare` at threshold 0, prints top-1 scores |
| `scripts/build_eval_zip.sh` | Builds `eval_repo.zip` from the repository root (`zip -r eval_repo.zip eval/sample_data/repo`), so paths inside the zip start with `eval/sample_data/repo/` (section 4.1.3). The zip is a build output and is not committed. |

Changed backend files:

| File | Change |
|---|---|
| `backend/app/models/qa.py` | `post_author_role` enum gets `AI`; `Post.citations` (JSON, nullable) |
| `backend/app/models/__init__.py` | Re-export the new models |
| `backend/app/schemas/qa.py` | `CitationOut`; `PostResponse.citations: list[CitationOut] = []` |
| `backend/app/services/qa_service.py` | `serialize_post` adds `citations`; new `create_ai_post(...)` |
| `backend/app/services/bootstrap.py` | Ensure the `qna-assistant` user exists; mark `PENDING`/`RUNNING` ingestions `FAILED` at startup |
| `backend/app/routers/qa.py` | `create_question` schedules the answer task after `db.commit()` |
| `backend/app/main.py` | `app.include_router(rag.router, prefix="/api")` |
| `backend/app/common/exceptions.py` | `ModelNotAvailableError` (422), `ServiceUnavailableError` (503) |
| `backend/app/config.py` | `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `CHROMA_HOST`, `CHROMA_PORT`, `GITLAB_TOKEN`, `GITLAB_HOST`, `UPLOAD_DIR`, `RAG_TOP_K`. `FRONTEND_URL` already exists (default `http://localhost:8080`, also in `.env.template`) and is reused for Q&A thread links; no change. |
| `backend/requirements.txt` | `chromadb-client` (same version as the server image), `beautifulsoup4`, `pypdf`, `psutil`; `httpx` if not present |
| `backend/Dockerfile` | Install `git` (needed for the shallow clone) |

Infrastructure:

| File | Change |
|---|---|
| `docker-compose.yml` | Service `chromadb`; volumes `chroma_data`, `resource_uploads`; backend env vars |
| `docker-compose.prod.yml` | It runs prebuilt images (`nginx`, `backend`) and the public images for `chromadb`, `mysql` and `redis`. It has the same ChromaDB service and volumes as `docker-compose.yml`, publishes no port except nginx on 80, and sets `APP_ENV=production`. |
| CI | Not in this repository yet. A pipeline must build and push the `nginx` and `backend` images and copy `docker-compose.prod.yml` to the server. |
| `.env.template` | `OPENAI_API_KEY=` (empty), `GITLAB_TOKEN=` (empty), the ChromaDB address |
| `.gitignore` | Ignore `eval_repo.zip` (a build output) |
| `nginx/*.conf` | No change. `proxy_read_timeout 300s` and `client_max_body_size 50m` are already enough. |

Frontend:

| File | Change |
|---|---|
| `frontend/student/src/lib/types.ts`, `frontend/staff/src/lib/types.ts` | `author_role` may be `'AI'`; `Post.citations`. The staff file also gets the `Profile`, `Resource`, `Ingestion` and `RagSettings` types. |
| `frontend/student/src/lib/CourseContext.tsx` | Select the course named in a `?course=` query parameter, when the user has access to it (4.1.4) |
| `frontend/student/src/pages/QuestionDetailPage.tsx`, `frontend/staff/src/pages/QuestionDetailPage.tsx` | "AI-generated" badge on AI posts; citation list rendered as links |
| `frontend/staff/src/pages/ResourcesPage.tsx` (new) | List resources and per-profile status; add by URL; upload; re-sync; sync Q&A |
| `frontend/staff/src/pages/RagSettingsPage.tsx` (new) | Create and delete profiles; edit `course_rag_settings` |
| `frontend/staff/src/App.tsx` | Routes for the two new pages, and two new `NavLink`s ("Resources", "RAG settings") in the `<nav>` inside `Layout`, next to "Questions" and "Categories" |
| `frontend/staff/src/lib/api.ts` | API calls for the two new pages; "Retry AI answer" call |
| `frontend/staff/src/pages/QuestionDetailPage.tsx` | "Retry AI answer" button (staff only, open threads with no AI post) |

The admin app has no change. All new UI uses the semantic theme tokens of the light/dark theming.

Tests, eval and docs:

| File | Contents |
|---|---|
| `tests/integration/test_rag_ingestion.py` | See section 4.9 |
| `tests/integration/test_rag_answering.py` | See section 4.9 |
| `tests/integration/test_rag_compare.py` | See section 4.9 |
| `tests/integration/conftest.py` | Add the session fixture described in 4.9. The existing fixtures don't change. |
| `tests/unit/test_chunking.py`, `tests/unit/test_html_sections.py`, `tests/unit/test_url_safety.py`, `tests/unit/test_citations.py` | Splitters, line ranges, HTML normalization, URL safety, fragment encoding |
| `eval/calibration.json` | Our own calibration questions (section 4.10) |
| `eval/configs.json`, `eval/report.json`, `eval/report.md` | The comparison config and its output (local, not committed) |
| `backend/app/{models,schemas,routers,services,common}/README.md`, `frontend/{student,staff}/README.md` | Describe the new files |

No new README is needed for `scripts/` or `tests/`. `eval/README.md` describes the evaluation kit.
The integration tests need the live stack and an OpenAI key, and they cost a little money, so they
don't run on every pull request.

### 2.4 The OpenAI migration: what changed, in order

**Done on 2026-12-25.** The steps stay here as the plan that was followed; section 7 lists the changes.

Each step is one commit or more, and the unit tests pass after each step.

**Step 0. Clear old data (only on a machine that ran the old stack).** Do this **before** step 2,
because `docker compose down -v` deletes only the volumes that the Compose file still declares. Run
`docker compose down -v --remove-orphans`. It deletes **all** QnA data on that machine: the database,
the vectors, the uploads and the downloaded models. The owner confirms it first. On the development
laptop there is nothing to delete: a check on 2026-12-25 found no QnA containers or volumes. There is
no data migration, because vectors from different models can't be compared.

**Step 1. Client, settings and API.**

| File | Change |
|---|---|
| `backend/app/services/rag_clients.py` | One OpenAI client replaces the Infinity and Ollama parts (4.3.2). `list_embedding_models()` and `list_generation_models()` go away. The ChromaDB part doesn't change. |
| `backend/app/services/rag_defaults.py` | `DEFAULT_GENERATION_MODEL`, `EMBEDDING_MODELS`, `GENERATION_MODELS` |
| `backend/app/services/rag_pipeline.py` | Checks models against the lists, checks the key, and sets `PipelineResult.refused` (4.5.2) |
| `backend/app/services/ai_answer_service.py` | Skips an empty or refused answer (4.2.4) |
| `backend/app/routers/rag.py`, `backend/app/schemas/rag.py` | `GET /generation-models`; list checks for profiles, settings and sync; 503 for an empty key on sync and on the AI answer retry (4.3.1, 4.6.2) |
| `backend/app/config.py` | Add `OPENAI_API_KEY = ""` and `OPENAI_BASE_URL`. Remove `OLLAMA_URL` and `INFINITY_URL`. |
| `.env.template` | Add `OPENAI_API_KEY=`. Remove `OLLAMA_URL` and `INFINITY_URL`. |
| `backend/app/common/exceptions.py`, `backend/app/services/url_safety.py` | Comments only |
| `tests/unit/test_rag_clients.py`, `test_rag_pipeline.py`, `test_rag_schemas.py`, `test_ai_answer.py`, `test_url_safety.py` | New client tests (4.9), new model names |

`ingestion_service.py` and `chunking.py` don't change. They already call `rag_clients.embed` with any
number of texts, and the batches, the time limits, the retries and the 8,000-character cut are all
inside that function.

**Step 2. Remove the local AI services.** Delete `infinity/`, `scripts/check_embeddings.py` and
`tests/unit/test_check_embeddings.py` (they use nothing from step 1). Remove the services `ollama` and
`infinity`, their volumes and their `depends_on` entries from both Compose files. No environment entry
is needed for the key: in both files the backend already reads the whole `.env` with `env_file`.

**Step 3. Staff app.** Only `frontend/staff/src/pages/RagSettingsPage.tsx` changes, because it calls the
generic `api.get`. The generation model becomes a select list from `GET /generation-models`. If the
saved model is not in the list, the select shows it as "(no longer available)", and saving needs a new
choice. `DEFAULT_SEMANTIC.similarity_threshold` changes to 0.45 (4.4.3).

**Step 4. Seed data.** Only `scripts/seed_demo.py` changes (4.10).

**Step 5. Integration tests.** `tests/integration/conftest.py` and the three `test_rag_*.py` files
(4.9).

**Step 6. Docs.** The root `README.md`, `eval/README.md`,
`backend/app/{common,routers,services}/README.md`, `frontend/staff/README.md`, the skills
`design-discussion` and `write-spec`, and the status line of this document.

**Step 7. The key and the evaluation.** The owner sets a monthly spend limit in the OpenAI dashboard
and pastes the key into `.env` as `OPENAI_API_KEY`. Then run `docker compose up -d` (a `restart` does
not read `.env` again). Next, follow the runbook in 4.10. It changes `eval/calibrate.py`,
`eval/compare_harness.py` (a docstring), `eval/configs.example.json`, the threshold in
`rag_defaults.py`, and the results in 4.10.

**The key comes last.** Steps 1 to 6 need no key. The unit tests use a mock transport. The integration
tests of step 5 are written without the key and first run in step 7.

**An old database that is kept** still names old models. Compare, sync and saving the settings return
422 `MODEL_NOT_AVAILABLE`, and an automatic answer logs `ai_answer_failed`, until staff create a new
profile and save the settings.

---

## 3. Alternatives considered

| Alternative | Why we rejected it |
|---|---|
| Redis queue (arq) with worker services | More robust against restarts, but it adds two services and a Redis eviction-policy change. No requirement asks for it. `BackgroundTasks` plus the mitigations in 4.8 is enough. |
| Generate the answer inside `POST /questions` | The student waits 10–60 s. The request's DB transaction stays open during generation. |
| A separate `post_citations` table | A JSON column on `Post` is simpler. We never query citations by source. |
| Let the LLM write the citations | A model can invent or drop citations. Our code knows exactly which chunks were in the context. |
| One ChromaDB collection with a `profile` metadata filter | Profiles must coexist as separate collections. Embedding sizes also differ between models (1536 vs. 3072), and one collection can't hold both. |
| Embedding model or chunking as a request field on `/rag/compare` | Wrong by design. These are fixed at ingestion time. |
| Keep the local models as a second provider | Two code paths, two sets of tests, and thresholds that differ per provider. The owner decided to run no local model. |
| The official `openai` Python package | It adds retries and types, but we call two endpoints. `httpx` is already a dependency, and the tests already replace its transport. |
| The Responses API | It is needed for tools and for `max` effort. We use neither. Chat Completions takes the same two messages as before. |
| Let staff type any OpenAI model name | `GET /v1/models` also lists image and audio models, and prices differ by a factor of 80. A fixed list is safer. |
| OpenAI file search instead of ChromaDB | We would lose control of the chunks, and with it the line, page and highlight citations. |
| Global env-var settings instead of `course_rag_settings` | The two courses need different system prompts. |
| A server-rendered "source snapshot" page for uploads, so uploaded pages also get a highlight | Uploaded pages already get a Text Fragment on their original location (4.1.4), so no copy of the page is needed. Serving uploaded HTML also adds an XSS risk. |
| Event-driven Q&A sync on accept/close/reopen | Not required. Re-sync on demand is enough. It adds an event hook in three endpoints. |
| `ai_answer_attempts` table for idempotency and audit | The idempotency check ("no AI post exists yet") and structlog logging cover what we need. |
| A per-profile `recommended_threshold` column | The comparison uses one baseline threshold for all runs. The per-profile value would only feed a default. |
| Ingest the live syllabus in the eval course | The harness checks that `source_url` contains `eval/sample_data/web/syllabus.html`. A live URL doesn't contain it, so every syllabus and schedule question would score 0%. |
| Both live and uploaded copies in one course | Duplicate chunks would fill the top-k slots. |

---

## 4. Detailed Implementation

### 4.1 The citation data model

#### 4.1.1 Resource types

| `resource_type` (Chroma metadata and compare response) | `Resource.resource_type` (MySQL) | Origin |
|---|---|---|
| `syllabus` | `SYLLABUS` | `URL` (primary) or `UPLOAD` |
| `schedule` | `SCHEDULE` | `URL` or `UPLOAD` |
| `repo_markdown`, `repo_pdf` | `REPOSITORY` (one resource gives both kinds of chunks) | `URL` (shallow clone) or `UPLOAD` (zip) |
| `historical_qa` | `HISTORICAL_QA` (at most one per course) | `BOARD` |

The lowercase values match `resource_type` in `eval/ground_truth.json`.

#### 4.1.2 Chunk metadata in ChromaDB

ChromaDB metadata values must be scalar and must not be `null`. Fields that don't apply use the
sentinel shown.

| Field | Type | Meaning | Not applicable |
|---|---|---|---|
| `course_id` | int | Course | — |
| `resource_id` | int | `resources.id` | — |
| `resource_type` | str | See 4.1.1 | — |
| `origin` | str | `URL`, `UPLOAD` or `BOARD` | — |
| `source_url` | str | Identity of the source. Returned as `source_url` by `/rag/compare`. See 4.1.3. | — |
| `file_path` | str | Path inside the repository (repo chunks) | `""` |
| `commit_sha` | str | `HEAD` SHA of the clone | `""` |
| `heading` | str | The chunk's own heading text. It is the first line of the chunk text. Empty for text before the first heading and for PDF pages. | `""` |
| `heading_path` | str | Headings above the chunk, joined with ` > `. The last part is `heading`. | `""` |
| `chunk_index` | int | 0-based counter over **all** final chunks from the same (resource, `file_path`, `page`), in document order, assigned after the fallback chunker. It never restarts per section, so IDs are unique. | — |
| `line_start`, `line_end` | int | 1-based, inclusive line range (markdown) | `-1` |
| `page` | int | 1-based page number (PDF) | `-1` |
| `fragment_start`, `fragment_end` | str | Text Fragment anchors (web pages, from a URL or an upload) | `""` |
| `question_id` | int | Thread ID (historical Q&A) | `-1` |
| `title` | str | Thread title (historical Q&A) | `""` |

The ChromaDB document is the chunk text that is sent to the LLM. The embedding is passed in by
our code; ChromaDB never computes embeddings.

Chunk IDs are deterministic: `r{resource_id}:{file_path}:{page}:{chunk_index}` for resources,
and `qa:{question_id}` for threads.

#### 4.1.3 `source_url` per origin

| Origin | `source_url` |
|---|---|
| Web page from a URL | The registered URL, without a fragment |
| Web page upload | The required **original location** field from the upload form |
| Repository clone | `{repo_web_url}/-/blob/{commit_sha}/{file_path}` |
| Repository zip upload | `{original_location}/{path inside the zip}`. Staff give a base URL as the original location. |
| Historical Q&A | `/student/questions/{question_id}` (a path; `build_citation` adds `FRONTEND_URL` at answer time, so changing `FRONTEND_URL` doesn't need a re-ingest) |

`repo_web_url` is the registered repository URL without a trailing `/` or `.git`. It must not
contain user information (`user:pass@`); `check_repo_url` rejects it (4.6.3).

Rules that apply to every `source_url`:

- **Web page from a URL:** the registered URL exactly as the staff member typed it, after
  trimming spaces and removing the fragment. The query string stays. It is not the final URL after
  a redirect, so a citation doesn't change when a site moves.
- **`file_path`** in the metadata is the raw path. In `source_url` each path segment is
  percent-encoded (`urllib.parse.quote(path, safe="/")`), so spaces, `#`, `?` and `%` are safe.
- **Zip uploads:** the path inside the zip is used as it is. No top-level folder is removed.
  Backslashes become `/`.
- **Only `http` and `https` are allowed** in a registered `url` and in `original_location`. Any
  other scheme (for example `javascript:`) gets 422. The student and staff apps also render a
  citation as a link only when its URL starts with `http://` or `https://`; otherwise they show
  the label as plain text.

For the eval course, the original location is a GitLab blob URL into this repository, for
example `https://gitlab.example.com/acme/qna/-/blob/main/eval/sample_data/web/syllabus.html`.
The zip of `eval/sample_data/repo/` is built from the repository root by
`scripts/build_eval_zip.sh`, so its internal paths
start with `eval/sample_data/repo/`. Its original location is
`https://gitlab.example.com/acme/qna/-/blob/main`.
Every resulting `source_url` contains the `expected_source` path that the harness checks by
substring.

#### 4.1.4 Building the citation link

`citations.build_citation(meta) -> {"resource_type", "label", "url"}`. It runs at answer time, so
a change to the link format doesn't need a re-ingest.

| Chunk | `url` | `label` example |
|---|---|---|
| Web page, origin `URL` or `UPLOAD` | `{source_url}#:~:text={start},{end}` (or `text={start}` if `fragment_end` is empty) | `Syllabus — Late Policy > Grace Days` |
| Markdown | `{source_url}?plain=1#L{line_start}-{line_end}` if `source_url` contains `/-/blob/`; else `{source_url}` | `eval/sample_data/repo/chat-server/README.md, lines 14–24` |
| PDF | `source_url` with `/-/blob/` replaced by `/-/raw/`, plus `#page={page}`; else `{source_url}#page={page}` | `eval/sample_data/repo/lecture-notes/llm-basics.pdf, page 2` |
| Historical Q&A | `{FRONTEND_URL}{source_url}?course={course_id}` (`FRONTEND_URL` already exists in `config.py`) | `Earlier thread: {title}` |

**Labels.** The label is built from the metadata, never from the URL:

- Web page: `{Type} — {heading_path}`, where `Type` is `Syllabus` or `Schedule`, taken from
  `resource_type` (not from `display_name`). If `heading_path` is empty, the label is just `{Type}`.
- Markdown and PDF: the stored `file_path` as it is (for the eval zip it starts with
  `eval/sample_data/repo/`), then `, lines {a}–{b}` or `, page {n}`.
- Historical Q&A: `Earlier thread: {title}`.

GitLab renders markdown, and `#L` anchors only work in the source view, so we add `?plain=1`.
The raw PDF URL opens in the browser's PDF viewer, which supports `#page=`.

Text Fragment anchors are computed at ingestion from the normalized chunk text (4.6.3). A browser
generally can't match a fragment term that crosses a block boundary, so anchors never cross a
line (each line is one block element):

- Skip the heading line: the first line of the chunk text when the `heading` field is not empty.
  A chunk with an empty `heading` (text before the first heading) has no heading line, so its
  first line is a body line. Take the first **body** line of the chunk and the last line.
- `fragment_start` = the first 5 words of the first body line (fewer if the line is shorter).
- `fragment_end` = the last 5 words of the last line, or `""` if the chunk has only one body
  line of 10 words or fewer (then `fragment_start` is that whole line).
- A chunk with no body line (heading only) gets no fragment; its link is the page URL.
- Ingestion stores `fragment_start` and `fragment_end` as **plain words**, not encoded.
  `build_citation` percent-encodes each anchor like JavaScript's `encodeURIComponent`. The
  characters `-`, `,` and `&` must also be percent-encoded, because they have a meaning in the
  fragment syntax. Encoding at answer time means an encoding fix needs no re-ingest.

The Q&A link carries the course in `?course={course_id}`, and `build_citation` adds it from the
chunk's `course_id`. The student app's `CourseContext` selects that course when the user has
access to it. Without the parameter, a link opened in a new tab could open under a different
stored course.

#### 4.1.5 Citations on the post

`Post.citations` is a JSON list, `null` for human posts:

```json
[{"resource_type": "syllabus", "label": "Syllabus — Late Policy > Grace Days",
  "url": "https://…#:~:text=Each%20student%20has%20a%20bank,…", "similarity_score": 0.81}]
```

`build_citation` returns the first three fields; `ai_answer_service` adds `similarity_score` from
the chunk's score. `CitationOut` (in `schemas/qa.py`) has exactly these four fields:
`resource_type: str`, `label: str`, `url: str`, `similarity_score: float`.

At most 3 citations, one per distinct `url`, in order of similarity score. They come from the
chunks that passed the threshold and were sent to the LLM (up to 4). A citation shows the
context that grounded the answer. It does not claim that the model used every passage.
Stored citations keep the URL they had when the post was created (section 5).

### 4.2 How an AI answer fits the thread model

#### 4.2.1 Schema

- `post_author_role` enum: `STUDENT`, `STAFF`, **`AI`**. This is a database enum, so migration
  `002_rag.py` alters it.
- `posts.citations`: JSON, nullable.
- AI user: `bootstrap.py` makes sure a `User` exists with `username="qna-assistant"`,
  `display_name="QnA Assistant"`, `role="USER"`, `password_hash=NULL`, no `netid`, and no
  `UserCourseAccess` rows. `authenticate_local` already returns `None` for a user with no
  password hash, so nobody can log in as this user. `Post.author_user_id` is non-nullable, which
  is why a real row is needed.

#### 4.2.2 Creating the AI post

New function `qa_service.create_ai_post(db, course_id, question_id, body, citations) -> Post | None`. It looks up the `qna-assistant` user itself, after it takes the lock:

1. Lock the question row: `SELECT … FROM questions WHERE id = :id AND course_id = :course_id
   FOR UPDATE` (404 if missing). Two tasks for the same question now run steps 2–5 one after
   the other, never interleaved, so the check in step 3 can't race.
2. If `status == "CLOSED"`: return without writing. Log `ai_answer_skipped reason=closed`.
3. If the thread already has a post with `author_role == "AI"`: return without writing. Log
   `ai_answer_skipped reason=duplicate`. This is the idempotency check for retries. It is a
   **locking read** (`SELECT … FROM posts WHERE question_id = :id AND author_role = 'AI' FOR
   UPDATE`). Under MySQL's default REPEATABLE READ, a plain `SELECT` would read the snapshot
   taken before the lock was granted and could miss a post the other task just committed; a
   locking read always sees the latest committed rows.
4. Insert a `Post` with `author_user_id` = the AI user's ID, `author_role="AI"`, `kind="ANSWER"`, `body=body`, `citations=citations`.
5. `db.flush()`. The caller commits.

Nothing else changes on the question. The existing model has no stored "answered" flag or
counter: `post_count` and `has_accepted_answer` are computed from the posts when a response is
serialized, and the existing `create_post` also only inserts the row. There are no
notifications.

The existing `create_post` endpoint and `PostCreate` schema don't change. Clients still can't
set `author_role`.

#### 4.2.3 Display and acceptance

- `serialize_post` adds `citations` (the stored list, or `[]`). `PostResponse` gets
  `citations: list[CitationOut] = []`. `author_role` stays a plain `str` and can now be `"AI"`.
- Both apps show a post with `author_role === 'AI'` as "Course assistant", "AI-generated", with a "Sources"
  list below the body (`frontend/shared/board/PostView.tsx`). Each citation is a link (`target="_blank"`,
  `rel="noopener noreferrer"`) with its label as the text. A URL that is not http or https is plain text.
- `QuestionDetail` has `ai_answering`: true while an answer task for the question is scheduled or running
  (`ANSWERS_IN_FLIGHT`). While it is true, the thread says that the assistant reads the course materials and
  loads again every 2 s. Otherwise an open thread loads again every 15 s and when the tab gets the focus.
  This is the same for every reader (`frontend/shared/board/useThread.ts`).
- Acceptance: `PATCH …/posts/{p}/accept` and `set_post_accepted` don't change. They don't check
  the author, and the AI post is an `ANSWER`, so staff accept it like any other answer. The post
  is visible as soon as it is created. There is no pre-approval step.
- Effects on existing behavior (checked against the code):
  - `post_count` counts the AI post. `has_accepted_answer` changes only when staff accept it.
  - The question list filters only by category and status. There is no "unanswered" filter.
  - The app has no edit or delete for questions or posts. Nobody can change or remove an AI
    post, and a question can't change after it is posted.
  - `serialize_post` takes `author_role` from the stored post, not from `UserCourseAccess`, so
    `qna-assistant` needs no access rows. The admin app's Users list shows this user. That is
    accepted.

#### 4.2.4 The answer task

`ai_answer_service.answer_question_task(course_id, question_id)` runs as a `BackgroundTasks`
task, scheduled by `routers/qa.py::create_question` **after** `await db.commit()`.

1. Open a session from `AsyncSessionLocal` (in `database.py`). Read `course_rag_settings` for the
   course. If there is no row, `enabled` is false, or there is no active profile: log
   `ai_answer_skipped reason=disabled` and stop.
2. Read the question title and body and the profile. Close the session. No session stays open
   during embedding or generation.
3. Query text = `title + "\n\n" + body`, cut to 2000 characters (the same cap as `/rag/compare`).
4. Call `run_pipeline` with the settings' profile, threshold, system prompt and model. If the profile's collection is empty (`ConflictError`): log `ai_answer_skipped reason=empty_collection` and stop.
5. If `matched` is false: log `ai_answer_no_match top_score=…` and stop.
6. If the answer is empty, `refused` is true (4.5.2), or the refusal rule below matches: log `ai_answer_skipped_refusal` with the question
   ID, the top score and the full answer text. Stop.
7. Open a new session and call `create_ai_post` **first**, before any other read in that
   transaction (it looks up the AI user itself after taking the lock), then commit.
8. Any exception: log `ai_answer_failed` with the error. Never raise out of the task.

**Refusal rule.** Lowercase the answer, replace curly apostrophes (`’`) with `'`, and take its
first sentence. The first sentence ends at the first newline, or at the first `.`, `!` or `?`
that is followed by whitespace and then a character that is not a lowercase letter, or by the
end of the text. So `3.5`, `e.g. the` and `section 2.1` don't end a sentence. (The check uses
the original answer for the "not a lowercase letter" test, before lowercasing.) It is a refusal
if the first sentence contains one of these phrases **and** the whole answer has fewer than 40
words. A first-200-characters rule was rejected: it covers almost the whole of a short answer,
so "You get 3 slip days. There is no information about extensions." became a refusal. The
phrases are: `not contain enough information`, `doesn't contain enough
information`, `not enough information`, `cannot answer`, `can't answer`, `i don't know`,
`no information`, `can't determine`, `cannot determine`, `can't tell`, `cannot tell`. A first sentence that
says that the source lacks the answer is a refusal too: a noun such as `context`, `information`, `syllabus`
or `schedule`, then `doesn't` or `does not`, then a verb about content such as `say`, `include` or `specify`.
"The syllabus doesn't allow late work" is an answer, because `allow` is not such a verb. On 2026-12-25 the
rule recognized 54 of 56 real refusals of the two allowed models, and none of 168 real answers. The rule
depends on the wording of the models, so **check it again when you change `GENERATION_MODELS`**. `/rag/compare` never applies this rule. It always returns the answer.

**Retry.** `POST /api/courses/{course_id}/questions/{question_id}/ai-answer`, staff only
(`require_course_staff`). It returns 409 if the thread is closed, already has an AI post, already has an answer task running, or 4 answer tasks are already running. Otherwise it schedules `answer_question_task` and returns
`202 {"status": "scheduled"}`. The staff app shows an "Ask the assistant" button on open threads with no AI post. After a click, the thread follows `ai_answering` (4.2.3). If the task ends with no AI post, the page says that a person needs to reply. The backend log has the reason.

"Already running" uses an in-process set `ANSWERS_IN_FLIGHT` of question IDs. Whoever schedules
the task (`create_question` or the retry endpoint) adds the ID **before** scheduling it, in the
same request; the task removes it in a `finally`. If RAG is disabled for the course, retry
returns 409 `CONFLICT` ("RAG is disabled for this course") instead of scheduling a no-op. This is enough because the backend runs a single uvicorn worker (4.8).

**Cases that don't block an AI post.** A human may answer while the task runs. The AI post is
still created, labeled, and staff decide. The question author may be staff. The AI still
answers, which also helps testing. **Backpressure:** at most 4 answer tasks run at once
(`len(ANSWERS_IN_FLIGHT) >= 4`). OpenAI can serve many more, but the cap limits how fast a burst of
questions spends money. A new question beyond that logs
`ai_answer_skipped reason=busy` and waits for a human. **Body length:** the model stops after 512
generated tokens (4.3.2), and the task also cuts the stored answer to 5,000 characters. Even if two tasks did run, the row lock in `create_ai_post` still allows
only one AI post.

### 4.3 The service architecture

#### 4.3.1 Services

| Service | Where | Address | Volume | Notes |
|---|---|---|---|---|
| OpenAI API | External | `OPENAI_BASE_URL`, default `https://api.openai.com/v1` | — | Needs `OPENAI_API_KEY`. The backend needs outgoing HTTPS. |
| `chromadb` | Compose, `chromadb/chroma:1.5.9` | `chromadb:8000` | `chroma_data:/data` (the image's persist path) | `chromadb-client` in `requirements.txt` must match this version |

`chromadb` joins `qna_network`. In `docker-compose.prod.yml` it publishes no port. Its healthcheck is a
TCP connection to port 8000. The backend uses `depends_on` with `condition: service_started`, so the
board starts even when ChromaDB is slow. If a RAG service doesn't answer, the RAG call fails and is
logged, and the rest of the board works as before.

The backend also gets the volume `resource_uploads` mounted at `UPLOAD_DIR` (`/data/uploads`).

**The key.** `OPENAI_API_KEY` is read from the environment only. It is never stored in the database,
never logged and never sent to a browser. Its default is empty. With an empty key the backend starts
and the board works. `/rag/compare`, `/sync`, `/qa-history/sync` and the AI answer retry return 503
(`OPENAI_API_KEY is not set`) at once and schedule nothing. An automatic answer logs
`ai_answer_failed`. `OPENAI_BASE_URL` exists for proxies. It is not in `.env.template`, and an empty
value counts as the default. On a server, the key goes into the `.env` file next to the Compose file.

**Server size.** Without local models, the stack is MySQL, Redis, ChromaDB, Nginx and the backend. We
expect 4 GB of memory to be enough. This is an estimate and is not measured.

#### 4.3.2 Client calls

**Allowed models** (in `rag_defaults.py`):

| Use | Model | Vector size | Price per 1M tokens (2026-12-25) |
|---|---|---|---|
| Embedding, default | `text-embedding-3-small` | 1536 | $0.02 |
| Embedding, comparison | `text-embedding-3-large` | 3072 | $0.13 |
| Generation, default | `gpt-6-luna` | — | $0.10 input, $0.50 output |
| Generation, comparison | `gpt-6.1-terra` | — | $1.00 input, $5.00 output |

Both generation models accept `reasoning_effort: "none"`. Some other OpenAI models reject it, so
check the model's page before you add one to the list.

**Interface** (`rag_clients.py`):

- `embed(model, texts, *, timeout=INGEST_EMBED_TIMEOUT) -> list[list[float]]`. The signature doesn't
  change. It cuts the texts, sends batches of 64 one after the other, and returns the vectors in input
  order. `timeout` is the total time for **each** batch: `INGEST_EMBED_TIMEOUT` = 60 s,
  `QUERY_EMBED_TIMEOUT` = 15 s.
- `chat(model, system, user) -> ChatReply(text: str, refused: bool)`. `CHAT_TIMEOUT` = 60 s.
- `require_openai_key()` raises the 503 of 4.3.1.
- One `AsyncClient` per call, from the existing `_client()` function, because the tests replace it.

| Call | Request | Limits |
|---|---|---|
| `POST /embeddings` | `{"model", "input": [str], "encoding_format": "float"}`. Sort the reply by `index`. | At most 64 texts per request. Total time 60 s per ingestion request, 15 s for one query. |
| `POST /chat/completions` | `{"model", "messages": [system, user], "reasoning_effort": "none", "max_completion_tokens": 512, "temperature": 0, "store": false}`. The answer is `choices[0].message.content`, trimmed. | Total time 60 s |
| ChromaDB | `get_or_create_collection` (profile creation only), `get_collection`, `get`, `upsert`, `delete`, `query`, `count`, `delete_collection` | `chromadb.HttpClient` is synchronous, so every call runs in the threadpool |

Both OpenAI calls use `httpx.AsyncClient` with the header `Authorization: Bearer {OPENAI_API_KEY}`.

- **`reasoning_effort` must be sent.** Both models default to `medium`. Reasoning tokens count toward
  `max_completion_tokens`, so a missing field could use all 512 tokens and return an empty answer.
- **`temperature: 0`** makes answers more repeatable. OpenAI says to omit it when a model and effort
  require the default. Both allowed models accepted it with `reasoning_effort: "none"` on 2026-12-25.
  Check this before you add a model to the list. We send no `seed`, because it is only best effort.
- **`store: false`** stops OpenAI from saving the completion for later retrieval.
- **A model refusal.** If `message.refusal` is not null, `refused` is true and `text` is the refusal. No
  post is created, because the refusal rule in 4.2.4 would not recognize a text such as "I'm sorry, I
  can't help with that". If `content` and `refusal` are both null, `text` is `""`.
- **A cut answer.** If `finish_reason` is `length`, keep the text as it is, with no marker. This is
  intended. 512 tokens are about 380 words, and few answers are longer.

Collections are created with metadata `{"hnsw:space": "cosine", "embedding_model": …,
"profile_id": …}`. Similarity = `1 - distance`.

**Input size.** The API accepts at most 8,192 tokens per text and 300,000 per request. Before
embedding, cut each text to 8,000 characters. A chunk has at most 500 words, so normal text is never
cut. The cut protects against text without spaces, which counts as one word. It changes only the text
that is embedded, not the stored chunk. A few scripts and emoji use more than one token per character,
so such a text can still be too long. Then OpenAI returns 400 and the ingestion of that profile is
`FAILED`. We accept this.

**Context budget.** The models accept far more than we send. The budget now limits cost and keeps the
context short. Before the call, `run_pipeline` estimates the prompt size as `len(text) / 3` tokens.
While the estimate is above 7,000, it drops the lowest-scored chunk. A dropped chunk also leaves
`chunks`, so it is not in `retrieved_chunks` (4.5) or in the citations (4.1.5). Both list only the
chunks the model saw. It never drops the system prompt or the question.

**Errors and retries.**

| OpenAI reply | Result | Retry? |
|---|---|---|
| Connection error | 503 `SERVICE_UNAVAILABLE` | Yes |
| Timeout | 503 | No. The attempt already used the whole time limit. |
| 5xx | 503 | Yes |
| 429, `error.type` is `insufficient_quota`, or `error.code` is `credit_balance_exhausted` or ends with `_spend_limit_exceeded` or `_usage_limit_exceeded` | 503, message `OpenAI credit or spend limit reached` | No |
| Any other 429, for example `rate_limit_exceeded` or `slow_down` | 503 | Yes, after `Retry-After` |
| 401 or 403 | 503, message `OpenAI rejected the API key` | No |
| 404 | 422 `MODEL_NOT_AVAILABLE` | No |
| 400 and any other 4xx, or an invalid JSON body | 503 | No |

A retry waits for `Retry-After` (in seconds) when it is present, otherwise 1 s and then 2 s. There are
at most 2 retries. One time limit (`asyncio.timeout`) covers all attempts and waits of a request. If
the wait is longer than the time that is left, fail at once. Log the status, `error.code` and the
`x-request-id` header. Never log the request headers or the prompt. Don't put OpenAI's own error text
into a response, because a 401 text can contain part of the key.

The longest `/rag/compare` call is about 15 s + 60 s, well under the harness's 180 s.

#### 4.3.3 Blocking work and the threadpool

The backend is async. Any blocking call in a request or a background task freezes the event loop
for every user. These calls **must** run through `starlette.concurrency.run_in_threadpool` (or
`anyio.to_thread.run_sync`):

- every ChromaDB client call;
- `git clone` (a `subprocess` call);
- PDF text extraction with `pypdf`;
- HTML parsing with BeautifulSoup;
- zip extraction and file reads and writes in `UPLOAD_DIR`.

HTTP calls to OpenAI and web pages use `httpx.AsyncClient` and need no threadpool.

#### 4.3.4 Cost and privacy

- **One answer** normally sends fewer than 7,000 input tokens and gets at most 512 back. (The budget
  always keeps one chunk, so one chunk of text without spaces can exceed it.) With `gpt-6-luna`
  that is at most about $0.001. With `gpt-6.1-terra` it is about $0.01.
- **Ingestion** of the whole sample course is about 40 KB of text, or roughly 10,000 tokens. That
  costs far less than one cent.
- **One harness run** is 28 questions for each of 7 configurations, or 196 calls. That is at most about
  $0.50, mostly for the `gpt-6.1-terra` runs.
- **Spending limit.** The app has no budget check. The owner must set a monthly spend limit for the
  project in the OpenAI dashboard. When the limit is reached, OpenAI returns 429, and questions wait
  for a human.
- **What leaves the server.** Course content, the text of ingested threads, and the title and body of
  each question in a course with auto-answer enabled. We never send names, emails or ids of users as
  fields. A student can still write personal data in a question.
- **What OpenAI keeps.** API data is not used for training by default. Abuse monitoring logs can hold
  prompts and replies for up to 30 days. Before real students use the board, tell them that an
  external AI service reads their questions, and check the school's rules.

### 4.4 The configuration split: ingestion time vs. query time

| Setting | Decided at | Stored in | Can change without re-ingesting? |
|---|---|---|---|
| Chunking configuration (per resource type) | Ingestion | `ingestion_profiles.chunking` | No: create a new profile |
| Embedding model (+ `query_prefix`) | Ingestion | `ingestion_profiles` | No: create a new profile |
| Similarity threshold | Query | Request (`/rag/compare`) or `course_rag_settings` | Yes |
| System prompt | Query | Request or `course_rag_settings` | Yes |
| Generation model | Query | Request or `course_rag_settings` | Yes |

#### 4.4.1 `ingestion_profiles`

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | |
| `course_id` | FK `courses.id`, `ON DELETE CASCADE` | |
| `name` | String(40) | Regex `^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`. Unique with `course_id`. |
| `embedding_model` | String(200) | Must be in `EMBEDDING_MODELS` when the profile is created (else 422) |
| `query_prefix` | Text, default `""` | Put before the question text when embedding a query. Not used for documents. |
| `chunking` | JSON | Shape below |
| `created_by_user_id`, `created_at` | | |

A profile is immutable after creation. The collection name is `c{course_id}-{name}`. It fits
ChromaDB's rules (3–63 characters, `[a-zA-Z0-9._-]`, starts and ends with a letter or digit).
Deleting a profile deletes its collection and its `resource_ingestions` rows. Deleting the
course's active profile returns 409.

When a profile is created, nothing is ingested yet. Staff then sync each resource (and the Q&A
history) into it.

`chunking` JSON, one entry per type that can need a fallback chunker. Historical Q&A is never
chunked and has no entry.

```json
{
  "web":      {"method": "sliding_window", "chunk_size": 180, "chunk_overlap": 30},
  "markdown": {"method": "sliding_window", "chunk_size": 180, "chunk_overlap": 30},
  "pdf":      {"method": "sliding_window", "chunk_size": 180, "chunk_overlap": 30}
}
```

A semantic entry looks like this:

```json
{"method": "semantic", "unit": "sentence", "similarity_threshold": 0.45, "max_size": 180,
 "fallback": {"chunk_size": 120, "chunk_overlap": 20}}
```

Sizes count whitespace-separated words, not model tokens. OpenAI's embedding models read up to 8,192
tokens, so the model is no longer the reason for small chunks. 180 words stays the default because a
small chunk gives a precise citation and a focused match.

**Validation.** The `chunking` JSON is validated by the Pydantic models in `schemas/rag.py`:
`method` is required; `chunk_size`, `max_size` and `fallback.chunk_size` are 20–500 words;
`0 ≤ chunk_overlap < chunk_size`; unknown keys are rejected; a `semantic` entry needs a
`fallback` and `unit = "sentence"`. Each of `web`, `markdown` and `pdf` may use either method.

#### 4.4.2 Chunking: structural split first, fallback chunker second

The **structural split** is the same in every profile:

| Type | Structural unit |
|---|---|
| Web page | Section: one `h1`–`h4` heading plus the text after it, up to the next `h1`–`h4` heading **of any level** (an `h2` section stops at its first `h3`; no text is duplicated). Text before the first heading is its own section with `heading_path = ""`. The heading text is the first line of the chunk text and the last part of `heading_path`. Both sample pages are built from `h2`/`h3` sections and `li` lists. |
| Markdown | Section: one ATX heading (`#` to `####`) and its lines, up to the next ATX heading of any level. Text before the first heading is its own section. Headings inside fenced code blocks don't count. Setext headings (`===`/`---` underlines) are treated as plain text. Each section keeps its line range, heading line included. |
| PDF | Page (pypdf, one unit per page) |
| Historical Q&A | One thread (4.6.5) |

The **fallback chunker** from the profile runs only on a unit larger than its size limit:

- `sliding_window`: windows of `chunk_size` words; each window starts `chunk_size -
  chunk_overlap` words after the one before.
- `semantic`: split the unit into sentences with the regex `(?<=[.!?])\s+`, and also at every
  line break (list items and table rows become separate units). Embed the sentences with the
  profile's model, 64 per OpenAI request. Compare each sentence with the sentence right before it (not with the span so far). Merge it into the current span while that cosine similarity is ≥ `similarity_threshold`; start a new span when it drops. Sentences from the same line join with a space; sentences from different lines stay on different lines. Each sentence remembers its source line (markdown) or page (PDF), so a span's line range runs from its first to its last sentence. Spans grow only by
  that rule, never cut at `max_size`. After merging, any span longer than `max_size` words is
  split with `sliding_window` using the `fallback` settings; spans at or under `max_size` stay
  whole.
- "Larger than its size limit" means more words than `chunk_size` (sliding window) or
  `max_size` (semantic).

Sliding windows run over words but keep the line breaks between them, so a window's text still
has one line per block. Every sub-chunk of a section starts with the section's heading line
(the heading isn't counted toward `chunk_size`), so each chunk carries its context.

For markdown, each sub-chunk keeps its own `line_start` and `line_end`. The code splits each line on whitespace and remembers the source line of every word, then joins the words back into lines for the chunk text. A chunk that is a whole section keeps its heading line in its range; a sub-chunk's range covers only its own body lines. For PDF, sub-chunks keep the page number.

**Details that decide the output:**

- **Markdown lines.** Decode the file as UTF-8 (a file that is not valid UTF-8 is skipped and listed in the ingestion `error`). Replace `\r\n` and `\r` with `\n`, then split on `\n` only. Do not use `str.splitlines()`: it also splits on form feed and U+2028, which would shift the line numbers GitLab shows. Blank lines are dropped from the chunk text, but the line numbers of the other lines stay true.
- **ATX headings.** Up to 3 spaces of indent, 1 to 4 `#`, then a space or tab, then optional closing `#`s. `#hashtag` is text. Levels 5 and 6 are text.
- **Skipped levels.** `heading_path` contains only the headings that exist: an `h1` followed by an `h3` gives `H1 > H3`.
- **Empty units.** A unit with no body line (a heading with nothing under it, or a PDF page with no text) makes no chunk.
- **Size counting.** The heading is not counted toward the limit, but every sub-chunk repeats it, so a chunk can be longer than the limit by the length of the heading. There is no minimum size. Windows start every `chunk_size - chunk_overlap` words, and the last window ends exactly at the last word, so each window holds at least one word that no earlier window holds.
- **PDF.** A page with no text is skipped. A PDF that `pypdf` cannot open (encrypted or damaged) is skipped and its path is listed in the ingestion `error`. The sync still succeeds if the other files give chunks (4.6.4).

#### 4.4.3 The profiles we create

Eval course:

| Profile | Embedding model | `query_prefix` | Chunking |
|---|---|---|---|
| `sliding-window` (baseline) | `text-embedding-3-small` | `""` | All three types: `sliding_window`, 180 / 30 |
| `type-tailored` | same | `""` | Web: `semantic`, `similarity_threshold` 0.40, max 40, fallback 40/10. Markdown: `sliding_window` 80/15. PDF: `sliding_window` 40/10. The limits are small on purpose: almost every section of the sample course has fewer than 120 words, and a profile whose limits are larger than the sections makes the same chunks as the baseline (4.10). |
| `embedding-alt` | `text-embedding-3-large` | `""` | Same as `sliding-window` |

Demo course: one profile, `sliding-window`, with the baseline settings.

#### 4.4.4 `course_rag_settings`

| Column | Type | Notes |
|---|---|---|
| `course_id` | PK, FK `courses.id`, `ON DELETE CASCADE` | |
| `enabled` | bool, default false | No row also means disabled |
| `active_profile_id` | FK `ingestion_profiles.id`, nullable, `ON DELETE SET NULL` | Must belong to the same course (checked on save, 422) |
| `similarity_threshold` | float, 0–1 | |
| `system_prompt` | Text | Prefilled in the UI with the baseline guardrail (4.5.3) |
| `generation_model` | String(100) | Must be in `GENERATION_MODELS` on save (422 otherwise) |
| `updated_by_user_id`, `updated_at` | | |

If staff save a prompt that doesn't contain the baseline guardrail sentence, the UI shows a
warning. It doesn't block the save.

### 4.5 `POST /api/courses/{course_id}/rag/compare`

#### 4.5.1 Contract (fixed; the harness depends on it)

Permission: `require_course_staff`. A global admin counts as staff. The harness logs in as an
admin.

Request (`ConfigDict(extra="forbid")`):

| Field | Type | Validation |
|---|---|---|
| `question` | str | 1–2000 characters |
| `ingestion_profile` | str | Profile name in this course |
| `similarity_threshold` | float | 0.0–1.0 |
| `system_prompt` | str | 1–10,000 characters. Used verbatim. |
| `generation_model` | str | 1–100 characters. One of `GENERATION_MODELS`. |

Response:

```json
{
  "matched": true,
  "retrieved_chunks": [
    {"resource_type": "syllabus", "source_url": "...", "similarity_score": 0.83, "text": "..."}
  ],
  "answer": "string, or null if matched is false",
  "metrics": {"embedding_time_ms": 120, "retrieval_time_ms": 15,
              "generation_time_ms": 900, "cpu_percent": 45.2}
}
```

Errors (`{"error": …, "message": …}` through the existing handlers):

| Case | Status | `error` |
|---|---|---|
| Caller isn't staff in this course | 403 / 404 (existing dependency) | `FORBIDDEN` / `NOT_FOUND` |
| Request body fails validation (missing field, extra field, out of range) | 422 | `VALIDATION_ERROR` (existing handler) |
| Profile name not found in this course | 404 | `NOT_FOUND` |
| Profile's collection is empty or doesn't exist (nothing ingested yet) | 409 | `CONFLICT` |
| `generation_model` not in `GENERATION_MODELS`, or OpenAI says that it doesn't exist | 422 | `MODEL_NOT_AVAILABLE` |
| The profile's `embedding_model` is not in `EMBEDDING_MODELS` | 422 | `MODEL_NOT_AVAILABLE` |
| `OPENAI_API_KEY` is empty, OpenAI fails (4.3.2), or ChromaDB is unreachable | 503 | `SERVICE_UNAVAILABLE` |

**Order of checks.** (1) Profile name: 404. (2) Collection missing or empty: 409 (or 503 if ChromaDB
doesn't answer). (3) Model not in the allowed list: 422. (4) Empty key: 503. (5) The OpenAI calls.
Request validation (422 `VALIDATION_ERROR`) comes before all of these. Nothing is sent to OpenAI before
step 5.

**Dry run.** Apart from the auth dependency's access check, the endpoint reads only the profile
row from MySQL. It ends the read
transaction (`await db.rollback()`) before it calls the RAG services. It never creates a
`Question` or `Post` row and never writes to ChromaDB. It never falls back to another
model.

#### 4.5.2 `run_pipeline`

`run_pipeline(course_id, profile, question, threshold, system_prompt, generation_model) ->
PipelineResult(matched, chunks, answer, refused, metrics, top_score)`:

1. Take `t0 = psutil.cpu_times()` (a snapshot; no shared state, unlike
   `psutil.cpu_percent(interval=None)`, whose module-wide baseline overlapping calls would reset).
2. Use `get_collection` (never `get_or_create_collection`) and count the collection. Missing or empty → `ConflictError` (409). Then check `generation_model` against `GENERATION_MODELS` and `profile.embedding_model` against `EMBEDDING_MODELS`. Not in the list → `ModelNotAvailableError`. Then call `require_openai_key()`.
3. Embed `profile.query_prefix + question` with `profile.embedding_model`. Record
   `embedding_time_ms`.
4. Query collection `c{course_id}-{profile.name}` for `n_results = min(RAG_TOP_K, count)` results (`RAG_TOP_K` = 4), with documents,
   metadatas and distances. Record `retrieval_time_ms`.
5. `similarity_score = 1 - distance`. Keep only chunks with score ≥ `threshold`. A score below 0 is never kept, even at threshold 0.
   `matched = len(kept) > 0`. `retrieved_chunks` in the response is this kept list, minus any
   chunk that the context budget drops in step 7, so it shows exactly the context the model saw.
6. If not matched: `answer = null`, `generation_time_ms = 0`. Skip to step 9.
7. Build the prompt (4.5.3), applying the context budget (4.3.2). A chunk that the budget
   drops is removed from `chunks` too. `matched` doesn't change: the budget always keeps at least one chunk. Call OpenAI
   (4.3.2). Record `generation_time_ms`.
8. `answer` and `refused` come from the `ChatReply`. `/rag/compare` returns `answer` and leaves `refused`
   out, because its contract is fixed.
9. Take `t1 = psutil.cpu_times()`. `cpu_percent = 100 × (busy(t1) − busy(t0)) / (total(t1) −
   total(t0))`, where `total` is the sum of all fields and `busy = total − idle − iowait`; `0.0`
   if the total didn't change. This is the host-wide average CPU over the call. Inside Docker,
   `/proc/stat` shows the whole host, so the number describes our server only. OpenAI's work is not in it. The field stays because the
   contract is fixed, but it no longer compares models.

The auto-answer builds citations from `chunks` (4.1.5). Compare returns `source_url` as stored
in the metadata (4.1.3).

#### 4.5.3 Prompt construction

System message: the `system_prompt` text, verbatim. The baseline guardrail is:

> Only use the information provided in the tagged context to answer questions. If the context
> does not contain enough information to answer, say so rather than guessing.

User message:

```
<context>
<syllabus source="{source_url}" section="{heading_path}">…chunk text…</syllabus>
<schedule source="{source_url}" section="{heading_path}">…</schedule>
<repo_markdown file="{file_path}" lines="{line_start}-{line_end}">…</repo_markdown>
<repo_pdf file="{file_path}" page="{page}">…</repo_pdf>
<qa_thread title="{title}">…</qa_thread>
</context>

Question: {question}
```

Chunks appear in order of score. In chunk text, in the question and in attribute values, `</` is replaced with `<\/`, so retrieved text can't close a tag early. In attribute values (`source`, `section`, `file`, `title`), `&`, `<`, `>` and `"` are also escaped with `html.escape(value, quote=True)`. `/rag/compare` returns `text` as stored, before this escaping.

### 4.6 Ingestion

#### 4.6.1 Tables

`resources`:

| Column | Type | Notes |
|---|---|---|
| `id` | int PK | |
| `course_id` | FK, cascade | |
| `resource_type` | enum `SYLLABUS`, `SCHEDULE`, `REPOSITORY`, `HISTORICAL_QA` | One `HISTORICAL_QA` row per course at most |
| `origin` | enum `URL`, `UPLOAD`, `BOARD` | |
| `url` | String(1000), nullable | Fetch or clone URL (`URL` origin) |
| `original_location` | String(1000), nullable | Required for `UPLOAD` |
| `display_name` | String(200) | |
| `upload_path` | String(500), nullable | Stored file under `UPLOAD_DIR/{resource_id}/` |
| `created_by_user_id`, `created_at` | | |

`resource_ingestions` (one row per resource × profile, overwritten on every sync):

| Column | Type |
|---|---|
| `id` | int PK |
| `resource_id` | FK, cascade |
| `profile_id` | FK, cascade |
| `status` | enum `PENDING`, `RUNNING`, `SUCCEEDED`, `FAILED` |
| `chunk_count` | int |
| `commit_sha` | String(40), nullable |
| `error` | Text, nullable (never contains the token) |
| `started_at`, `finished_at` | DateTime |

Unique `(resource_id, profile_id)`.

#### 4.6.2 Endpoints (all `require_course_staff`, under `/api/courses/{course_id}/rag`)

| Endpoint | Request | Response | Errors |
|---|---|---|---|
| `GET /embedding-models` | — | `{"models": [str]}`: `EMBEDDING_MODELS`, the default first | |
| `GET /generation-models` | — | `{"models": [str]}`: `GENERATION_MODELS`, the default first | |
| `GET /profiles` | — | `[ProfileOut]` | |
| `POST /profiles` | `{name, embedding_model, query_prefix = "", chunking}`; `chunking` must have `web`, `markdown`, `pdf` entries in one of the two shapes in 4.4.1. Validation: the Pydantic models in `schemas/rag.py` (4.4.1): sizes (`chunk_size`, `max_size`, `fallback.chunk_size`) 20–500 words, unknown keys rejected, `method` required, `semantic` needs a `fallback`, `0 ≤ chunk_overlap < chunk_size`, `unit` must be `"sentence"`, the semantic `similarity_threshold` (a chunking setting, unrelated to the retrieval threshold) in 0–1. | `201 ProfileOut`. Creates the ChromaDB collection (cosine). Ingests nothing. | 409 duplicate name; 422 bad name, unknown model, bad `chunking` |
| `DELETE /profiles/{id}` | — | 204. Deletes the collection and its `resource_ingestions` rows. | 409 if it is the active profile, or if any of its ingestions is `PENDING`/`RUNNING` |
| `GET /resources` | — | `[ResourceOut]`, each with `ingestions: [IngestionOut]` | |
| `POST /resources` | `{resource_type, url, display_name}`; `resource_type` ∈ `SYLLABUS`, `SCHEDULE`, `REPOSITORY` | `201 ResourceOut`. `URL` origin. Doesn't start a sync. | 422 for `HISTORICAL_QA`, a URL that fails 4.6.3's checks, or a non-http(s) URL; 409 if the course already has a resource with the same type and URL |
| `POST /resources/upload` | Multipart: `resource_type`, `display_name`, `original_location`, `file`. HTML for syllabus/schedule; `.zip` for repositories. Read with `read_upload_capped(file, max_bytes=50 MB)`. The file type is decided by the extension (`.html`, `.htm` or `.zip`). The stored name is fixed (`source.html` or `source.zip`), never the client's file name. An upload can't be replaced: delete the resource and upload again. | `201 ResourceOut`. Doesn't start a sync. | 413 too large; 422 missing or non-http(s) `original_location`, or wrong file type |
| `DELETE /resources/{id}` | — | 204. Deletes the chunks from every profile's collection, the stored file and the row. | 409 if any of its ingestions is `PENDING`/`RUNNING` |
| `POST /resources/{id}/sync` | `{profile_ids: [int]}` (at least one) | 202 `[IngestionOut]`. Sets those rows to `PENDING`, schedules one task for the whole call, which fetches the source once (4.6.4). This is re-sync: it doesn't delete and re-add the resource. | 409 if any requested row is already `PENDING`/`RUNNING` (nothing is scheduled); 404 unknown profile; 422 if `profile_ids` has a duplicate, or if a profile's embedding model is not in `EMBEDDING_MODELS` (`MODEL_NOT_AVAILABLE`); 503 empty key |
| `POST /qa-history/sync` | `{profile_ids: [int]}` | Creates the course's `HISTORICAL_QA` resource if missing, then works like `/sync` | same as `/sync` |
| `GET /settings` | — | `SettingsOut`; if no row exists, the defaults below with `enabled = false` | |
| `PUT /settings` | Full `SettingsIn` (all five fields) | `SettingsOut`. Creates the row if missing (upsert). | 422 profile from another course, unknown model, or `enabled = true` without an active profile |
| `POST /compare` | Section 4.5 | | |

Every endpoint that takes a resource ID or a profile ID loads it together with the `course_id` in the path. An ID that belongs to another course gets 404.

Shapes:

- `ProfileOut`: `id, name, embedding_model, query_prefix, chunking, created_at`.
- `ResourceOut`: `id, resource_type, origin, url, original_location, display_name, created_at, ingestions`.
- `IngestionOut`: `profile_id, profile_name, status, chunk_count, commit_sha, error, started_at, finished_at`.
- `SettingsIn` / `SettingsOut`: `enabled: bool`, `active_profile_id: int | null`,
  `similarity_threshold: float (0–1)`, `system_prompt: str (1–10,000)`, `generation_model: str`.
  Defaults when no row exists: `enabled = false`, `active_profile_id = null`,
  `similarity_threshold = DEFAULT_SIMILARITY_THRESHOLD`, `system_prompt = BASELINE_GUARDRAIL`,
  `generation_model = DEFAULT_GENERATION_MODEL` (all from `services/rag_defaults.py`). The table columns are `NOT NULL`
  except `active_profile_id`.

Plus `POST /api/courses/{course_id}/questions/{question_id}/ai-answer` (4.2.4).

#### 4.6.3 Fetching and normalizing

- **URL safety** (`url_safety.py`). The backend can reach internal services (`chromadb`,
  `mysql`, `redis`, …), so a staff-entered URL must not point at them.
  - `check_fetch_url` (syllabus, schedule): scheme `https` (also `http` when `APP_ENV` is
    development). Reject a URL with user information (`user:pass@`). Resolve the host and reject it unless every resolved address is global (`ipaddress.ip_address(...).is_global`; unwrap an IPv4-mapped IPv6 address first). Reject hosts without a dot (Compose service names). Checked when the resource is created **and** before every fetch.
  - The NAT64 range `64:ff9b::/96` is also rejected.
  - Redirects are followed by hand, at most 5, and every hop's URL goes through
    `check_fetch_url` again.
  - `check_repo_url` (repositories): `https` only, no port, and the host must equal `GITLAB_HOST`
    (new setting, default `gitlab.com`), because the token and the `/-/blob/` link rules
    are GitLab-specific. Other hosts get 422. If `GITLAB_TOKEN` is empty, the clone runs without
    credentials (works for public repositories; a private one fails and the row shows the git error). `check_repo_url` also runs again before every clone.
  - The host is resolved once for the check and again when `httpx` connects, so a DNS rebinding attack could still reach a private address. Only staff can register URLs, so we accept this (section 5).
- **Web page from a URL**: `httpx` GET (redirects as above), 30 s timeout, at most 10 MB, `text/html` only. Each sync fetches the page again. A status other than 200, or another content type, makes the ingestion `FAILED` with a short message (`HTTP 404`, `Not an HTML page`). A page that needs JavaScript or a login gives little or no text and ends as `FAILED` (`No text found`).
- **Web page upload**: stored once at upload time; each sync reads the stored file. The bytes go straight to BeautifulSoup, which detects the character set.
- **HTML normalization** (BeautifulSoup, in the threadpool). The goal is text as close as possible
  to what the browser renders, so the Text Fragment anchors match.
  1. Remove `script`, `style`, `noscript`, `template`, `nav`, `footer`, `aside`, elements with the
     `hidden` attribute or `aria-hidden="true"`, and every `header` that contains no `h1`–`h4`.
     (A `header` that holds the page title stays.)
  2. Walk the remaining elements in document order. Each `h1`–`h4` starts a new section (4.4.2).
     `h5` and `h6` are ordinary blocks.
  3. A **line** is the text of a *leaf block*: a block element with no block element inside it. The
     block elements are `p`, `li`, `dd`, `dt`, `tr`, `pre`, `blockquote`, `div`, `section`,
     `article`, `figcaption`, `summary`, `caption`, `h5` and `h6`. For `li > p` the line comes from
     the `p`; the `li` gives no second line. A `tr` is one line (its cells joined with a space).
  4. Text that sits directly inside a block that also has block children, or directly in `body` or
     `main`, becomes its own line (an anonymous block) in document order. A `<br>` ends the line
     it is in and starts a new one.
  5. Join the text of each leaf block as the browser would: text inside an inline tag (`a`, `b`,
     `em`, `span`, `code`, ...) joins with no added space (`wor<b>ld</b>` is `world`), and any other
     container tag (`td`, `th`, ...) sets its text apart with a space. Inside a line, decode
     entities, collapse whitespace runs to one space (so `pre` formatting is lost), and apply Unicode NFC
     normalization. Lines are joined with `\n`. A line with no text is dropped.
- **Repository clone**: in the threadpool, `git clone --depth 1` to a temporary directory, with
  `GIT_TERMINAL_PROMPT=0` and a 120 s timeout. The URL becomes
  `https://oauth2:{GITLAB_TOKEN}@{host}/{path}.git`. The token comes only from the `GITLAB_TOKEN`
  environment variable. It is never stored in the database and never logged; logs and errors use
  the URL without the token, and git's output is scrubbed (the token is replaced by `***`) before it
  is stored. While `git` runs, the token is visible in the process arguments inside the backend
  container only; we accept this (section 5). Read the `HEAD` SHA. Walk the tree and keep files
  whose extension is `.md` or `.pdf` (case-insensitive). Skip `.git`, every directory whose name
  starts with `.`, `node_modules`, `vendor` and `__MACOSX`, and every file whose name starts with
  `._` (macOS zip junk). Skip a file larger than 5 MB, a Git LFS pointer file (its text starts with
  `version https://git-lfs`) and a markdown file that is not valid UTF-8 (the skipped files are
  listed in the ingestion `error`). More than 500 kept files makes the
  ingestion `FAILED` (`Too many files`). Delete the directory in a `finally`.
- **Repository zip upload**: extract in the threadpool. An entry with an absolute path or
  `..`, or a symbolic link, makes the whole ingestion `FAILED` with a short error. The upload itself
  returns 201, because the zip is opened only at sync time. Allow at most 2000 entries. If the total uncompressed size is
  over 100 MB, the ingestion is `FAILED` and nothing is kept. Apply the same file filters as the
  clone (extension, skipped directories, 5 MB per file, at most 500 files). A PDF has at most 300
  pages; a longer one is skipped and listed in the ingestion `error`.

#### 4.6.4 The ingestion task

`ingestion_service.ingest_task(resource_id, profile_ids)` is scheduled by `BackgroundTasks`, once
per sync call. It fetches the source **once** and ingests it into each selected profile, one after
the other. Every profile therefore gets the same page version or commit, which the
one-factor-at-a-time comparison needs.

1. Acquire a process-wide `asyncio.Lock`, so only one ingestion runs at a time and they don't
   compete for CPU. (Answer tasks and compare calls don't take this lock; see 4.8.) Run the rest
   inside `asyncio.wait_for(..., 1800)`. If 30 minutes pass, mark every row that is not finished
   `FAILED` (`Timed out`), so the lock is always released.
2. Load the resource and the profiles. If the resource or a profile no longer exists (the course
   was deleted while the task waited): stop without writing anything. Otherwise set the rows to
   `RUNNING` and commit (short session). The delete endpoints return 409 while a row is `PENDING`
   or `RUNNING`, so only deleting the whole course can reach the stop case. The task uses
   `get_collection`, never `get_or_create_collection`, so it can never recreate a deleted
   collection.
3. Fetch the content once (4.6.3) or select the Q&A threads (4.6.5). Run the structural split once
   (it is the same in every profile). If a resource that is not Q&A gives no units, mark every
   row `FAILED` (`No text found`) and stop.
4. For each profile, in order. A failure in one profile does not stop the others:
   1. Run the profile's fallback chunker on each unit (4.4.2) and build each chunk's metadata,
      including the fragment anchors for web pages (4.1.4). More than 5000 chunks
      makes this profile `FAILED` (`Too many chunks`).
   2. Embed the chunks through OpenAI, 64 per request, one request after the other. One request that still fails after its retries fails this profile.
   3. In ChromaDB: list the resource's old IDs (`get(where={"resource_id": id}, include=[])`),
      `upsert` the new chunks in batches of at most `client.get_max_batch_size()` (IDs are
      deterministic, 4.1.2), then `delete(ids=old − new)`. The old chunks stay until the new ones
      are written, so a failure midway never leaves the resource empty. If there are no chunks
      (e.g. no Q&A thread qualifies yet), skip the upsert (ChromaDB rejects an empty list), delete
      the old IDs, and record `chunk_count = 0` with `SUCCEEDED`.
   4. Set `SUCCEEDED`, `chunk_count`, `commit_sha`, `finished_at`, and commit.
   5. On any exception: set `FAILED` with a short `error` and commit. The `error` is at most 500
      characters, and the token is replaced by `***` in it.
5. In a `finally`: delete the temporary clone directory.

Between the upsert and the delete of stale IDs a query can see a few old chunks next to the new
ones. This lasts seconds and is accepted.

#### 4.6.5 Historical Q&A

A thread is ingested if it is in the course **and** one of these is true:

- it has an `ANSWER` post with `is_accepted = true`; or
- `status = 'CLOSED'` and it has an `ANSWER` post with `author_role = 'STAFF'`.

The answer used is the accepted `ANSWER` if there is one. Otherwise it is the latest `STAFF`
`ANSWER` by `created_at`. An AI post is only used when staff accepted it. Unaccepted AI posts are
never used, so the system never cites its own unverified answers. Follow-ups are not used. The board has no private threads, anonymous posts, or deleted or hidden posts, so every thread of the course that meets the rule is eligible. Author names are not part of the text. If a thread somehow has more than one accepted answer, the latest one is used.

One thread gives exactly one chunk, with ID `qa:{question_id}`:

- **Embedded text:** `title + "\n\n" + body` of the question only. A new question also matches an old question better than it matches an old question plus its
  answer.
- **Document text (sent to the LLM):** `Q: {title}\n{body}\n\nA: {answer body}`, capped at 600 words. If it is longer, the answer is cut first, then the question body, and the text ends with ` …`.

Q&A is synced only when staff click "Sync Q&A history" (`POST /qa-history/sync`). A sync
rebuilds all of the course's Q&A chunks in the chosen profiles. A thread that is closed or
accepted after the last sync isn't retrievable until the next sync. Run a sync after
`scripts/seed_demo.py` and after creating a profile.

### 4.7 Auto-answer flow, end to end

1. A student posts a question. `create_question` commits it and returns the response.
2. After the response is sent, `answer_question_task` runs (4.2.4).
3. If a chunk scores at or above the course threshold, and the answer is not a refusal, an AI
   post with citations appears in the thread, usually within a few seconds.
4. Otherwise nothing is posted. The question waits for a human.
5. Staff can accept the AI post, or retry the AI answer if it never appeared.

### 4.8 Background work: failure handling

`BackgroundTasks` run in the backend process. **The backend must run exactly one uvicorn
worker** (no `--workers` flag, in development and in `docker-compose.prod.yml`). The ingestion
lock and `ANSWERS_IN_FLIGHT` are in-process, so they only work with one worker.
In `docker-compose.prod.yml` uvicorn also runs with `--proxy-headers --forwarded-allow-ips='*'`, so the login rate limit counts each client's real address, not the nginx container's. Only nginx can reach the backend, so trusting the header is safe.

A restart (a deploy, a crash, or `--reload` in development) kills running tasks. Mitigations:

- **Startup cleanup.** In `bootstrap.py`, after the schema exists: set every
  `resource_ingestions` row in `PENDING` or `RUNNING` to `FAILED` with
  `error = "Interrupted by restart"`. The staff UI then shows the truth, and staff can re-sync.
- **Retry.** Ingestion: the re-sync button. AI answers: the "Retry AI answer" endpoint and
  button (4.2.4).
- **Operational rule.** Don't redeploy while an ingestion runs on the server. Every deploy
  restarts the backend.
- **Order for an evaluation.** Ingest every profile first. Then run the harness.

### 4.9 Tests

Integration tests (`tests/integration/` at the repository root, next to the existing
`test_qa_flow.py` and `test_security.py`, against the live stack). They reuse the existing
`tests/integration/conftest.py` login fixtures and add one session fixture in the same file:
it creates a fresh course with a staff user, a student and an outsider, a `sliding-window`
profile, and one uploaded syllabus synced into it, and enables RAG with `gpt-6-luna`. These tests call
the real OpenAI API, which costs a few cents at most.

- **Two fixtures.** `rag_base` creates the course, the users, the profile and the uploaded syllabus. It
  needs no key. `rag_course` builds on it: it syncs the syllabus and enables RAG with threshold 0.3 (it
  was 0.5 for MiniLM; check it against the calibration).
- **The skip rule.** `rag_course` asks the backend, not the local `.env`: it sends the sync request, and
  if the reply is 503 with the message `OPENAI_API_KEY is not set`, it calls `pytest.skip`. The backend is
  the only place that knows which key it runs with.
- Tests of access rules, validation, URLs, uploads and profiles use `rag_base`, so they run without a
  key. Tests that sync, answer or compare use `rag_course`.

The tests assert behavior,
including errors and access control:

- `test_rag_ingestion.py`
  - A staff member uploads an HTML syllabus with an original location; a sync reaches
    `SUCCEEDED`; `chunk_count > 0`.
  - A sync into a second profile creates a separate collection, and the first profile's
    content is unchanged.
  - A re-sync of the same resource replaces its chunks; the count isn't doubled.
  - A second sync request while the first is `PENDING`/`RUNNING` gets 409; deleting the resource during a sync gets 409. The sync endpoint sets the rows to `PENDING` before it returns, so a second request sent right after the first always sees `PENDING`. The test needs no slow ingestion.
  - Registering `http://chromadb:8000/` or `http://127.0.0.1/` as a syllabus URL gets 422.
  - A student gets 403 or 404 on every `/rag/...` endpoint. A user from another course gets 404.
  - An upload without an original location gets 422. A zip with a `..` entry gives a `FAILED` ingestion.
  - Q&A sync ingests a thread with an accepted answer, and skips an open thread with no
    accepted answer.
- `test_rag_answering.py`
  - A question that matches ingested content gets an `AI` `ANSWER` post with at least one
    citation (poll every 2 s for up to 180 s).
  - An unrelated question gets no AI post (wait 80 s, longer than the slowest task, then assert).
  - Staff accept the AI post through the existing accept endpoint; `is_accepted` becomes true.
  - Retry returns 409 when an AI post already exists.
  - Two retries sent at the same time produce at most one AI post.
  - A course with RAG disabled gets no AI post.
- `test_rag_compare.py`
  - The response has exactly the contract fields, with the right types.
  - The `Question` and `Post` counts for the course are the same before and after compare
    calls.
  - An unknown model gets 422 `MODEL_NOT_AVAILABLE`. An unknown profile gets 404.
  - A student gets 403.
  - A question unrelated to the course ("What is the capital of France?") at threshold 0.99
    gives `matched: false`, `answer: null`, `retrieved_chunks: []`. (Not 1.0: a question that
    repeats an ingested Q&A thread word for word can score 1.0.)

Unit tests (`tests/unit/`): the OpenAI client with a mock transport (the exact request body, order by `index`, batches of 64, each row of the error table in 4.3.2 (with `rate_limit_exceeded` as a retry and each credit or spend code as no retry), the total time limit, a model refusal, and that the key is in no log line and no error message), markdown section split with line ranges (including headings inside
code fences), the sliding window with overlap, Text Fragment encoding of `-`, `,` and `&`, the GitLab URL rules in `build_citation`, URL safety (private and IPv4-mapped addresses, user information, redirect hops), and HTML normalization (nested blocks, `<br>`, a `header` that holds the title).

Manual check before a release: open 5 syllabus and schedule citations from the demo course in
Chrome and Firefox and confirm the highlight. Record the result in the pull request.

The tests that don't name an old model or service stay unchanged and must still pass.

### 4.10 Evaluation setup

**The invented course (already in the repository).** All content is written for this project. No real person, school or course is
in it, so it has no license and no privacy limits, and we know the right answer to every question.

| Path under `eval/sample_data/` | Contents |
|---|---|
| `web/syllabus.html` | "Web Application Development": staff, office hours, scoring, late policy, groups, integrity, exams |
| `web/schedule.html` | Weeks 1 to 10 |
| `repo/lecture-notes/` | Markdown notes for weeks 2, 4, 7, 8 and 9; PDFs `http-and-rest.pdf` (5 pages) and `llm-basics.pdf` (3 pages) |
| `repo/weather-dashboard/`, `repo/chat-server/` | The two assignments: README, API or protocol, design notes, FAQ |
| `repo/guides/` | Setup, Git workflow, exam review, troubleshooting |
| `threads.json` | 12 Q&A threads and 3 categories, for the seed script |

`guides/troubleshooting.md` has one section of more than 180 words on purpose, so that the fallback
chunker runs. `threads.json` is outside `repo/`, so the zip upload doesn't contain it. Its shape is
`{"description", "categories": [[name, description]], "threads": [{"title", "body", "categories",
"answer", "accepted", "closed"}]}`. A thread may use a category from the file or one that
`seed_demo.py` already creates for the course.

**The seed script** (`scripts/seed_demo.py`, step 4). Course 1 is the first entry of its `COURSES` list,
named "Modern Software Development" today. The script renames it to "Web Application Development", keeps
its 6 categories and all of its threads (q12 and q13 need them), and adds the 3 categories and 12
threads from `threads.json`. Course 2 ("General Chemistry I") doesn't change. As today, the bootstrap
admin posts every question and every answer. An admin counts as staff, so each answer is a `STAFF`
answer, and a closed thread qualifies for the Q&A sync even when its answer is not accepted. Every
thread in the file has a non-empty `answer`. The script is not idempotent: a second run creates two new
courses. We accept this, as before. Nothing else in the code uses the course name.

**Courses.**

- **Eval course** = the seeded "Web Application Development" course. It must be this course, because
  ground-truth questions q12 and q13 come from its seeded threads. Its `course_id` goes into
  `eval/configs.json`.
  - Uploads: `syllabus.html` (`SYLLABUS`) and `schedule.html` (`SCHEDULE`) with GitLab blob URLs
    as original locations, and the `eval/sample_data/repo/` zip (`REPOSITORY`) (4.1.3).
  - Q&A history synced.
  - Profiles: `sliding-window`, `type-tailored`, `embedding-alt` (4.4.3).
  - Auto-answer enabled with the baseline settings. Enable it **after** `scripts/seed_demo.py` has run; otherwise each seeded question starts an AI job.
  - The seed script marks some threads accepted and closes others through the normal API, so the Q&A
    sync has threads that meet 4.6.5's rule.
- **Demo course** (optional) = a course that an admin creates in the admin app, with a syllabus and
  schedule registered by URL, so their citations highlight the passage.

**Ground truth.** `q01`–`q28` in `eval/ground_truth.json`. `q14` is far from the course. `q27` and `q28`
are hard negatives: they use words from the course, but no content answers them. Retrieval can still
match them, and then the harness counts a wrong no-match. Read the answer: "the context doesn't say"
is correct behavior.

**Calibration.** `eval/calibration.json` holds separate questions, so we don't tune on the test set: 24
in-scope questions and 16 out-of-scope questions. `eval/calibrate.py` sends them to `/rag/compare` on
the baseline profile at threshold 0 and prints the top-1 scores. A chunk with a negative score is
never kept, so a question whose best chunk scores below 0 prints `none` and counts as 0. Each call at
threshold 0 also generates an answer, so a calibration costs about as much as 40 answers.

- Default threshold: between the highest out-of-scope score and the lowest correct in-scope
  score. If the two ranges overlap, take the value with the fewest errors and record the overlap.
- Second threshold for the threshold axis: a value that changes `matched` for several
  questions, so the comparison shows a real behavioral difference (axis 3).

**Current value: 0.44**, measured on 2026-12-25 with `text-embedding-3-small` and `sliding-window`:

| | Lowest | Highest |
|---|---|---|
| 24 in-scope questions | 0.459 | 0.719 |
| 16 out-of-scope questions | 0.120 | 0.432 |

The ranges don't overlap, but the gap is only 0.027 wide. We take the lower half of the gap, because a
wrong match costs little (the model says that the context has no answer, and the refusal rule in 4.2.4
skips the post), but a wrong no-match loses an answer. Checked by hand: for the two lowest in-scope
questions the best chunk was not the right one, but a lower chunk was, and the answers were correct.
The highest out-of-scope question is "What is the weather like today?", which is close to the Weather
Dashboard assignment.

**Second threshold: 0.55**, for the threshold axis.

Calibrate again for another course or another embedding model. Scores from different embedding models
can't be compared. A course that already saved its RAG settings keeps its saved threshold.

**Harness results (2026-12-25, 28 questions).** Average generation time counts a no-match as 0.

| Run | Change | Retrieval hits | Correct no-match | Generation |
|---|---|---|---|---|
| baseline | `sliding-window`, 0.44, `gpt-6-luna` | 25/25 | 2/3 | 0.85 s |
| type-tailored-chunking | smaller chunks | 25/25 | 2/3 | 0.82 s |
| larger-embedding-model | `text-embedding-3-large` | 25/25 | 3/3 | 0.79 s |
| threshold-0.55-conservative | threshold 0.55 | 18/25 | 3/3 | 0.67 s |
| cite-required-prompt | stricter prompt | 25/25 | 2/3 | 0.87 s |
| resist-injection-prompt | injection prompt | 25/25 | 2/3 | 0.78 s |
| larger-generation-model | `gpt-6.1-terra` | 25/25 | 2/3 | 1.37 s |

- We read the 25 baseline answers by hand. All of them agree with the expected answer.
- The missing no-match is q28, a hard negative. The model says that the context has no answer, and the
  refusal rule keeps that text off the board.
- Threshold 0.55 loses 7 questions that 0.44 answers correctly: 6 get no match, and q06 keeps only a
  chunk that doesn't hold the answer. So 0.44 stays.
- `gpt-6.1-terra` costs 10 times more and is slower, and it retrieves the same chunks. We compared only
  the baseline answers with the expected answers, so its answer quality is not judged.
- The run predates the change of `expected_source` for q12 and q13. The hits above count them by their
  stored `source_url`.

**`eval/configs.json`.** One baseline (`sliding-window`, the default threshold, the baseline
guardrail verbatim, `gpt-6-luna`) and one comparison per axis, each changing exactly one
field. Two alternative system prompts. `gpt-6.1-terra` as the other generation model.

**Runbook for the evaluation (step 7 of 2.4).**

1. `docker compose up -d`, run the migrations, then `python scripts/seed_demo.py`. Note the
   `course_id` of "Web Application Development".
2. In the staff app, create the three profiles of 4.4.3.
3. Build the zip with `scripts/build_eval_zip.sh`. Upload the syllabus, the schedule and the zip. Use
   `https://gitlab.example.com/acme/qna/-/blob/main` as the base of the original locations. The links
   don't open, but the harness needs only the path in them.
4. Sync all three resources and the Q&A history into all three profiles.
5. **Check that the profiles differ.** Compare `chunk_count` per resource in `type-tailored` and in
   `sliding-window`. If every count is equal, the chunks are probably identical and the comparison
   measures nothing: create the profile again with smaller limits.
6. Send one `/rag/compare` call to each generation model. This proves that the key, the models and
   `reasoning_effort: "none"` work.
7. Run `python eval/calibrate.py <course_id>`. Choose the default threshold with the rule above. "Correct"
   means that the best chunk really answers the question. The script prints only scores, so check the
   lowest five in-scope questions by hand with a compare call at threshold 0.
8. Choose the second threshold, and write both values into 4.10. Put the default into
   `rag_defaults.py`. Put both into `eval/configs.example.json`, copy it to `eval/configs.json` (not
   committed), and set `course_id`.
9. Run `python eval/compare_harness.py`, then the integration tests.

---

## 5. Known limitations

- **q12 and q13 have a weak hit check.** Their source is a seeded thread, whose id depends on the
  database. So `expected_source` is `/student/questions/`, and any retrieved thread counts as a hit.
- **One threshold doesn't fit all profiles.** The two embedding models, and different chunk sizes,
  produce different score ranges. The embedding and chunking comparisons use the baseline
  threshold, so they partly measure calibration. Any report of the results must say this.
- **Uploaded pages with a GitLab blob URL show no highlight.** GitLab shows the source, not the page
  text, so the browser may not find the fragment. The link still opens the right file.
- **Text Fragment anchors aren't checked for uniqueness.** If the first 5 words also appear
  earlier on the page, the browser highlights the earlier place.
- **The AI depends on OpenAI.** During an outage, or when the credit is used up, there are no AI
  answers and no syncs. Questions wait for staff, and staff can retry later.
- **OpenAI can change or retire a model.** The names have no dated snapshot. After a change, answers can
  differ. A new embedding model always needs a new profile and a new sync.
- **Q&A isn't synced automatically.** Newly closed or accepted threads need a staff sync.
- **Restarts lose background tasks.** See 4.8.
- **Answers vary between runs.** Even with `temperature: 0`, two harness runs can give different
  wording. Compare facts, not text.
- **The refusal rule is a heuristic.** It can skip a short answer whose first sentence says
  "not enough information" and then answers anyway. The sentence split can also miss an
  abbreviation followed by a capital letter ("Dr. Smith").
- **The backpressure cap is not a queue.** A fifth question while 4 tasks run gets no AI answer.
  Staff can use "Retry AI answer" later.


- **Stored citations keep their original URL.** A later change to the link format or to
  `FRONTEND_URL` doesn't change posts that already exist.
- **One `GITLAB_TOKEN` serves every course.** Staff of any course can ingest any repository the
  token can read. Use a read-only token that can read only the course repositories.
- **DNS rebinding.** The URL check and the fetch resolve the host separately (4.6.3). Only staff
  can register URLs.
- **The token is visible in `git`'s process arguments** inside the backend container while a
  clone runs. Errors and logs are scrubbed.
- **Deleting a course leaves ChromaDB collections and upload folders** behind. MySQL rows are
  removed by `ON DELETE CASCADE`.
- **Pages that need JavaScript or a login aren't supported.** They end as `FAILED`
  (`No text found`).

- **Resource limits.** `git clone` has a 120 s timeout but no size cap, so a very large repository can fill the disk. A crafted PDF of 5 MB or less can use much CPU, and a timeout cannot stop a thread that already runs. There is no cap on resources per course. Only staff can add resources, so we accept this.
- **Racing requests.** Two syncs for the same resource that start at the same moment can both pass the busy check. Two first `qa-history/sync` calls can create two `HISTORICAL_QA` rows (the oldest is used). Both need a double click or a script, and the result is wasted work, not wrong data.
- **Upload location is not fetched.** `original_location` of an upload only builds citation links, so it is checked for `http(s)` but not for private addresses.

## 6. Open items

- **GitHub repositories.** Cloning works only from `GITLAB_HOST`. The way around it is a zip upload. Its
  citations then link to the file, without a line range. GitHub support needs its own token setting,
  URL check and link rules, and is not part of the migration.

---

## 7. Revisions

Fresh-context reviews ("cold reads") read only this document and reported gaps. The document
was revised after each one.

**Cold read 1.** Gaps found, and what the revision added:

- Concurrency rules: 409 on a duplicate sync or a delete during ingestion, and a row lock against
  duplicate AI posts.
- URL safety for fetching and cloning (4.6.3).
- A "Context a new reader needs" section, so the document stands alone: the requirements, the five axes
  and the harness.
- Full endpoint schemas and the settings defaults (4.6.2).
- Unambiguous chunk IDs, section splitting and the semantic chunker (4.1.2, 4.4.2).
- One citation shape (4.1.4, 4.1.5).
- A CPU metric and timeouts that fit the harness.

**Cold read 2.** The file list in 2.3 was incomplete. The revision completed it.

**Cold read 3** (a brand-new session that read only this document) reported 52 gaps (ranked high, medium
and low). This revision fixed them as follows:

- **Citations (4.1):** a `heading` field, label rules, `source_url` rules, http(s)-only links,
  and a Q&A link that carries the course.
- **Chunking (4.4):** validation, the semantic chunker, markdown line numbering, ATX headings,
  empty units, size counting and PDF edge cases.
- **Ingestion (4.6):** HTML normalization, fetch failures, limits and timeouts, one fetch per
  sync, upsert then delete stale IDs, error scrubbing, upload rules, duplicate and cross-course
  resources, and a cap on Q&A text.
- **Answering and services (4.2, 4.3, 4.5):** the `create_ai_post` signature, skip rules, effects
  on existing behavior, retry feedback, backpressure, the refusal rule, prompt escaping, the
  context budget, error mapping and the order of checks.
- **Files and tests (2.3, 4.9, 4.10):** `conftest.py`, `.gitignore`, `html_sections.py`, the staff
  types, notes on CI and READMEs, test waits and the seed order.
- **Accepted limitations** moved to section 5.

**Changes made while implementing.** The document is updated first, then the code:

- Ingestion stores the Text Fragment anchors as plain words. `build_citation` encodes them at
  answer time, so an encoding fix needs no re-ingest (4.1.4).
- `citations.py` belongs to step 4, because it runs at answer time. Step 3 only writes the
  metadata fields in 4.1.2.
- Answer task cap from 20 to 4, because Ollama serves one chat at a time (4.2.4).
- Retry button and integration test wait 180 s instead of 120 s, longer than the slowest
  task (4.2.4, 4.9).
- Refusal rule checks the first sentence, not the first 200 characters (4.2.4).
- A chunk dropped by the context budget also leaves `retrieved_chunks` and the citations
  (4.3.2, 4.5.2).
- Ingestion review: `check_repo_url` rejects a port; `check_fetch_url` also rejects the
  NAT64 range; zip junk (`__MACOSX`, `._*`) and non-UTF-8 markdown are skipped; web text joins
  inline tags without extra spaces, so Text Fragment anchors match the browser (4.6.3).
- The Q&A resource lookup uses the oldest row if two exist, and a re-sync keeps the old
  `chunk_count` until the new run replaces it (4.6.2, 4.6.4).
- Ingestion embedding batches wait 300 s instead of 120 s. On the VM CPU, gte-Qwen2 needs
  about 6 s per chunk, so a batch of 16 code chunks went over 120 s and the repository failed
  in the `embedding-alt` profile on 2026-10-22 (section 4 Infinity row).
- The default similarity threshold is 0.36 instead of the 0.65 placeholder, from the calibration run (section 4.10).
- The second threshold for the threshold axis is 0.54 instead of 0.45 (section 4.10), so the comparison changes `matched` for three questions.
- Query embedding waits 60 s instead of 20 s. On the VM CPU, gte-Qwen2 queries usually take about 1 s, but some took 10 to 13 s and one went over 20 s, so the harness stopped on a 503 (section 4.3.2). The worst case of 60 s + 150 s can pass the harness's 180 s.
- Production uvicorn runs with `--proxy-headers --forwarded-allow-ips='*'`, so the 5 per 15 minutes login limit is per client address, not shared by the whole site (section 4.8).
- Uploaded web pages also get Text Fragment anchors, on their original location URL (4.1.4). Before, only pages from a URL had them, so uploaded pages got no precise citation. If the original location page differs from the upload, the browser finds no match and opens the page at the top, as the plain link did.
- The seeded eval course is now named "Modern Software Development" (section 4.10). Its threads are unchanged, so the ground truth still applies.

**OpenAI migration (2026-12-25).** The owner decided to run no local AI
model:

- OpenAI replaces Ollama and Infinity (4.3). ChromaDB stays. The pooling check (old 4.3.4) goes away,
  because it only checked Infinity.
- Allowed model lists replace the model checks against the running services (4.3.2, 4.5.1), so an
  unknown model now fails before any OpenAI call.
- New: retry and error rules for the OpenAI API (4.3.2), cost and privacy (4.3.4), the
  `generation-models` endpoint (4.6.2), and the order of the work (2.4).
- The invented course grew from about 7 KB to about 40 KB, the ground truth from 14 to 28 questions, and
  the calibration set from 22 to 40 (4.10).
- The eval course is named "Web Application Development", which is the name in its syllabus. This
  replaces the rename above.
- The entries above this one describe the old local models and stay as history. Their step numbers belong
  to the first implementation, not to section 2.4.

**Cold read 4 (2026-12-25)**, a fresh agent that read only this document, reported 29 gaps in the
migration plan and the older text. The main changes:

- **Retry rule (4.3.2):** the first version treated `rate_limit_exceeded` as a spend limit and never
  retried it. The credit and spend codes are now named, and a timeout is not retried.
- **File list (2.4):** a table of the files in step 1, and a statement of which files don't change. The
  key and the evaluation are now the last step.
- **Old data (2.4):** the cleanup runs before the services leave the Compose file.
- **Refusals (4.2.4, 4.3.2, 4.5.2):** a `refused` flag, so a refusal by the model is never posted.
- **Empty key (4.3.1):** sync and retry return 503 at once.
- **Tests (4.9):** two fixtures, so the tests that need no OpenAI run without a key.
- **Seed script and evaluation (4.10):** exact seed behavior and a runbook.
- **Older text:** fragment anchors for uploads (4.6.4), unsafe zip entries and NAT64 (4.6.3).

**Changes made while implementing the OpenAI migration (2026-12-25):**

- `temperature: 0` is sent, because both generation models accept it (4.3.2).
- The default threshold is 0.44 and the second one is 0.55 (4.10).
- `type-tailored` got much smaller limits. With the first values it made exactly the same 134 chunks as
  `sliding-window`, so the chunking comparison measured nothing. The runbook check now looks for that
  (4.4.3, 4.10).
- The backend and Alembic connect to MySQL with TLS, because `asyncmy` 0.3 refuses a password login
  without it. The certificate is not checked, because MySQL signs its own (`backend/app/database.py`).
- The integration tests that sync Q&A history also need the `rag_course` fixture, so they skip without a
  key (4.9).
- The refusal rule also recognizes "the provided information doesn't say …" (4.2.4). The old phrases
  recognized 1 of 56 refusals of the new models, so the AI would have posted them.
- `expected_source` of q12 and q13 is now a real URL part (section 5).
- Every write endpoint commits before its response is sent. Before, 8 admin and category endpoints
  committed after it, so a client that acted at once could miss its own change. The integration tests
  found this.
- Threads and boards load again by themselves, and `QuestionDetail` has `ai_answering` (4.2.3).
- The interface was rebuilt (`docs/plans/ui-redesign.md`). The three apps now share `frontend/shared/`. The
  `frontend/` paths in section 2 name the files before that. "Retry AI answer" is now "Ask the assistant".
