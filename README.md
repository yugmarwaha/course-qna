# QnA

A question board for courses. Students ask. An assistant answers from the course's own material and shows
its sources. Staff verify the answers.

![A student reads an answer from the course assistant](docs/ui/student-thread.png)

## What it does

**Students** see questions that were already asked while they type a new one. New answers appear without a reload.

![The composer shows a question that was already asked](docs/ui/student-ask.png)

**Staff** see what still needs an answer, and verify, reply or close.

![Staff review a thread in the dark theme](docs/ui/staff-review-dark.png)

**The assistant** reads only the resources that staff add: web pages, repositories and verified answers.
If they do not contain the answer, it stays silent and the question waits for a person.

![Assistant settings](docs/ui/staff-assistant.png)

**Admins** create courses, and import students and staff from CSV files.

![The roster of a course](docs/ui/admin-roster.png)

Everything also works on a phone.

<p>
  <img src="docs/ui/phone-board.png" width="270" alt="The board on a phone" />
  <img src="docs/ui/phone-thread.png" width="270" alt="A thread on a phone" />
</p>

## Run it

You need Docker, Node.js 20+ and Python 3.10+.

```bash
cp .env.template .env                                   # then set the passwords in it
npm install && npm run install:all && npm run build     # the three apps
docker compose up -d
docker compose run --rm backend alembic upgrade head
```

| | |
|---|---|
| Student | http://localhost:8080/student/ |
| Staff | http://localhost:8080/staff/ |
| Admin | http://localhost:8080/admin/ (`ADMIN_USERNAME` and `ADMIN_PASSWORD` from `.env`) |
| API docs | http://localhost:8000/api/docs |

For two demo courses:

```bash
bash scripts/setup_venv.sh && source .venv/bin/activate
python scripts/seed_demo.py
```

Without JWT keys in `.env`, a backend restart signs everybody out. `python backend/scripts/generate_keys.py`
makes a pair.

### Turn on the assistant

1. Create a key at <https://platform.openai.com/api-keys>, and set a monthly spend limit.
2. Set `OPENAI_API_KEY` in `.env`, then run `docker compose up -d`. A `restart` does not read `.env` again.
3. In the staff app, create a profile in **Assistant**. Add a resource in **Resources** and sync it.
4. In **Assistant**, choose the profile and turn the assistant on.

The synced material and the questions go to OpenAI. Everything else stays on your machine.

## Develop

```bash
npm run dev                                 # the apps on ports 5173, 5174 and 5175
python scripts/check.py                     # unit tests and all three builds in parallel
python scripts/check.py --serial            # same checks on a smaller machine
python -m pytest tests/unit                 # unit tests only
python -m pytest tests/integration/ -q      # needs the stack; with a key it costs a few cents
```

| Folder | Content |
|---|---|
| `backend/` | FastAPI, SQLAlchemy, MySQL, Redis, ChromaDB |
| `frontend/` | Three React apps, and the interface that they share in `frontend/shared/` |
| `eval/` | Measures chunking, models and thresholds |
| `docs/` | [Assistant design](docs/design-rag.md) and [interface design](docs/plans/ui-redesign.md) |
| `tests/`, `scripts/`, `nginx/` | Tests, setup and seed scripts, reverse proxy |

`docker-compose.prod.yml` runs everything on one server.
