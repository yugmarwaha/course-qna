# Student app (`frontend/student/`)

Students ask, read and reply. All screens come from [`../shared/board/`](../shared/README.md).

| Route | Screen |
|---|---|
| `/login` | Password, or a netid in development |
| `/questions` | The board, with the composer beside it |
| `/questions/new` | The composer |
| `/questions/:id` | A thread |

- `src/App.tsx`: routes and the frame
- `src/api.ts`: the API client, with the `student` surface
- `src/main.tsx`: font, styles and theme

A link with `?course=3` opens that course. The assistant's citations of older threads use it.

```bash
npm run dev      # http://localhost:5173, needs the backend on port 8000
npm run build    # checks the types and writes dist/, which Nginx serves at /student/
```
