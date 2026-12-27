# JaJaSite local inline editor (V7.1 + V7.2)

The editor runs inside the existing Astro site. Public pages keep their current components and Ocean Wanderer styles. No CMS, external database, hosted login provider, or frontend framework is required.

## First-time setup

From `D:\JaJaProject2026\JaJaSite`, using Node 24+:

```powershell
pnpm editor:setup
pnpm dev --host 127.0.0.1
```

Choose your own password of at least 12 characters. Setup hides input and stores a salted scrypt hash in `.jaja-editor/config.json`, which is ignored by Git and blocked by the dev server. No administrator password is supplied with this implementation. An optional `JAJASITE_ADMIN_PASSWORD` environment variable can be used instead (minimum 12 characters); keep it server-side.

If Astro was already running before installation or password/environment changes, stop that instance yourself with `pnpm exec astro dev stop`, then start it again. Astro may otherwise report that a dev server is already running. Backend module changes require a full process restart, not just a browser refresh.

Open `http://127.0.0.1:4321/JaJaSite/?edit=1` (use the port printed by Astro), sign in, and enter Edit Mode. The login screen is available only when explicitly requested with `?edit=1`. Ordinary logged-out pages contain no editor controls. Log out using the editor toolbar. Sessions expire after eight hours or when the development server restarts; content files do not depend on the session.

## Everyday workflow

1. Browse the real Home, About, Projects, or project-detail pages.
2. Click a pencil or **Page content**. The side panel keeps the page visible as a preview.
3. Make changes. The toolbar indicates **Unsaved changes**.
4. Click **Save Changes** to validate and persist to files, then refresh the page.
5. **Cancel** discards the page draft. **Preview** is available after saving/canceling and hides editing marks while retaining the signed-in toolbar.

Unsaved navigation triggers a warning. A recoverable per-page draft is also stored in the browser tab's session storage; this is only a recovery aid. The actual save target is always the content files. Stale file revisions are rejected instead of overwriting newer manual or editor changes. Close one panel before clicking a page element that it covers.

## Page capabilities

| Page | Editable content |
| --- | --- |
| Home / Hero | Eyebrow, headline, name, description, portrait/caption/alt text, focal point, buttons, and Default/Image/Color background |
| Home / Spotlight | Section copy; add, duplicate, delete, hide, and reorder slides; project reference/internal route; headline, subtitle, category, focus; project gallery, image, existing local video, or YouTube source |
| Home / Timeline | Heading; dates, titles, details, predefined icons; add, duplicate, hide, delete, and reorder entries |
| Home / Featured | Ordered existing project references, visibility, title/summary/image overrides; add/remove projects |
| Project | Metadata, category/tags, cover and hero video, homepage flags, draft/archive; sections and blocks |
| About | Page title and the same section/block editor; existing footer profile links are preserved |
| Any page while signed in | Create Project and project navigator |

The public Spotlight retains manual project navigation, muted inline playback, V6.3 hover fade, contained video, offscreen/hidden-tab pauses, and reduced-motion handling. During Edit Mode its text stays visible to make the pencils usable; use Preview to inspect the public hover behavior.

Spotlight text edits update in place, preserving the selected slide and live media playback state. Media changes or slide reordering rebuild the preview while retaining the selected slide by its stable ID; hiding or deleting that slide selects the nearest remaining position.

Only previous/next arrow navigation **to a video** starts the thumbnail-and-caption countdown. **Video caption duration after arrow navigation (seconds)** defaults to 3 and accepts 0–60 (`spotlight.captionDelay`). Captions then fade for 350 ms before muted video playback begins, even if the pointer stays over the clicked arrow. Reduced motion removes the fade and preserves manual playback. Hidden tabs and offscreen Spotlight pause the countdown; Play can skip the wait. Reentering an arrow or leaving the banner after the countdown restores normal hover behavior. Initial display, images, and progress-dot selection use the existing hover behavior immediately: hovering over the media/tool bar hides captions, and hovering over the arrows brings them back. Text edits do not restart the countdown; changing the duration only restarts an already pending video introduction.

**Thumbnail hold after captions fade (seconds)** adds a separate wait after that fade, before playback (default 1, accepts 0–60, optional `spotlight.thumbnailDelay`). The full sequence is captions + thumbnail → caption fade → unobstructed thumbnail hold → muted video. Set 0 to skip the additional hold. Local video uses `preload="auto"` with native autoplay disabled, and YouTube initializes its player with `autoplay=0` during the intro; neither is played until both waits finish. Browser/YouTube buffering is best effort and may add further startup time. The hold pauses offscreen/in hidden tabs and is cancelled when navigating to another slide. Play skips the remaining wait. This affects only arrow-selected videos, including YouTube, and does not change image hover behavior or Project detail videos.

During the caption wait, moving a mouse into the media, bottom toolbar, or media-icon area skips the remaining caption time and starts the fade immediately, followed by the full configured thumbnail hold. Hovering the previous/next arrows does not skip it. Repeated pointer movement during the fade/hold does not restart either timer. Touch, Edit Mode, and keyboard focus within caption content do not trigger this shortcut; use Preview to test it.

When captions fade out, a compact project title appears beside Explore Project; **Toolbar project title** overrides the linked project's title. The small image/video icon above the arrows identifies the active media. It does not open a separate player. Edit Mode keeps captions visible for editing; use Preview for the public timing and fade.

Video and YouTube slides offer **Video thumbnail URL / local path**, **Choose video thumbnail**, and **Upload video thumbnail**. The optional slide `poster` field is displayed until playback starts, falling back to the project cover when empty. Existing autoplay is unchanged. Optional `toolbarTitle` controls only the compact toolbar text.

YouTube slides also offer **Default YouTube playback speed** (0.25×, 0.5×, 0.75×, 1×, 1.25×, 1.5×, 1.75×, 2×). Optional per-slide `playbackRate` defaults to 1. The IFrame API applies the preference before playback and reapplies it on playlist/video transitions. If the current video does not advertise the requested speed, playback falls back to 1×. Thumbnail timing, caption duration, and local videos are unaffected.

Project videos support the same speed choices independently. In **Page Settings**, use **Project hero YouTube playback speed** for the top video (optional Markdown frontmatter `youtubePlaybackRate`, default 1). For an article's **YouTube** content block, use **Default YouTube playback speed** (optional block `playbackRate`, default 1). Each video retains its own setting after Save/reload. Project players keep their normal controls and manual playback, without autoplay. The API reapplies preferences on playlist transitions and falls back to 1× for unsupported rates. Legacy Markdown remains intact; editable YouTube blocks expose their speed control when added or migrated through the editor.

After an editor backend update, stop the existing dev server with Ctrl+C and run `pnpm run dev` again; refreshing a tab alone can leave the old Node storage module running. Save checks the backend's playback-speed capability and verifies returned speeds before clearing the recovery draft. Missing support or failed verification leaves changes unsaved with a persistent error. Successful saves show **Saved to content files.** without forcing a page reload. If a restart is needed, keep the browser tab open, restart the server, reload, sign in, and choose **Restore the unsaved draft** if prompted. Do not use Cancel to discard a draft you want to keep.

## Sections and blocks

**Image / Image + Text columns:** Open the block and choose **Images per row** or **Image + Text items per row**, from 1–4. Each numbered item has its own image source/picker/upload, alt text, caption and focal point; Image + Text adds an independent Markdown text editor to each item. The existing layout, image/text ratio, aspect, size and alignment controls apply to the whole block and its items. For many text-heavy items, Image Above/Below Text can provide more room. Desktop uses the selected number of columns; 3–4 columns become 2 on tablets and all become 1 on phones.

Legacy single-image blocks keep their root `src`, `alt`, `caption`, `text` and focal fields as item 1. Optional `columns` selects 1–4; optional `additionalMedia` stores up to three independent items (items 2–4). Reducing the count hides those items without deleting their data. Returning to a larger count restores them. Existing single-item rendering stays unchanged. The shared renderer is used for editor preview and published Project/About content. Restart `pnpm run dev` once to load the updated backend validation before saving multi-column blocks.

**Flagship Project (V8):** In a project's **Page Settings**, check or uncheck **Flagship Project**, then Save Changes. This writes optional boolean `flagship` to that project's Markdown frontmatter (omitted means false). Any number of projects can be Flagships. On `/projects/` only, each category shows its Flagships first, ordered by the existing project `order`, as full-width horizontal cards with the image on the left and a subdued ★ FLAGSHIP PROJECT badge. Cards stack vertically on phones. Other cards keep their three-column grid. Homepage Featured selection/order, project detail pages, author/tag archives, category membership, and article bodies are independent. No projects are promoted automatically. Restart `pnpm run dev` after installing this backend update; the editor checks server support before saving so old servers cannot silently drop the flag.

**Redmark:** In the same Project Settings, check **Redmark** to tint only that project's card on `/projects/`. Uncheck and save to restore its ordinary color. Markdown stores optional boolean `redmark` (default false). Redmark does not affect category, ordering, homepage Featured, author/tag cards, or project detail colors. A Flagship + Redmark project keeps its large layout with the Redmark palette.

Use **Shared Redmark color (all Projects cards)** or its hex field to choose the unified color, then press the ordinary **Save Changes** button. Default is pale red `#fbe8e8`; **Restore default Redmark color** resets the draft to it. The single canonical global value lives at `projectAppearance.redmarkColor` in `src/data/home.json`, while project flags remain in Markdown. Shared color and project edits save in the same transaction, with revision checks protecting concurrent edits. Text contrast adapts for dark color choices. Existing backend processes must be restarted once to enable these fields.

Sections have stable IDs, titles, visibility, and ordered blocks. Rename, add above/below, duplicate, hide/show, delete, and move up/down using contextual controls. Drag handles are provided in the side panel; the labeled Up/Down buttons are the keyboard alternative. Section numbering comes from the existing CSS counters and follows visible order.

Block types:

- Paragraph/rich text: formatting buttons plus safe Markdown for bold, italic, links, headings, lists and line breaks.
- Heading (levels 3–6; section titles supply level 2).
- Bulleted or numbered list.
- Image with alt text, caption, alignment, size, natural/square/video/portrait frame, and focal point.
- YouTube video or playlist with optional caption.
- Two- or three-column image gallery.
- Image + Text, above/below or either side, with 30/70, 40/60, 50/50, 60/40 or 70/30 column presets.
- Divider.
- Code block with escaped text and a language label.

Image/text columns and galleries stack on mobile. Layout choices are named presets, not user-supplied CSS. Blocks can be inserted before/after, edited, duplicated, deleted and reordered. Delete operations ask for confirmation and affect only the draft until saved.

Rich text intentionally supports a compact Markdown dialect, not arbitrary HTML, tables, nested list tooling, or pasted iframe code. It is not a full word processor. Existing project Markdown stays on the original Astro renderer until the first explicit section save. The current 17 projects' text and the FAST-LIVO2 architecture image are retained by the import routine; each original Markdown body is also preserved for recovery.

## Media

In the Hero editor, **Hero background → Background type** offers **Default**, **Image**, and **Color**. Default always uses the original CSS gradient; no custom image or color can overwrite that preset. Image uses the same URL, existing-media picker and upload flow as other images. A light overlay keeps the existing dark text readable. Empty/unavailable background images fall back to Default. Color uses a color picker. **Restore Default background** removes the custom presentation, and all changes still require Save Changes. Existing sites without the optional `hero.background` field automatically use Default.

Image mode additionally offers **Background image opacity** and **White overlay strength**, each from 0–100%, with live percentage readouts and preview. To avoid a washed-out image, use 100% image opacity and reduce the overlay; **Show original image colors** sets 100% / 0%. Saved settings persist on reload. Existing image backgrounds without these fields retain their prior appearance. Default and Color ignore both image controls; text and the portrait never inherit their opacity.

**Choose existing image/media** lists local public assets and original project cover URLs. **Upload image** accepts PNG, JPEG, GIF and WebP up to 8 MB. The server checks MIME type, file signature and byte limit, generates a filename, and writes to `public/uploads/`. Uploaded SVG/HTML and new video uploads are not accepted. Existing trusted local SVG images and MP4/WebM videos can be selected. Videos must actually exist under `public/`.

For a Spotlight image link, choose **Media type → Image**, then paste a public HTTPS image URL into **Image URL / local path**. A thumbnail and loading/error feedback appear in the editor. The original URL is saved without downloading the image. You can paste public Google Drive `/file/d/FILE_ID/view` or `open?id=FILE_ID` sharing links directly. Image previews, covers, cards, galleries, Hero and Spotlight resolve them to thumbnail URLs when rendering; stored URLs and report/resource links remain unchanged. The Drive file must still be publicly accessible.

Uploads are stored when uploaded, while the content reference remains a draft until Save. Cancel can therefore leave an unused upload; it does not remove shared media. No automatic asset deletion is performed. Review unused files manually before deleting them.

YouTube accepts HTTPS watch, youtu.be, embed, Shorts and playlist URLs. IDs are validated and rendered as responsive privacy-enhanced embeds. A YouTube URL is never put in an MP4 source. Sound requires an explicit interaction; browser autoplay remains subject to browser and YouTube restrictions. Invalid/blocked media retains the available project image/poster and playback controls. Existing project report/resource links and galleries remain intact.

## Canonical content and migration

| File | Ownership |
| --- | --- |
| `src/data/home.json` | Hero, Spotlight copy/ordered slide references, timeline, Featured references and display overrides |
| `src/content/posts/<slug>.md` frontmatter | Existing project metadata plus optional `editorSections` |
| `src/data/about.md` frontmatter | Optional `editorTitle` and `editorSections` |
| Existing Markdown bodies | Active until first section save; retained as original source afterward |
| `public/uploads/` | Uploaded image assets referenced from content |
| `.jaja-editor/backups/` | Private local recovery copies, ignored by Git |

No project article is rewritten automatically merely by opening Edit Mode. On the first explicit section save, the editor adds validated `editorSections` to that same Markdown file and preserves its original body. Thereafter, the structured sections are canonical for the article, feeds, excerpts and reading time. Editing the archived body alone will not change a migrated article; edit `editorSections` through the UI instead. Original unknown frontmatter fields, project resources, reports, dates and galleries are preserved.

Saved frontmatter uses JSON object syntax between the existing `---` delimiters. JSON is valid YAML frontmatter and preserves empty strings/booleans consistently across the editor and Astro parsers.

`home.featured.projects` is the canonical homepage selection and ordering. It references existing project IDs and stores only optional display overrides. Original `featured` / `featuredOrder` frontmatter is retained for historical compatibility; editing a project's Featured toggle updates the homepage reference list. The initial three selections/order are unchanged. Existing import-audit scripts still assume those initial 17 projects and three Featured entries and are not general-purpose checks after you intentionally add projects or change the selection.

## Create, publish and archive projects

**Create Project** asks for a unique lowercase hyphenated slug, title, category, summary, technologies, cover and visibility. Slugs are stable and cannot be renamed through the UI. Duplicate/reserved paths are rejected. New projects open in Edit Mode; draft routes exist locally but are excluded from the static build.

Add sections/blocks, turn off **Draft / hidden from public build**, and Save to include the project in Projects and its category on the next build. This publishes to local content only; it does not push or deploy. **Archive project** confirms and sets draft status, preserving its file. Permanent project deletion is deliberately not exposed.

## Saving, backups and recovery

Writes require an authenticated loopback session, same-origin requests and a CSRF token. Validation runs before writes. Each save backs up the old files to `.jaja-editor/backups/<timestamp>-<id>/` and replaces each target atomically. Multi-file saves are serialized and roll back on ordinary write errors. A power failure between multiple file renames is not a filesystem-wide transaction; use the backup manifest to recover that save if necessary.

To recover, stop editing, inspect a backup folder's `manifest.json`, and copy the matching `src/...` files back to the same paths under this repository. For an unmigrated article view, restore the complete earlier Markdown file rather than deleting blocks blindly. Backups and credentials must not be committed or deployed.

The API permits only known document targets and generated upload filenames, rejects traversal/symlink targets, rate-limits login attempts, uses an HttpOnly SameSite cookie, and blocks remote clients. It is a single-user local development tool, not a hosted editing service. Astro's public static build contains neither the editor loader/UI nor executable write/upload endpoints. Do not expose the development server through a tunnel as an administration service.

## Implementation map

- `scripts/editor/server.mjs`: dev-only Vite middleware, local authentication/session, Origin/CSRF checks and endpoints.
- `scripts/editor/storage.mjs`: existing-content import, validation, revisions, backups, atomic writes, project creation and uploads.
- `scripts/editor/setup.mjs`: local password setup.
- `src/editor/model.mjs`: shared content validation, URL/YouTube handling, safe rich-text/block renderer and presets.
- `src/editor/client.ts` and `editor.css`: shared pencil buttons, toolbar, section/block forms, insert menu, layout/media pickers, sorting and preview.
- `src/components/editor/ContentSections.astro`: shared static Section/Block presentation.
- `src/styles/content-blocks.css`: content layout presets only.

## Checks

```powershell
pnpm test:editor
pnpm exec tsc --noEmit
pnpm build
python scripts/verify_portfolio.py
python scripts/verify_project_import.py
```

Editor tests use disposable fixtures inside `.astro/editor-tests/`; they do not modify real project files. They cover all original project imports/body retention, stable IDs, saved layouts and order, storage restart, stale revisions, homepage/About changes, creation/archive, upload validation, safe URLs/HTML, login/session/CSRF/Origin, and both Vite base-path middleware variants.

Browser QA performed during implementation: login; Hero text/photo save/reload; NBV section rename/add/reorder plus formatted paragraph and Image + Text layouts; Spotlight source/title/order and navigation; timeline insertion/reorder; About title save; new project creation/content/public-listing inclusion; logged-out removal of pencils/toolbars/borders. Temporary content is restored after verification. Remaining browser-specific limits are listed in the implementation report.
