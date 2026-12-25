# Staff app (`frontend/staff/`)

Staff verify, reply and close threads, and manage what the assistant reads. The board comes from [`../shared/board/`](../shared/README.md) with `isStaff`.

| Route | Screen |
|---|---|
| `/login` | Password, or a netid in development |
| `/questions` | The board, with the number of open reviews |
| `/questions/new`, `/questions/:id` | The composer, and a thread with *Verify*, *Close* and *Ask the assistant* |
| `/categories` | Topics |
| `/resources` | Resources and their sync state |
| `/rag-settings` | The assistant: settings and profiles |

- `src/App.tsx`: routes and tabs. `PerCourse` starts a page again when the course changes
- `src/api.ts`: the API client, with the `staff` surface
- `src/pages/TopicsPage.tsx`
- `src/pages/ResourcesPage.tsx`, `AddResource.tsx`: loads every 3 s while a sync runs
- `src/pages/AssistantPage.tsx`, `NewProfile.tsx`: a bar appears while there are unsaved changes

The app shows staff controls to everybody who signs in. The backend refuses the requests of students.

```bash
npm run dev      # http://localhost:5174, needs the backend on port 8000
npm run build    # checks the types and writes dist/, which Nginx serves at /staff/
```
