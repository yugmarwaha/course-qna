# UI redesign

## Problem

The three apps look generated: a cream page, gradient heroes, a handwritten accent font, a card
around every item, pills for every value and a row of icon steps. The decoration hides the content.
Reading a thread also means leaving the list, and a reader must reload the page to see new posts.

## Technical plan

Start again from the job of each person.

- **A student** wants an answer now, from the board or from the AI.
- **Staff** want to find what still needs a verified answer, check it and move to the next one.
- **An admin** sets up a course once and then rarely returns.

### Principles

1. **The words are the interface.** Type, spacing and hairlines make the hierarchy. No card around
   list items, no gradients, no decorative icons, no hero.
2. **Color has a meaning.** Green means verified. Amber means "needs a person". Red means a failure or a
   deletion. Everything else is ink on paper. The primary button is ink.
3. **Never lose your place.** The board and the thread are side by side on a wide screen. On a phone,
   the thread replaces the list.
4. **The page stays true.** An open board and an open thread show new posts without a reload.
5. **Motion explains.** It shows where something came from or that a state changed. It lasts less than
   300 ms, starts fast (ease-out), uses only `transform` and `opacity`, and stops for
   `prefers-reduced-motion`. Actions that people repeat all day, such as opening the next thread, have none.

### The one memorable thing: the seal

The mark is a Q whose tail is a check: a question that got its answer. The same check draws itself when
staff verify an answer. Nothing else in the interface asks for attention.

### Type

Mona Sans (SIL Open Font License), with its width axis. Titles use a slightly wide cut, and body text the
normal one. The apps serve the font themselves, so no request goes to Google. Code uses the system
monospace font.

### Screens

| App | Route | Screen |
|---|---|---|
| student, staff | `/questions` | The board: search, state filter, topic filter, list. Right side: the composer (student) or the review count (staff) |
| student, staff | `/questions/new` | The composer in the right side. It shows questions that were already asked while the title is typed |
| student, staff | `/questions/:id` | The thread in the right side |
| staff | `/categories` | Topics |
| staff | `/resources` | Resources, their sync state, and a dialog to add one |
| staff | `/rag-settings` | Assistant: on or off, active profile, model, threshold, prompt, profiles |
| admin | `/courses`, `/courses/:id/roster` | Courses, and the students and staff of one |
| admin | `/users`, `/users/:id` | People, and the course access of one |
| all | `/login` | Sign in |

The routes and the permissions do not change. The API gets one new field, `ai_answering` (Live updates).

### Keyboard

`/` searches, `C` starts a question, `J` and `K` open the next and previous question, `⌘ Return` or
`Ctrl Enter` sends. The letter keys do nothing while the focus is in a field or a dialog is open.

## Detailed implementation

### Shared code

The apps used to copy each file three times. They now share `frontend/shared/`:

| File | Content |
|---|---|
| `styles.css`, `tailwind.preset.ts` | Color tokens for light and dark, type, motion |
| `vite.base.ts` | One Vite configuration, with the port and the path of each app as input |
| `lib/api.ts` | `createApi(surface)`. A 401 on a signed-in request ends the session and opens the login page |
| `lib/useLive.ts` | Loads data again every 15 s while the tab is visible, and when it gets the focus |
| `lib/useLoad.ts`, `lib/useShortcuts.ts` | The data of one page, and the single-key shortcuts |
| `lib/course.tsx`, `lib/theme.ts`, `lib/types.ts`, `lib/utils.ts` | Course choice, theme (system, light, dark), API types, formats |
| `ui/` | Button, fields, dialog, menu, segmented control, switch, seal, toast, text renderer, shell, login |
| `board/` | Board, list, thread and composer. `isStaff` switches the staff actions on |

`frontend/shared/` has no `node_modules`. Vite and TypeScript resolve its packages from the app that is
built. Each app keeps its own `package.json`, build and URL.

### Live updates

- The thread loads again every 15 s while the tab is visible, and at once when the tab gets the focus.
- The API says when the assistant works on a question (`ai_answering`). The thread then loads every 2 s and
  says so, for every reader. It stops when the task ends.
- Responses can arrive in the wrong order. The page shows a response only if no newer request has already
  answered, and a change by the reader makes every earlier request old.
- A background load that fails keeps the content and shows no error.

### Post text

Posts are plain text in the database. The page renders a small, safe part of Markdown: paragraphs, lists,
bold, inline code and code blocks. It builds React elements and never inserts HTML.

### Board filters

The page loads the questions of the course once and filters by state in the browser: *All*, *Needs answer*
(open, no verified answer) and *Closed*. Search and topic stay on the server.

## Alternatives

- **Restyle the old components.** Rejected: the layout is the problem, not only the colors.
- **A component library** (Radix, shadcn). Rejected: the apps need about ten small controls. The native
  `dialog` element already handles focus and Escape.
- **A motion library.** Rejected: CSS covers every effect in this plan.
- **WebSockets or server-sent events for live updates.** Rejected for now: polling needs no new server
  state. The cost is up to 15 s of delay and one small request per open tab every 15 s.
- **Inter or a system font.** Rejected: Inter is the default look, and the system font differs per device.

## Known limits

- The board loads every question of a course. This is slow above a few thousand questions. The API needs
  pages first.
- Two people who edit the same settings at once still overwrite each other.
- On a phone, a student sees the list first, so asking takes one more tap.
