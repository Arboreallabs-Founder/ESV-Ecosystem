# The public website, edited from Ecosystem

`/admin/website` edits the events, open roles, team stories and press on the public website. The website
is a separate project: `EarlySDE-Hades/ESV-Website`, plain HTML built by Python scripts from JSON files.

## How it works
1. **The website's JSON files are the source of truth**: `tools/events/events.json`,
   `tools/press/press.json`, `tools/careers/openings.json` and `tools/careers/stories.json`. Developers
   can still edit them by hand.
2. **A draft** (`website_drafts`) is one item as it will be, plus how it looked when editing started. If
   the site's copy changes meanwhile, publishing stops and the page asks which version to keep.
3. **The preview** is the live page with the draft drawn into it, in a frame with scripts off. It is
   built here on purpose: the website repo is public, so a preview branch would publish the draft.
   `src/lib/website/render.ts` mirrors the site's templates, for the preview only.
4. **Publishing** makes one commit with the changed JSON and any new photos (resized to WebP). Vercel
   runs `tools/deploy.sh`, which builds every page. If the build fails, the old version stays up.
5. **History** (`website_publishes`) keeps what each publish replaced. Undo is another commit.

| | Draft | Publish, undo |
|---|---|---|
| Founder, admin | everything | yes |
| HR | events, open roles, team stories | no |

## Team photos
**Admin → Users**, on a person's photo: "Use website photo" copies theirs from the website's
`assets/team` folder, matched on name. When no name matches, there is a list to pick from.

## Setup
Set these in Vercel (Ecosystem project) and redeploy:

| Variable | Needed | Value |
|---|---|---|
| `WEBSITE_GITHUB_TOKEN` | to publish | GitHub fine-grained token, only the website repo: **Contents** read and write, **Commit statuses** read |
| `WEBSITE_URL` | no | The site's address. Defaults to `https://esvwebsite.vercel.app`; change it when the domain moves |
| `WEBSITE_GITHUB_REPO`, `WEBSITE_GITHUB_BRANCH` | no | Default `EarlySDE-Hades/ESV-Website`, `main` |

The token belongs to a person and expires. When it does, publishing says so and drafts are unaffected.

## Changing it
- **A template changes on the website** (`tools/events/render.py`, `tools/careers/render.py`,
  `tools/press/render.py`): update `render.ts` to match, and the samples in `tests/fixtures/website`.
- **A new field**: add it to the site's template, then to `content.ts` (type, `problemsWith`) and the form.
- **Fields the forms do not show** (`source`, `review`) are kept when an item is edited. The repo is
  public, so anything in those files can be read by anyone.
