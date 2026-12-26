# RAG Evaluation Kit

Tools to measure the RAG auto-responder and to compare RAG configurations against each other.
The harness uses the staff comparison endpoints `/rag/compare` and `/rag/compare-batch`.
Both run the pipeline without writing posts.

## What's here

| Path | What it is |
|---|---|
| `sample_data/` | An invented course, "Web Application Development": a syllabus and a schedule page (HTML), lecture notes (Markdown and two PDFs), docs for two assignment projects and four student guides. |
| `sample_data/threads.json` | 12 invented Q&A threads for the same course. `scripts/seed_demo.py` posts them, with 3 more categories. |
| `ground_truth.json` | 28 questions. 25 have an expected source and an expected answer, from `sample_data/` or from the threads seeded by `scripts/seed_demo.py`. Question `q14` is out of scope on purpose: the pipeline should return no match instead of guessing. `q27` and `q28` are hard negatives: they use words from the course, but nothing answers them. |
| `calibration.json` | A separate set of in-scope and out-of-scope questions for picking the similarity threshold, so the threshold is not tuned on the test set. |
| `configs.example.json` | A template with a baseline configuration and one comparison per axis. Copy it to `configs.json` (ignored by Git) and edit it. |
| `compare_harness.py` | Queries (never ingests) every question against the baseline, then against each one-axis comparison, and writes `report.json` and `report.md` (both ignored by Git). |
| `calibrate.py` | Prints the top-1 similarity score of each calibration question and suggests a threshold. |

## Why `sample_data/` is uploaded, not fetched

The comparison is about chunking, embedding, retrieval and generation *configurations*, not
about the URL-fetching or Git-cloning code. Uploading `sample_data/` through the file-upload path
gives the pipeline realistic content (HTML with navigation noise, Markdown structure, a PDF) with
no network access and no GitLab token, so runs are reproducible.

## One factor at a time

Each comparison changes exactly one axis away from a fixed **baseline**. Chunking configuration
and embedding model are fixed when content is **ingested**. Similarity threshold, system prompt and
generation model are chosen per **query**. The harness only queries, so the ingestion-time
comparisons need a manual step first:

1. **Ingest `sample_data/` once per ingestion profile** that the comparisons need, from the staff
   app's Resources page. Each profile is a separate, named copy of the ingested content.
   - `sample_data/web/syllabus.html` and `sample_data/web/schedule.html` as syllabus and schedule
     resources.
   - A zip of `sample_data/repo/` as a repository resource. `scripts/build_eval_zip.sh` builds it.
   - Historical Q&A needs no action. It reads the board's own seeded threads.
   - At minimum, ingest three profiles: `sliding-window` with the baseline embedding model,
     `type-tailored` with the same model (the chunking axis), and `embedding-alt`, which has the
     baseline chunking and the other embedding model (the embedding axis).
2. **Copy `configs.example.json` to `configs.json`.** Set `course_id`, define `baseline` once, and
   list one `comparisons` entry per axis.
3. **Check that the backend has an `OPENAI_API_KEY`** and that every generation model in
   `configs.json` is in `GENERATION_MODELS` (`backend/app/services/rag_defaults.py`). A run costs
   money: each matched question in each configuration is one OpenAI answer.
4. **Run the harness:**
   ```bash
   python eval/compare_harness.py
   ```
   It warns (and still runs) if a comparison changes more or fewer than one field.
5. **Read `eval/report.md`.** For each run it gives a deterministic retrieval-hit rate, the
   no-match accuracy, each question's actual and expected answer side by side, and the CPU and
   time metrics the endpoint reported. The system-prompt and generation-model comparisons retrieve
   the same chunks as the baseline, so their effect shows only in the answers and the timings.

The OFAT design shows each axis's isolated effect. It does not show interactions between axes.

## Running against a deployment

Your local `.env` holds your development password, so pass the deployment's values with the
`HARNESS_` prefix, which always wins over `.env`:

```bash
HARNESS_BASE_URL=http://<host> HARNESS_ADMIN_PASSWORD='<admin password>' \
    python eval/compare_harness.py
```

The deployment needs its own copy of everything the comparison uses: the ingested profiles and
an OpenAI key.

### Shared retrieval

The harness groups up to seven variants of one question and profile into
a staff-only `compare-batch` request. Each request reads the current course
index once. It applies thresholds and prompt budgets separately and generates
each matched answer independently. Embedding time, lookup time and host CPU describe the
same shared work in each row. Individual wall times are null for those rows.
Set `HARNESS_INDEPENDENT=1` to time every configuration separately. Both modes
use paid services when pointed at an enabled server.
