# Admin app (`frontend/admin/`)

Admins create courses, import rosters and staff, and change the access of a person.

| Route | Screen |
|---|---|
| `/login` | Password |
| `/courses` | Courses |
| `/courses/:courseId/roster` | Students and staff of a course, with CSV upload |
| `/users` | People |
| `/users/:userId` | The courses of one person |

- `src/App.tsx`: routes and tabs
- `src/api.ts`: the API client
- `src/types.ts`: the API types of the admin endpoints
- `src/Filter.tsx`: the search field above a list
- `src/pages/`: one file for each route

A student who comes off the roster keeps the access that they already have. Remove it on the page of the person. Example CSV files are in `sample_rosters/`.

```bash
npm run dev      # http://localhost:5175, needs the backend on port 8000
npm run build    # checks the types and writes dist/, which Nginx serves at /admin/
```
