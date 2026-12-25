# Shared interface (`frontend/shared/`)

The design system and the logic that the student, staff and admin apps share. The reasons are in
[`docs/plans/ui-redesign.md`](../../docs/plans/ui-redesign.md).

| Path | Content |
|---|---|
| `styles.css` | Color tokens for light and dark, form fields, every animation |
| `tailwind.preset.ts` | The only colors, sizes and fonts that Tailwind may use |
| `vite.base.ts` | `appConfig()`: base path, port, `/api` proxy (`API_URL` changes the target) |
| `public/` | The favicon |
| `lib/` | API client, live refresh, page data, shortcuts, course choice, theme, types, formats |
| `ui/` | Buttons, fields, dialogs, menus, toast, text renderer, page frame, login |
| `board/` | The board, thread and composer of the student and staff apps |

## Rules

- **No `node_modules` here.** Vite (`dedupe`) and TypeScript (`paths`) take the packages from the app that is
  built. A new package goes into each app that uses it. If it has only one copy of its state, such as React,
  add it to `dedupe` too.
- **Color has a meaning:** `ok` is verified, `wait` needs a person, `bad` is a failure or a deletion.
- **Motion** lasts less than 300 ms, except the seal on the login page. Reduced motion turns it off.
- **Times** from the API are UTC without a zone. Read them with `parseTime()`, never with `new Date()`.
- **Post text** goes through `RichText`, which never inserts HTML. Citations are links only for http and https.

## Live updates

`useLive` loads again every 15 s while the tab is visible, and at once when the reader returns. A thread
loads every 2 s while the API reports `ai_answering`. `useThread` numbers its requests, so a slow old response
never replaces newer content.

## Permissions

The apps only hide controls. The backend decides what each request may do. `createApi('student')` sends
`X-App-Surface: student`, and the backend then treats everybody as a student.
