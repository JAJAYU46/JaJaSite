# V7.1 + V7.2 implementation report

## Audit and architecture

This checkout contained the Astro Casper portfolio and V6.3 Spotlight, but no V7.0 authentication, save API, upload mechanism, or editor implementation was found. The integration therefore adds a local-development Vite middleware layer inside the existing Astro app. It keeps the public build static and reuses the current layouts, cards, navigation, timeline, project collection and Spotlight controller.

No external CMS, database, hosted authentication, frontend framework, or new npm dependency was introduced. The existing `js-yaml` dependency reads old frontmatter; saved frontmatter uses JSON-compatible YAML scalars for reliable empty-string handling.

## Shared editing implementation

The same browser editor supplies pencil buttons, a persistent Save/Cancel toolbar, selected-region highlighting, section and block forms, contextual insertion menus, rich-text formatting, media selection/upload, layout previews, and sortable lists. Home, About and Project pages share validation and rendering utilities.

Implemented section operations: rename, add above/below, duplicate, delete with confirmation, hide/show, move up/down and HTML5 drag sorting. Block operations include insertion before/after, editing, duplication, deletion with confirmation, sorting and layout presets. Nine block types are supported: paragraph/rich text, heading, list, image, YouTube, gallery, image/text, divider and code.

Home editing covers Hero text/portrait/focal point/buttons, Spotlight copy/entries/media/order/visibility/project links, timeline entries/icons/order, and Featured project references/display overrides. About uses the shared section model. Project metadata and create/draft/publish-to-content/archive workflows are included. New-project navigation survives Astro's asynchronous content refresh and full HMR reloads.

## Content and preservation

- Homepage data is now `src/data/home.json`, initialized with the exact existing visible copy, portrait/focal point, initial slide order, timeline and Featured project selection.
- Projects remain in `src/content/posts/*.md`. The optional `editorSections` frontmatter is written only on explicit save. It has stable IDs and ordered visible sections/blocks.
- About remains `src/data/about.md`, with optional `editorTitle` / `editorSections` on save.
- Existing Markdown bodies are retained when structured sections are saved. Unmigrated articles continue using Astro's original Markdown renderer.
- Article bodies, feeds, card excerpts and reading time use the structured data when present, so the retained original body is an archive rather than another active source.
- Homepage Featured selection is canonical in its ordered list of project IDs. Legacy metadata flags remain preserved for historical compatibility.
- Current project articles were not left migrated merely for testing. Original Home/About/NBV files were restored byte-for-byte after UI persistence checks; FAST-LIVO2 and every other original project Markdown file remain unchanged.
- Temporary verification projects and uploads were moved into ignored `.astro/v7-qa/`. The final build contains the original 17 project routes and three Featured cards.

## Files

New files:

- `scripts/editor/server.mjs`
- `scripts/editor/storage.mjs`
- `scripts/editor/setup.mjs`
- `scripts/editor/editor.test.mjs`
- `src/editor/client.ts`
- `src/editor/editor.css`
- `src/editor/model.mjs`
- `src/editor/model.d.mts`
- `src/components/editor/ContentSections.astro`
- `src/styles/content-blocks.css`
- `src/data/home.json`
- `docs/INLINE_EDITOR.md`
- `docs/INLINE_EDITOR_REPORT.md`

Updated files:

- `.gitignore`: private configuration/backups excluded.
- `astro.config.mjs`: dev-only middleware and sensitive-file serving restrictions.
- `package.json`: password-setup and editor-test commands.
- `src/layouts/Layout.astro`: development-only editor loader.
- `src/pages/[...page].astro`: data-driven Home and Spotlight preview cleanup/reinitialization; safer YouTube cleanup during pending player initialization; base-aware local media validation.
- `src/components/EducationTimeline.astro`, `src/data/portfolio.ts`, `src/styles/portfolio.css`: timeline content source and dynamic column count; public styles otherwise retained from V6.3.
- `src/components/FeaturedProjectCard.astro`: category label follows the selected project's existing category.
- `src/layouts/PostLayout.astro`, `src/pages/about.astro`, `src/content.config.ts`: optional shared structured sections.
- `src/pages/[slug].astro`: local access to drafts while keeping static public builds filtered.
- `src/config.ts`: avoid duplicating `/JaJaSite/` in already-prefixed asset paths.
- `src/utils/youtube.ts`: share validated video/playlist parsing, including Shorts.
- `src/utils/feed.ts`, `src/components/PostCard.astro`: structured-content feed/excerpt/reading-time compatibility.
- `README.md`, `docs/PORTFOLIO_MAINTENANCE.md`: entry point and canonical-data guidance.

## Media, saving and security

The media picker lists existing public images/videos and source project covers. Image uploads use generated filenames under `public/uploads/`, with server-side MIME/signature/8 MB validation. Existing local MP4/WebM videos and HTTPS YouTube URLs use their respective native/API players. No media was downloaded, re-encoded, or invented for the portfolio.

Edits remain drafts until Save. The API validates, checks file revisions, creates private backups, and atomically replaces each target file. Multi-file saves are serialized and roll back on ordinary write errors. Cancel does not overwrite content. Unsaved page drafts can be recovered from per-tab session storage, but actual persistence is to files and survives server/browser restarts.

Server-side authentication uses a configured password or a salted local scrypt hash, an HttpOnly SameSite cookie, session expiry and login throttling. All write/upload operations require a local session, same-origin requests and a CSRF token. Paths are restricted to known content targets/generated upload names and reject traversal/symlink targets. The private editor directory is not served by Vite. The production output was checked for editor loader, toolbar, credential and write-API leakage; none was found.

## Validation results

| Check | Result |
| --- | --- |
| `pnpm run build` | Passed; 26 existing HTML pages, including 17 project-detail pages |
| `pnpm exec tsc --noEmit` | Passed |
| `pnpm test:editor` | 8 tests passed |
| `python scripts/verify_portfolio.py` | Passed; 17 cards, 780 internal links/assets, 3 Featured cards |
| `python scripts/verify_project_import.py` | Passed; 17 unique routes, categories 6/6/5, source images/videos/documents retained, unchanged FAST-LIVO2 |
| `git diff --check` | Passed |
| Static output inspection | No editor loader/UI, password implementation, or executable write/upload API |
| Test-content cleanup | Original Home/About/NBV restored; no QA project Markdown files or test uploads left in public content |

The editor test suite exercises all original project imports and body preservation, stable IDs, persistent section/layout changes and order, storage recreation, revision conflicts, homepage/About saves, creation/archive/reserved slugs, optional empty fields, upload type/size/signature checks, shared safe rendering/YouTube parsing, login/cookie/Origin/CSRF/logout, base-stripped Vite requests, and masked password setup/hash storage.

Browser workflows actually tested:

- Login shows real-page pencils and shared toolbar; logout removes pencils, toolbars and editing borders.
- Hero description and existing portrait replacement saved and remained after reload.
- NBV Overview rename, section insertion, formatted paragraph and Image + Text insertion, image-right/image-left switching, 40/60 ratio, reorder, save and reload.
- Spotlight title/source/order changes and navigation after save/reload; NBV retains its real YouTube integration.
- Timeline insertion/reorder and persistence.
- About title save/reload using shared sections.
- Create a project, add content, change draft status, save, and confirm its route/listing inclusion; corrected minimal-field creation opens automatically across HMR reloads.
- Existing-media picker, native file chooser image upload, immediate draft reference and Cancel.
- Desktop editor preview and 390 px viewport: no horizontal page overflow; side panel and toolbar have separate space.

## Limits and first use

- Run `pnpm editor:setup`, choose your own password, restart Astro if it was already running, and open `/JaJaSite/?edit=1`. The temporary QA password was process-only and is not an installed administrator credential.
- This is a localhost development editor. Authentication ends on dev-server restart; saved content does not. Static hosting intentionally cannot write to repository files.
- HTML5 drag sorting is implemented; browser end-to-end reordering was verified using the accessible Up/Down controls, not an actual pointer drag.
- Responsive viewport checks were performed; no physical touchscreen or browser-restart UI test was performed. File persistence across storage recreation/server restarts is covered by tests and filesystem-backed storage.
- Rich text is a safe Markdown dialect, not an arbitrary HTML/WYSIWYG word processor. Advanced tables/nested-list tooling are not included.
- Uploads support images only. Existing local videos can be selected, and YouTube can be embedded. Canceled uploads may remain unused until manually reviewed.
- Browser/YouTube autoplay restrictions still apply. No sound autoplay is promised. Multiple-image timing behavior is preserved in the existing controller; the current production slides still have only their real supplied images.
- Backup recovery is file-based, not a separate visual history browser. Multi-file saves are not power-loss-proof filesystem transactions.
- No push or deployment was performed.
