# Setup guide

## What to install

1. Node.js 22 LTS. Check it with `node --version`.
2. Docker Desktop. Give it at least 4 GB of memory.
3. Git 2.40 or later.
4. An editor. The staff use VS Code, but any editor is fine.

## Get the code

Each group gets its own private repository on GitHub in week 3. Accept the invitation within 7 days,
because it expires after that. Then clone the repository with SSH.

## First run

```bash
cp .env.example .env
npm ci
docker compose up -d
npm run dev
```

The app is at `http://localhost:5180`.

## Windows

Use WSL 2, and keep the repository inside the Linux file system, for example in `~/code`. File
watching is slow and often fails for a repository under `/mnt/c`.

## Port 5432 is already in use

Another PostgreSQL server runs on your computer. Stop it, or set `POSTGRES_PORT=5433` in `.env`.
