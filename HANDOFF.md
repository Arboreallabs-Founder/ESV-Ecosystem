# Session handoff — 28 Sep 2026

> **Start here:** everything below is done, pushed, and applied to the live database. There is no
> half-finished work to pick up. The next piece of work is **punch in/out**, and it is blocked on
> two answers from the user — see §4.

Context for a fresh Claude Code session in `C:\dev\ESV-Ecosystem-current`.
Read [CLAUDE.md](CLAUDE.md) and [docs/FUNCTIONALITY.md](docs/FUNCTIONALITY.md) for the app itself —
this file only covers what those don't: environment state, work in flight, and open decisions.

**This file is untracked. Delete it once the handoff has landed.**

---

## 1. Environment — read this first

| Path | Status |
|---|---|
| `C:\dev\ESV-Ecosystem-current` | **The live repo.** Fresh clone, `npm install` done, `.env.local` present, build verified. |
| `D:\Git Repos\ESV\ESV-Ecosystem` | Old location. Complete and pushed, but **D: drops out mid-command** — builds fail with `mkdir 'D:\Git Repos'` / `lib.dom.d.ts not found`. Don't work here. |
| `C:\dev\ESV-Ecosystem` | **Stale snapshot — 31 Aug, HEAD from 23 July.** No notifications migration, none of Sept. Opening it loses ~8 weeks. Safe to delete. |

Two things I could not do, so don't burn calls rediscovering them:

- **`supabase db push` needs an interactive `supabase login`.** No DDL from a non-interactive
  session. Data-only changes still work through PostgREST with `SUPABASE_SERVICE_ROLE_KEY` from
  `.env.local` — that's how the HR policies and the 2026 holidays were seeded.
- **The Vercel MCP connector cannot see this project.** It's authorised to a personal team holding
  `esverse` / `es-verse-new` / `healthapp`; Ecosystem deploys from `Arboreallabs-Founder/ESV-Ecosystem`
  under a different account. Deploys must be checked on Vercel directly. Never infer a successful
  deploy from a successful `git push`.

## 2. Git state

`main` is at **`db958ef`**, pushed and verified against origin (0 ahead, 0 behind), clean tree.

> Verify, don't assume. `git log --oneline origin/main..HEAD` printing a commit means that commit
> is **un**pushed — an easy line to misread as "all clear". It happened in this session: `db958ef`
> was reported as pushed twice while it was still sitting locally. `git log --oneline -1 origin/main`
> is the unambiguous check.

```
db958ef  Sub-tasks on personal to-dos, and a daily plan that fills the list
7b92677  Move the holidays migration off a colliding timestamp, and document both
5ca9479  Stop charging Sundays and holidays as leave
b06dfed  A real notification system  ← someone else's, landed mid-session
```

> **Another developer pushes to this repo.** `b06dfed` arrived while work was in progress and
> forced a rebase. Always `git fetch` before assuming you're up to date.

### Migrations — all applied ✅

`20261002000000_todo_subtasks_and_day_plans.sql` was pushed by the user and **verified against the
live database**: `day_plans` exists, `personal_todos.parent_id` and `.plan_date` exist, and the
depth-cap trigger was exercised end to end (test rows created and deleted, none left behind):

```
1. parent insert              OK
2. child insert (depth 1)     OK
3. grandchild (depth 2)       BLOCKED -> "Sub-tasks can only go one level deep."
4. parent-with-kids -> child  BLOCKED -> same
```

Code and schema are therefore in sync. **Nothing is outstanding.**

**Still untested — worth a human minute in the browser:** the `day_plans` RLS under a *real*
authenticated session. The service-role key bypasses RLS, so the recursion risk that
`todo_parent_is_shared()` exists to prevent could not be exercised from here. If a founder opens
`/tasks/update` and the Daily reports section renders without a `infinite recursion detected in
policy` error, it is fine. Also worth eyeballing: the Weekly Update nesting and WhatsApp copy with
a parent that actually has sub-tasks.

**Ordering rule, learned the hard way this session:** migration first, then push the code. Earlier I
pushed policy *data* to the live DB while the renderer that made it readable sat uncommitted on my
machine — production fell back to dumping raw `##` and `**` on screen, and the user saw it.

## 3. What was built (3 chunks, this session)

### a. HR policy import + reader — `6fc36ab`
Two signed PDFs (Attendance & Working Hours, Leave) imported as `hr_policies` rows, transcribed
not rewritten. `src/lib/policy-doc.ts` parses a **closed Markdown subset** (`##`/`###`/`####`,
lists with one nesting level, pipe tables, `>` callouts, `**bold**`); anything unrecognised falls
through as a paragraph so older policies render unchanged. Cards open a reader overlay with a
sticky contents rail and scroll-spy.

### b. Holidays + working-day arithmetic — `5ca9479`, `7b92677`
**Fixed a live bug:** `requestDays()` counted calendar days inclusive, so a Fri→Mon leave was
charged 4 days including the Sunday, and a leave spanning Diwali was charged for Diwali — feeding
the attendance statement and then a salary deduction.

`src/lib/working-days.ts` is now the single place deciding whether a date costs leave: Sunday is
off, **Saturday is not** (Attendance policy §4), holidays are rows in `holidays`. Verified against
12 cases including month/year boundaries. The leave form now shows the cost before you submit.

### c. Sub-tasks + daily plans — `db958ef` (migration applied & verified)
- `personal_todos.parent_id`, capped at **one level by trigger** (`SECURITY DEFINER`, so RLS can't
  hide a parent and defeat the cap).
- Timestamps are *surfaced, not invented* — `done_at`/`created_at` already existed.
- `day_plans` table + `plan_date`: morning plan / evening wrap, lines become real to-dos.
- Nested sub-tasks with times render in the Weekly Update and its WhatsApp copy.

**Visibility model — don't break this.** Personal to-dos are private; assigning a work week is the
opt-in that publishes to the weekly update. Day plans deliberately differ: the user chose
founders/admins read every daily report, because submitting a report *is* sending it. The
lead-read policy widened only far enough to cover a report's own items and their sub-tasks.
Anything with no work week and no plan date stays private. The modal says so where the writing
happens. `todo_parent_is_shared()` exists because an RLS policy on `personal_todos` that selects
from `personal_todos` aborts with infinite recursion.

## 4. Open decisions — blocked on the user

**Salary Box runs in parallel until its subscription lapses; Ecosystem is the destination.**

1. **Punch in/out** — the agreed next build, but needs:
   - the **Salary Box subscription end date** (drives the deadline; needs ~1 month of overlap, and
     punches can't be back-filled the way balances can)
   - **who can see punch photos** — the policy requires a live workstation photo from remote staff.
     Recommendation: founder/admin/hr only, private bucket, never on a team-wide screen.
   Design sketch: `attendance_punches` + geofence on `hr_clock_settings`, punch button on the
   existing `HrClockWidget`, deriving `late_login` / `no_punch_out` / `half_day` into the monthly
   statement as `source='auto'` lines.
2. **Leave ledger** — deferred until after cutover (balances can be imported as opening rows).
   Current `leave_balances` is a single `entitled − used` number and cannot express the policy's
   pro-rata monthly accrual, 1st–15th join cutoff, or 90-day EL carry-forward.
3. **Frappe HRMS was evaluated and rejected** — GPL-3, requires all of ERPNext, and duplicates what
   Ecosystem already has. Two ideas were borrowed: holidays as data (done) and a leave ledger.

## 5. Flagged for HR — not bugs, don't "fix" in code

The imported policies contradict themselves. Carried over verbatim on purpose — a policy is the
company's word, and an import is not the place to edit it.

- Attendance §4 and §4.4 say **9 hours/day**; §4.1 says **8 excluding breaks**.
- Attendance reuses **4.1/4.2** for two different clause pairs.
- Leave tabulates **10** festival holidays, says **12** in prose, lists **15**. The 15 are seeded.
- Leave's last 2026 row had "Friday" in the occasion column; seeded as **Christmas** (25-12-2026).
  This is the one place I made a judgement call about their text — worth confirming.

## 6. Conventions worth knowing

- Pages fill the screen. **Never** `max-width` on a page container; add grid columns instead. Only
  overlays and fixed artifacts cap. (Raised three times in this repo.)
- Every migration gets a `docs/MIGRATIONS.md` entry explaining *why*, not what.
- **Same-day migrations need distinct timestamps.** `20260930000000_holidays.sql` collided with
  another dev's `20260930000000_notifications.sql`; the CLI ledger keys on that prefix, so a fresh
  environment would apply one and silently skip the other. Mine was renamed to `20261001000000`.
- Don't commit `.claude/settings.local.json`, `supabase/.temp/cli-latest`, or `package-lock.json`
  churn — all appear dirty and are not part of any change here.
