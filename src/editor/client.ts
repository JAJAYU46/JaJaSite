import './editor.css';
import '../styles/content-blocks.css';
//import { assetUrl, imageUrl, resolveHeroBackground, safeUrl, youtubeEmbed, renderSections, newBlock, blockTypes, layouts, ratios, icons, validateSections, validateHome, validateMetadata } from './model.mjs';
import { assetUrl, imageUrl, resolveHeroBackground, resolveRedmarkTheme, spotlightMediaSignature, spotlightPreviewIndex, assertSavedYouTubeSettings, safeUrl, youtubeEmbed, renderSections, richText, newBlock, setMediaColumns, blockTypes, layouts, ratios, icons, validateSections, validateHome, validateMetadata } from './model.mjs';
import type { Section, Block } from './model.mjs';

// Generic form records are validated again by the shared model and the server.
type RecordData = Record<string, any>;
type EditorDocument = { kind: string; id: string; revision: string; homeRevision?: string; title?: string; metadata?: RecordData; sections?: Section[]; content?: RecordData; migrated?: boolean; projectAppearance?: { redmarkColor: string }; projectAppearanceChanged?: boolean };
const base = import.meta.env.BASE_URL;
const apiBase = `${base.replace(/\/$/, '')}/__editor/`;
const uid = () => crypto.randomUUID();
const clone = <T>(value: T): T => structuredClone(value);
const $ = <T extends Element = HTMLElement>(selector: string, parent: ParentNode = document) => parent.querySelector<T>(selector);
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node;
}
function button(text: string, action: () => void | Promise<void>, label = text) {
  const node = el('button', '', text); node.type = 'button'; node.setAttribute('aria-label', label);
  node.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); void Promise.resolve().then(action).catch(showError); }); return node;
}
let host: HTMLElement | null = null, bar: HTMLElement | null = null, panel: HTMLElement | null = null;
let toolbarResize: ResizeObserver | null = null;
let csrf = '', authenticated = false, editing = false, dirty = false, saving = false;
let editorMessage = '';
let draft: EditorDocument | null = null, baseline: EditorDocument | null = null;
let catalog: RecordData[] = [], media: RecordData[] = [];
let area = '', selectedSection = '', selectedBlock = '', requestGeneration = 0;
let originalBody = '', preservedTail = '';
const sortLists = new WeakMap<object, string>();
let templates: { slide?: HTMLElement; featured?: HTMLElement; timeline?: HTMLElement } = {};
const draftKey = () => `jaja-editor-draft:${draft?.kind}:${draft?.id}`;
const storage = {
  get(key: string) { try { return sessionStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { sessionStorage.setItem(key, value); } catch { /* Explicit file saving remains available. */ } },
  remove(key: string) { try { sessionStorage.removeItem(key); } catch { /* No browser storage is required for persistence. */ } },
};
async function api(route: string, payload?: unknown, method?: string) {
  const response = await fetch(apiBase + route, { method: method || (payload === undefined ? 'GET' : 'POST'), credentials: 'same-origin', headers: { ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }), ...(csrf ? { 'X-Editor-CSRF': csrf } : {}) }, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const data = await response.json();
  if (!response.ok) { if (response.status === 401) { authenticated = false; } throw new Error(data.error || 'The editor request failed.'); }
  return data;
}
function showError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  editorMessage = message;
  if (panel) { let node = $('.ed-message', panel); if (!node) { node = el('p', 'ed-message'); node.setAttribute('role', 'alert'); panel.prepend(node); } node.textContent = message; }
  else if (bar) { let node = $('.ed-status', bar); if (node) node.textContent = message; }
}
function announce(text: string) { const node = bar && $('.ed-status', bar); if (node) node.textContent = text; }
function changed(previewArea = area) {
  editorMessage = '';
  dirty = true; if (draft) storage.set(draftKey(), JSON.stringify(draft));
  updateToolbar(); applyPreview(previewArea);
}
function ensureHost() {
  if (!host) { host = el('div'); host.id = 'jaja-editor'; document.body.append(host); }
  return host;
}
function closePanel() { panel?.remove(); panel = null; }
function openPanel(title: string) {
  closePanel(); panel = el('aside', 'ed-panel'); panel.setAttribute('aria-label', title);
  const header = el('div', 'ed-panel-head'); const heading = el('h2', '', title); header.append(heading, button('Close', closePanel)); panel.append(header); ensureHost().append(panel); return panel;
}
function updateToolbar() {
  if (!authenticated) return;
  toolbarResize?.disconnect();
  bar?.remove(); bar = el('div', 'ed-bar'); bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Inline editing toolbar');
  const status = el('span', `ed-status${dirty ? ' ed-dirty' : ''}`, saving ? 'Saving…' : editorMessage || (dirty ? 'Unsaved changes' : editing ? 'Edit Mode · changes are drafts' : 'Signed in · public preview')); status.setAttribute('role', 'status');
  bar.append(status, button(editing ? 'Preview' : 'Edit Mode', async () => {
    if (editing && dirty) { announce('Save or Cancel before leaving Edit Mode.'); return; }
    editing = !editing; storage.set('jaja-edit-mode', String(editing)); closePanel();
    if (editing) await loadPage(); else {
      removePencils(); document.body.classList.remove('jaja-editing');
      const body = $('.kg-card-markdown');
      if (draft?.kind !== 'home' && body && originalBody) body.innerHTML = originalBody;
    }
    updateToolbar();
  }));
  if (editing) {
    const save = button('Save Changes', saveChanges); save.disabled = saving || !dirty || !draft;
    bar.append(save, button('Cancel', () => {
      if (dirty && !confirm('Discard the unsaved changes on this page?')) return;
      storage.remove(draftKey()); dirty = false; location.reload();
    }));
    if (draft) bar.append(button('Page content', () => showPanelFor(draft!.kind === 'home' ? 'hero' : 'sections')));
    bar.append(button('Create Project', createProjectPanel), button('Projects', projectNavigator));
  }
  bar.append(button('Log out', async () => {
    if (dirty && !confirm('Discard unsaved changes and log out?')) return;
    storage.remove(draftKey()); dirty = false; storage.remove('jaja-edit-mode'); await api('logout', {}); location.href = location.pathname;
  }));
  ensureHost().append(bar);
  toolbarResize = new ResizeObserver(() => { if (bar && host) host.style.setProperty('--ed-toolbar-space', `${Math.ceil(bar.getBoundingClientRect().height) + 28}px`); });
  toolbarResize.observe(bar);
}
function loginPanel(configured: boolean) {
  const box = openPanel('Local portfolio editor');
  if (!configured) { box.append(el('p', '', 'First run pnpm editor:setup in the JaJaSite terminal, then refresh this page. The editor is available only on the local development server.')); return; }
  const form = el('form'); const label = el('label', '', 'Administrator password'); const input = el('input'); input.type = 'password'; input.autocomplete = 'current-password'; input.required = true; label.append(input);
  const submit = el('button', '', 'Sign in'); submit.type = 'submit'; form.append(label, submit);
  form.addEventListener('submit', async event => {
    event.preventDefault(); submit.disabled = true;
    try { const session = await api('login', { password: input.value }); input.value = ''; csrf = session.csrf; authenticated = true; editing = true; storage.set('jaja-edit-mode', 'true'); closePanel(); history.replaceState(null, '', location.pathname); await loadPage(); updateToolbar(); }
    catch (error) { showError(error); } finally { submit.disabled = false; }
  }); box.append(form); input.focus();
}
async function loadPage() {
  const generation = ++requestGeneration;
  catalog = await api('projects');
  if (generation !== requestGeneration) return;
  const relative = decodeURIComponent(location.pathname).slice(base.length).replace(/^\/+|\/+$/g, '');
  const kind = !relative ? 'home' : relative === 'about' ? 'about' : catalog.some(p => p.id === relative) ? 'project' : '';
  draft = null; baseline = null; dirty = false;
  if (!kind) { document.body.classList.add('jaja-editing'); updateToolbar(); return; }
  const data: EditorDocument = await api(`document?kind=${kind}&id=${encodeURIComponent(relative)}`);
  if (generation !== requestGeneration) return;
  baseline = clone(data); draft = clone(data);
  const recovered = storage.get(draftKey());
  if (recovered && recovered !== JSON.stringify(data) && confirm('Restore the unsaved draft from this browser tab?')) {
    try { const cached = JSON.parse(recovered); if (cached.revision !== data.revision) throw new Error('The file changed after this draft was created. The old draft remains in this tab’s session storage; reload current content before editing.'); draft = cached; dirty = true; } catch (error) { showError(error); }
  } else storage.remove(draftKey());
  document.body.classList.add('jaja-editing');
  const container = $('.kg-card-markdown'); originalBody = container?.innerHTML || '';
  preservedTail = '';
  if (container) {
    const selected = new Set<Element>();
    for (const child of Array.from(container.children)) if (child.matches('.project-resources,.project-gallery,.hero-actions')) { if (child.previousElementSibling?.matches('h2')) selected.add(child.previousElementSibling); selected.add(child); }
    preservedTail = [...selected].map(node => node.outerHTML).join('');
  }
  templates = { slide: $('[data-cinematic-slide]')?.cloneNode(true) as HTMLElement, featured: $('.featured-project')?.cloneNode(true) as HTMLElement, timeline: $('.education-timeline li')?.cloneNode(true) as HTMLElement };
  if (kind !== 'home' || dirty) applyPreview();
  addPencils(); updateToolbar();
}
async function saveChanges() {
  if (!draft || saving || !dirty) return;
  try {
    if (draft.kind === 'home') validateHome(draft.content); else { validateSections(draft.sections); if (draft.kind === 'project') validateMetadata(draft.metadata); }
    saving = true; editorMessage = ''; updateToolbar();
    const session = await api('session');
    if (!session.capabilities?.youtubePlaybackRates) throw new Error('The editor server is outdated. Your draft is retained. Stop the dev server (Ctrl+C), run pnpm run dev again, then reload and restore the draft before saving.');
    if (draft.sections?.some(section => section.blocks.some(block => ['image', 'imageText'].includes(block.type) && ((block.columns || 1) > 1 || block.additionalMedia?.length))) && !session.capabilities?.mediaColumns) throw new Error('Restart pnpm run dev to enable multi-column Image blocks, then reload and restore this draft. No changes have been written.');
    if (draft.kind === 'project' && draft.metadata?.flagship !== undefined && !session.capabilities?.flagshipProjects) throw new Error('Restart pnpm run dev to enable Flagship storage, then reload and restore this draft. No changes have been written.');
    if (draft.kind === 'project' && (draft.metadata?.redmark !== undefined || draft.projectAppearanceChanged) && !session.capabilities?.redmarkProjects) throw new Error('Restart pnpm run dev to enable Redmark storage, then reload and restore this draft. No changes have been written.');
    const submitted = clone(draft);
    const result = await api('save', submitted);
    const editedWhileSaving = JSON.stringify(draft) !== JSON.stringify(submitted);
    // Advance the revision even on a failed readback, so the retained draft can be retried.
    if (result.document?.revision) {
      draft.revision = result.document.revision; draft.homeRevision = result.document.homeRevision;
      storage.set(draftKey(), JSON.stringify(draft));
    }
    assertSavedYouTubeSettings(submitted, result.document);
    if (submitted.kind === 'project' && submitted.metadata?.flagship !== undefined && submitted.metadata.flagship !== result.document?.metadata?.flagship) throw new Error('Flagship status was not confirmed in saved content. Your draft is retained; restart pnpm run dev before retrying.');
    if (submitted.kind === 'project' && submitted.metadata?.redmark !== undefined && submitted.metadata.redmark !== result.document?.metadata?.redmark) throw new Error('Redmark status was not confirmed in saved content. Your draft is retained.');
    if (submitted.projectAppearanceChanged && submitted.projectAppearance?.redmarkColor !== result.document?.projectAppearance?.redmarkColor) throw new Error('Shared Redmark color was not confirmed in saved content. Your draft is retained.');
    baseline = clone(result.document);
    if (editedWhileSaving) { dirty = true; editorMessage = 'Previous changes saved. Newer edits are still unsaved.'; }
    else { storage.remove(draftKey()); draft = result.document; dirty = false; editorMessage = 'Saved to content files.'; }
  } catch (error) { showError(error); } finally { saving = false; updateToolbar(); }
}
function removePencils() { document.querySelectorAll('.jaja-pencil,.jaja-block-tools').forEach(node => node.remove()); }
function pencil(target: Element | null, label: string, action: () => void) {
  if (!target) return; const node = button('✎', action, `Edit ${label}`); node.className = 'jaja-pencil'; node.title = `Edit ${label}`;
  target.append(node);
}
function addPencils() {
  removePencils(); if (!editing || !draft) return;
  if (draft.kind === 'home') {
    for (const selector of ['.hero-copy .eyebrow', '.hero-copy h1', '.hero-description', '.portrait-caption', '.hero-actions']) pencil($(selector), 'Hero', () => showPanelFor('hero'));
    pencil($('.portrait-frame')?.parentElement || null, 'Portrait', () => showPanelFor('hero'));
    pencil($('.hero'), 'Hero background', () => { showPanelFor('hero'); const field = $<HTMLElement>('[aria-label="Background type"]', panel || document); field?.focus(); field?.scrollIntoView({ block: 'center' }); });
    pencil($('.cinematic-heading'), 'Spotlight', () => showPanelFor('spotlight'));
    pencil($('#journey-title'), 'Education timeline', () => showPanelFor('timeline'));
    pencil($('#featured-title'), 'Featured projects', () => showPanelFor('featured'));
    document.querySelectorAll('.cinematic-content').forEach(node => pencil(node, 'Spotlight slide', () => showPanelFor('spotlight')));
  } else {
    pencil($('.post-full-title'), draft.kind === 'project' ? 'Project metadata' : 'About title', () => showPanelFor('metadata'));
    for (const section of draft.sections || []) {
      const node = document.querySelector(`[data-content-section="${CSS.escape(section.id)}"]`);
      pencil(node?.querySelector('h2') || node, section.title || 'Section', () => { selectedSection = section.id; selectedBlock = ''; showPanelFor('sections'); });
      for (const block of section.blocks) {
        const blockNode = node?.querySelector(`[data-content-block="${CSS.escape(block.id)}"]`); if (!blockNode) continue;
        const tools = el('div', 'jaja-block-tools'); tools.append(button('✎ Edit', () => { selectedSection = section.id; selectedBlock = block.id; showPanelFor('sections'); }, `Edit ${block.type} block`), button('+ Before', () => insertBlockMenu(section, section.blocks.indexOf(block))), button('+ After', () => insertBlockMenu(section, section.blocks.indexOf(block) + 1))); blockNode.append(tools);
      }
      const add = button('+ Add Block', () => insertBlockMenu(section, section.blocks.length)); add.className = 'jaja-pencil'; node?.append(add);
    }
    const node = $('.kg-card-markdown');
    if (node) { const add = button('+ Add Section', () => addSection((draft!.sections || []).length)); add.className = 'jaja-pencil'; node.append(add); }
  }
}
function inputField(parent: HTMLElement, label: string, value: unknown, set: (value: any) => void, type = 'text', choices: { value: string; label: string }[] = []) {
  const wrapper = el('label'); const caption = el('span', '', label); wrapper.append(caption);
  const node = type === 'textarea' ? el('textarea') : type === 'select' ? el('select') : el('input');
  node.setAttribute('aria-label', label);
  if (node instanceof HTMLSelectElement) choices.forEach(choice => { const option = el('option', '', choice.label); option.value = choice.value; node.append(option); });
  if (node instanceof HTMLInputElement) node.type = type === 'select' ? 'text' : type;
  if (type === 'checkbox' && node instanceof HTMLInputElement) { node.checked = !!value; wrapper.replaceChildren(node, document.createTextNode(label)); }
  else node.value = String(value ?? '');
  if (node instanceof HTMLInputElement && type === 'range') { node.min = '0'; node.max = '100'; node.step = '1'; }
  node.addEventListener(type === 'checkbox' || type === 'select' || type === 'file' ? 'change' : 'input', () => {
    const next = type === 'checkbox' ? (node as HTMLInputElement).checked : type === 'number' || type === 'range' ? Number(node.value) : node.value;
    set(next);
  }); wrapper.append(node); parent.append(wrapper); return node;
}
function youtubeSpeedField(parent: HTMLElement, value: number | undefined, set: (rate: number) => void, label = 'Default YouTube playback speed') {
  inputField(parent, label, value ?? 1, rate => set(Number(rate)), 'select', [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(rate => ({ value: String(rate), label: `${rate}×${rate === 1 ? ' (Normal)' : ''}` })));
}
function configureProjectVideo(frame: HTMLIFrameElement, url: string, rate: number | undefined) {
  frame.dataset.projectYoutube = url; frame.dataset.youtubePlaybackRate = String(rate ?? 1);
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
}
const options = (items: string[]) => items.map(value => ({ value, label: value }));
function richField(parent: HTMLElement, object: RecordData, key = 'text', label = 'Rich text') {
  const toolbar = el('div', 'ed-tools'); let textarea: HTMLTextAreaElement;
  const wrap = (before: string, after = '') => {
    const start = textarea.selectionStart, end = textarea.selectionEnd; const text = textarea.value;
    textarea.value = text.slice(0, start) + before + text.slice(start, end) + after + text.slice(end); object[key] = textarea.value; changed(); textarea.focus(); textarea.setSelectionRange(start + before.length, end + before.length);
  };
  toolbar.append(button('Bold', () => wrap('**', '**')), button('Italic', () => wrap('*', '*')), button('Link', () => wrap('[', '](https://example.com)')), button('Heading', () => wrap('\n### ')), button('Bullets', () => wrap('\n- ')), button('Numbers', () => wrap('\n1. ')), button('Line break', () => wrap('\n')));
  parent.append(toolbar); textarea = inputField(parent, label, object[key], value => { object[key] = value; changed(); }, 'textarea') as HTMLTextAreaElement;
  parent.append(el('p', '', 'Use the formatting buttons or Markdown. HTML and scripts are displayed as text.'));
}
function imageFields(parent: HTMLElement, object: RecordData, sourceKey = 'src', altKey = 'alt') {
  const source = inputField(parent, 'Image source', object[sourceKey], value => { object[sourceKey] = value; changed(); });
  const tools = el('div', 'ed-tools');
  tools.append(button('Choose existing image', () => mediaPicker('image', value => { object[sourceKey] = value; source.value = value; changed(); })), button('Upload image', () => uploadImage(value => { object[sourceKey] = value; source.value = value; changed(); })));
  parent.append(tools); inputField(parent, 'Alternative text', object[altKey], value => { object[altKey] = value; changed(); });
  if (sourceKey === 'src') inputField(parent, 'Caption', object.caption || '', value => { object.caption = value; changed(); });
  inputField(parent, 'Focal point — horizontal', object.focalX ?? 50, value => { object.focalX = value; changed(); }, 'range');
  inputField(parent, 'Focal point — vertical', object.focalY ?? 50, value => { object.focalY = value; changed(); }, 'range');
}
function uploadImage(select: (url: string) => void) {
  const input = el('input'); input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp,image/gif'; input.hidden = true; ensureHost().append(input);
  input.addEventListener('cancel', () => input.remove(), { once: true });
  input.addEventListener('change', async () => {
    const file = input.files?.[0]; if (!file) { input.remove(); return; }
    if (file.size > 8 * 1024 * 1024) { showError(new Error('Images must be 8 MB or smaller.')); input.remove(); return; }
    try {
      const response = await fetch(apiBase + 'upload', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type, 'X-Editor-CSRF': csrf }, body: file });
      const result = await response.json(); if (!response.ok) throw new Error(result.error); select(result.url); media = [];
    } catch (error) { showError(error); } finally { input.remove(); }
  }); input.click();
}
async function mediaPicker(type: string, select: (url: string) => void) {
  if (!media.length) media = await api('media');
  const previous = panel; if (previous) previous.hidden = true;
  const picker = el('aside', 'ed-panel'); picker.setAttribute('aria-label', 'Choose existing media'); const header = el('div', 'ed-panel-head');
  const close = () => { picker.remove(); if (previous) previous.hidden = false; };
  header.append(el('h2', '', 'Existing media'), button('Close media picker', close)); picker.append(header);
  const grid = el('div', 'ed-media-grid');
  for (const item of media.filter(m => m.type === type)) {
    const choose = button(item.name, () => { select(item.url); close(); });
    if (type === 'image') { const image = el('img'); image.src = imageUrl(item.url, base); image.alt = ''; image.loading = 'lazy'; choose.prepend(image); }
    grid.append(choose);
  }
  if (!grid.children.length) picker.append(el('p', '', 'No matching local media. Upload an image, or provide a YouTube URL for video.'));
  picker.append(grid); ensureHost().append(picker);
}
function layoutPicker(parent: HTMLElement, block: Block) {
  parent.append(el('h3', '', 'Layout')); const grid = el('div', 'ed-layouts');
  const labels: Record<string, string> = { full: 'Full Width', center: 'Centered', left: 'Left', right: 'Right', above: 'Image Above Text', below: 'Image Below Text', imageLeft: 'Image Left / Text Right', imageRight: 'Text Left / Image Right', gallery2: 'Two-column Gallery', gallery3: 'Three-column Gallery' };
  const supported = block.type === 'gallery' ? ['gallery2', 'gallery3'] : block.type === 'imageText' ? ['above', 'below', 'imageLeft', 'imageRight'] : ['full', 'center', 'left', 'right'];
  for (const layout of supported) {
    const choose = button(labels[layout], () => { block.layout = layout; changed(); showPanelFor('sections'); }); choose.setAttribute('aria-pressed', String(block.layout === layout));
    const picture = el('span', 'ed-layout-preview'); picture.setAttribute('aria-hidden', 'true'); const first = el('i'), second = el('i');
    if (['above', 'below'].includes(layout)) picture.style.flexDirection = 'column';
    picture.append(first); if (block.type !== 'image') picture.append(second); if (layout === 'imageRight' || layout === 'below') first.style.order = '2';
    choose.prepend(picture); grid.append(choose);
  }
  parent.append(grid);
  if (block.type === 'imageText') inputField(parent, 'Image / text column ratio', block.ratio, value => { block.ratio = value; changed(); }, 'select', options(ratios));
  inputField(parent, 'Image size', block.size || 'large', value => { block.size = value; changed(); }, 'select', options(['small', 'medium', 'large']));
  inputField(parent, 'Image alignment', block.align || 'center', value => { block.align = value; changed(); }, 'select', options(['left', 'center', 'right']));
  inputField(parent, 'Image aspect ratio', block.aspect || 'natural', value => { block.aspect = value; changed(); }, 'select', options(['natural', 'square', 'video', 'portrait']));
}
function sortedRow(parent: HTMLElement, list: RecordData[], index: number, title: string, actions: { duplicate?: boolean; hide?: boolean; edit?: () => void } = {}) {
  if (!sortLists.has(list)) sortLists.set(list, uid());
  const listId = sortLists.get(list)!;
  const row = el('div', 'ed-row'), header = el('div', 'ed-row-head'), handle = el('span', 'ed-handle', '⠿'); handle.draggable = true; handle.title = 'Drag to reorder; Up/Down buttons are also available.';
  const move = (to: number) => { if (to < 0 || to >= list.length) return; const [entry] = list.splice(index, 1); list.splice(to, 0, entry); changed(); renderPanel(); };
  header.append(handle, el('strong', '', title), button('↑', () => move(index - 1), `Move ${title} up`), button('↓', () => move(index + 1), `Move ${title} down`));
  if (actions.edit) header.append(button('Edit', actions.edit));
  if (actions.hide) header.append(button(list[index].visible === false ? 'Show' : 'Hide', () => { list[index].visible = list[index].visible === false; changed(); renderPanel(); }));
  if (actions.duplicate) header.append(button('Duplicate', () => { const copy = clone(list[index]); copy.id = uid(); if (copy.blocks) copy.blocks.forEach((b: Block) => { b.id = uid(); }); list.splice(index + 1, 0, copy); changed(); renderPanel(); }));
  header.append(button('Delete', () => { if (!confirm(`Delete ${title}? This remains a draft until Save Changes.`)) return; list.splice(index, 1); changed(); renderPanel(); }));
  handle.addEventListener('dragstart', event => { event.stopPropagation(); event.dataTransfer?.setData('application/x-jaja-sort', JSON.stringify({ index, listId })); if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'; });
  row.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('application/x-jaja-sort')) { event.preventDefault(); row.classList.add('ed-drag-over'); } });
  row.addEventListener('dragleave', () => row.classList.remove('ed-drag-over'));
  row.addEventListener('drop', event => { event.preventDefault(); event.stopPropagation(); row.classList.remove('ed-drag-over'); try { const payload = JSON.parse(event.dataTransfer?.getData('application/x-jaja-sort') || '{}'); const from = payload.index; if (payload.listId !== listId || !Number.isInteger(from) || from < 0 || from >= list.length || from === index) return; const [entry] = list.splice(from, 1); list.splice(index, 0, entry); changed(); renderPanel(); } catch { /* Ignore drags from outside this ordered list. */ } });
  row.append(header); parent.append(row); return row;
}
function addSection(index: number) {
  if (!draft?.sections) return; const section = { id: uid(), title: 'New Section', visible: true, blocks: [] }; draft.sections.splice(index, 0, section); selectedSection = section.id; selectedBlock = ''; changed(); showPanelFor('sections');
}
function insertBlockMenu(section: Section, index: number) {
  selectedSection = section.id; area = 'sections'; const box = openPanel('Add Block');
  for (const type of blockTypes) box.append(button(type === 'imageText' ? 'Image + Text' : type, () => { const block = newBlock(type, uid()); section.blocks.splice(index, 0, block); selectedBlock = block.id; changed(); showPanelFor('sections'); }));
}
function sectionsPanel(box: HTMLElement) {
  if (!draft?.sections) return;
  box.append(button('+ Add Section', () => addSection(draft!.sections!.length)));
  draft.sections.forEach((section, index) => {
    const row = sortedRow(box, draft!.sections!, index, `${String(index + 1).padStart(2, '0')} ${section.title || 'Untitled Section'}`, { hide: true, duplicate: true, edit: () => { selectedSection = section.id; selectedBlock = ''; renderPanel(); } });
    if (section.id !== selectedSection) return;
    inputField(row, 'Section title', section.title, value => { section.title = value; changed(); });
    const tools = el('div', 'ed-tools'); tools.append(button('Add Section Above', () => addSection(index)), button('Add Section Below', () => addSection(index + 1)), button('+ Add Block', () => insertBlockMenu(section, section.blocks.length))); row.append(tools);
    section.blocks.forEach((block, blockIndex) => {
      const blockRow = sortedRow(row, section.blocks, blockIndex, block.type, { duplicate: true, edit: () => { selectedBlock = block.id; renderPanel(); } });
      const insert = el('div', 'ed-tools'); insert.append(button('Add before', () => insertBlockMenu(section, blockIndex)), button('Add after', () => insertBlockMenu(section, blockIndex + 1))); blockRow.append(insert);
      if (block.id === selectedBlock) blockFields(blockRow, block);
    });
  });
}
function blockFields(parent: HTMLElement, block: Block) {
  if (block.type === 'paragraph') richField(parent, block);
  if (block.type === 'heading') { inputField(parent, 'Heading text', block.text, value => { block.text = value; changed(); }); inputField(parent, 'Heading level', block.level, value => { block.level = Number(value); changed(); }, 'select', options(['3', '4', '5', '6'])); }
  if (block.type === 'list') { inputField(parent, 'List items (one per line)', block.items.join('\n'), value => { block.items = value.split('\n'); changed(); }, 'textarea'); inputField(parent, 'Numbered list', block.ordered, value => { block.ordered = value; changed(); }, 'checkbox'); }
  if (['image', 'imageText'].includes(block.type)) {
    inputField(parent, block.type === 'image' ? 'Images per row' : 'Image + Text items per row', block.columns || 1, value => { setMediaColumns(block, Number(value)); changed(); renderPanel(); }, 'select', [1, 2, 3, 4].map(count => ({ value: String(count), label: `${count} ${count === 1 ? 'column' : 'columns'}` })));
    const columns = block.columns || 1;
    const items = [block, ...(block.additionalMedia || [])].slice(0, columns);
    items.forEach((item, index) => {
      const fields = columns === 1 ? parent : el('fieldset', 'ed-media-column');
      if (columns > 1) { fields.append(el('legend', '', `${block.type === 'imageText' ? 'Image + Text' : 'Image'} ${index + 1}`)); parent.append(fields); }
      if (block.type === 'imageText') richField(fields, item);
      imageFields(fields, item);
    });
    if (block.additionalMedia?.length) parent.append(el('p', '', 'Reducing columns keeps hidden items for later. Select a larger count to show them again.'));
    layoutPicker(parent, block);
  }
  if (block.type === 'youtube') {
    const preview = el('div', 'ed-preview');
    const update = () => { preview.replaceChildren(); const url = youtubeEmbed(block.url); if (url) { const iframe = el('iframe'); iframe.src = url; configureProjectVideo(iframe, url, block.playbackRate); iframe.title = 'YouTube preview'; iframe.allowFullscreen = true; preview.append(iframe); } else preview.append(el('p', '', 'Paste a YouTube watch, short, embed, Shorts, or playlist URL.')); document.dispatchEvent(new Event('jaja:project-media')); };
    inputField(parent, 'YouTube URL', block.url, value => { block.url = value; changed(); update(); }); inputField(parent, 'Video caption', block.caption || '', value => { block.caption = value; changed(); }); parent.append(preview); update();
    youtubeSpeedField(parent, block.playbackRate, rate => { block.playbackRate = rate; changed(); update(); });
  }
  if (block.type === 'gallery') {
    block.images.forEach((image, index) => { const row = sortedRow(parent, block.images, index, `Image ${index + 1}`); imageFields(row, image); });
    parent.append(button('+ Gallery Image', () => { block.images.push({ src: '', alt: '', caption: '' }); changed(); renderPanel(); })); layoutPicker(parent, block);
  }
  if (block.type === 'code') { inputField(parent, 'Code language', block.language, value => { block.language = value; changed(); }); inputField(parent, 'Code', block.text, value => { block.text = value; changed(); }, 'textarea'); }
}
function metadataFields(parent: HTMLElement, metadata: RecordData, creating = false) {
  inputField(parent, 'Project title', metadata.title, value => { metadata.title = value; if (!creating) changed(); });
  inputField(parent, 'Short description', metadata.description, value => { metadata.description = value; if (!creating) changed(); }, 'textarea');
  inputField(parent, 'Category', metadata.projectCategory, value => { metadata.projectCategory = value; if (!creating) changed(); }, 'select', [{ value: 'robotics', label: 'Robotics & Autonomous Systems' }, { value: 'software', label: 'Software, AI & Data' }, { value: 'embedded', label: 'Embedded & Hardware Engineering' }]);
  inputField(parent, 'Technology tags (comma separated)', metadata.technologies.join(', '), value => { metadata.technologies = value.split(',').map((s: string) => s.trim()).filter(Boolean); if (!creating) changed(); });
  const source = inputField(parent, 'Cover image', metadata.cover, value => { metadata.cover = value; if (!creating) changed(); });
  const setCover = (url: string) => { metadata.cover = url; source.value = url; if (!creating) changed(); };
  parent.append(button('Choose cover image', () => mediaPicker('image', setCover)), button('Upload cover image', () => uploadImage(setCover)));
  inputField(parent, 'Cover alternative text', metadata.coverAlt, value => { metadata.coverAlt = value; if (!creating) changed(); });
  inputField(parent, 'Cover focal point', metadata.coverPosition, value => { metadata.coverPosition = value; if (!creating) changed(); }, 'select', options(['center', 'top', 'bottom', 'left', 'right']));
  inputField(parent, 'Project hero YouTube URL', metadata.youtubeUrl, value => { metadata.youtubeUrl = value; if (!creating) changed(); });
  youtubeSpeedField(parent, metadata.youtubePlaybackRate, rate => { metadata.youtubePlaybackRate = rate; if (!creating) changed(); }, 'Project hero YouTube playback speed');
  for (const [key, label] of [['flagship', 'Flagship Project'], ['redmark', 'Redmark'], ['featured', 'Featured on homepage'], ['showOnHome', 'Show in More Projects'], ['draft', 'Draft / hidden from public build']]) inputField(parent, label, metadata[key], value => { metadata[key] = value; if (!creating) changed(); }, 'checkbox');
  if (!creating && draft?.kind === 'project') redmarkColorFields(parent);
  inputField(parent, 'Project listing order', metadata.order, value => { metadata.order = value; if (!creating) changed(); }, 'number');
  if (!creating) parent.append(button('Archive project', () => { if (!confirm('Archive this project? It will remain available locally and be removed from the public build after saving.')) return; metadata.draft = true; metadata.featured = false; changed(); renderPanel(); }));
}
function redmarkColorFields(parent: HTMLElement) {
  const initial = draft?.projectAppearance?.redmarkColor || resolveRedmarkTheme().background;
  const update = (value: string) => {
    if (!draft) return;
    draft.projectAppearance = { redmarkColor: value }; draft.projectAppearanceChanged = true;
    if (/^#[0-9a-f]{6}$/i.test(value)) picker.value = value;
    hex.value = value; changed();
  };
  const picker = inputField(parent, 'Shared Redmark color (all Projects cards)', initial, update, 'color') as HTMLInputElement;
  const hex = inputField(parent, 'Redmark color hex (#RRGGBB)', initial, update) as HTMLInputElement;
  parent.append(el('p', '', 'One shared color for all Redmark cards on Projects. Saved with Save Changes; homepage and article colors stay unchanged.'), button('Restore default Redmark color', () => update(resolveRedmarkTheme().background)));
}
// function heroPanel(box: HTMLElement) {
//   const hero = draft!.content!.hero;
//   for (const [key, label] of [['eyebrow', 'Hero eyebrow'], ['headline', 'Hero headline'], ['name', 'Highlighted name'], ['description', 'Hero description'], ['portraitCaption', 'Portrait caption']]) inputField(box, label, hero[key], value => { hero[key] = value; changed('hero'); }, key === 'description' ? 'textarea' : 'text');
//   imageFields(box, hero, 'portrait', 'portraitAlt');
//   box.append(el('h3', '', 'Hero buttons'));
//   hero.buttons.forEach((entry: RecordData, index: number) => {
//     const row = sortedRow(box, hero.buttons, index, entry.label || 'Button', { hide: true });
//     inputField(row, 'Button label', entry.label, value => { entry.label = value; changed('hero'); }); inputField(row, 'Button URL', entry.url, value => { entry.url = value; changed('hero'); });
//   });
//   box.append(button('+ Hero Button', () => { hero.buttons.push({ id: uid(), label: 'View Project', url: '/projects/', visible: true }); changed('hero'); renderPanel(); }));
// }
function heroBackgroundFields(box: HTMLElement, hero: RecordData) {
  box.append(el('h3', '', 'Hero background'));
  const background = hero.background || { type: 'default', image: '', color: '#eaf2f5' };
  inputField(box, 'Background type', background.type, value => {
    if (value === 'color' && !/^#[0-9a-f]{6}$/i.test(background.color || '')) background.color = '#eaf2f5';
    if (value === 'image' && typeof background.image !== 'string') background.image = '';
    background.type = value; hero.background = background; changed('hero'); renderPanel();
  }, 'select', [{ value: 'default', label: 'Default — original gradient' }, { value: 'image', label: 'Image' }, { value: 'color', label: 'Color' }]);
  box.append(el('p', '', 'Default always restores the original site colors. It never uses your custom image or color.'));
  if (background.type === 'image') {
    const set = (value: string) => { background.image = value.trim(); hero.background = background; changed('hero'); };
    const source = inputField(box, 'Background image URL / local path', background.image || '', set);
    source.setAttribute('placeholder', 'https://… or a public Google Drive sharing link'); source.setAttribute('inputmode', 'url');
    const choose = (value: string) => { source.value = value; set(value); };
    box.append(button('Choose background image', () => mediaPicker('image', choose)), button('Upload background image', () => uploadImage(choose)));
    const opacitySlider = (label: string, key: string) => {
      const value = background[key] ?? 100;
      const readout = el('output', '', `${value}%`);
      const slider = inputField(box, label, value, next => { background[key] = next; hero.background = background; readout.textContent = `${next}%`; changed('hero'); }, 'range');
      slider.parentElement?.append(readout);
    };
    opacitySlider('Background image opacity', 'imageOpacity');
    opacitySlider('White overlay strength', 'overlayOpacity');
    box.append(el('p', '', 'For the original image colors, keep image opacity at 100% and lower the white overlay to 0%. These settings affect Image mode only.'));
    box.append(button('Show original image colors', () => { background.imageOpacity = 100; background.overlayOpacity = 0; hero.background = background; changed('hero'); renderPanel(); }));
    box.append(el('p', '', 'Paste an image URL, choose existing media, or upload. An empty or unavailable image falls back to Default.'));
  }
  if (background.type === 'color') inputField(box, 'Background color', background.color || '#eaf2f5', value => { background.color = value; hero.background = background; changed('hero'); }, 'color');
  if (background.type !== 'default') box.append(button('Restore Default background', () => { background.type = 'default'; hero.background = background; changed('hero'); renderPanel(); }));
}
function heroPanel(box: HTMLElement) {
  const hero = draft!.content!.hero;

  for (const [key, label] of [
    ['eyebrow', 'Hero eyebrow'],
    ['headline', 'Hero headline'],
    ['name', 'Highlighted name']
  ]) {
    inputField(box, label, hero[key], value => {
      hero[key] = value;
      changed('hero');
    });
  }

  richField(box, hero, 'description', 'Hero description');

  inputField(box, 'Portrait caption', hero.portraitCaption, value => {
    hero.portraitCaption = value;
    changed('hero');
  });

  imageFields(box, hero, 'portrait', 'portraitAlt');
  heroBackgroundFields(box, hero);
}
  function spotlightPanel(box: HTMLElement) {
  const spotlight = draft!.content!.spotlight;
  for (const key of ['eyebrow', 'title', 'description', 'badge']) inputField(box, `Spotlight ${key}`, spotlight[key], value => { spotlight[key] = value; changed('spotlight'); });
  const delayField = inputField(box, 'Video caption duration after arrow navigation (seconds)', spotlight.captionDelay ?? 3, value => { spotlight.captionDelay = value; changed('spotlight'); rootSpotlightDelay(); }, 'number');
  delayField.setAttribute('min', '0'); delayField.setAttribute('max', '60'); delayField.setAttribute('step', '0.5');
  const holdField = inputField(box, 'Thumbnail hold after captions fade (seconds)', spotlight.thumbnailDelay ?? 1, value => { spotlight.thumbnailDelay = value; changed('spotlight'); rootSpotlightDelay(); }, 'number');
  holdField.setAttribute('min', '0'); holdField.setAttribute('max', '60'); holdField.setAttribute('step', '0.5');
  function rootSpotlightDelay() { $('.cinematic-spotlight')?.dispatchEvent(new Event('jaja:spotlight-delay')); }
  spotlight.slides.forEach((slide: RecordData, index: number) => {
    const row = sortedRow(box, spotlight.slides, index, slide.headline || 'Spotlight slide', { hide: true, duplicate: true });
    inputField(row, 'Linked project', slide.projectId, value => { slide.projectId = value; changed('spotlight'); }, 'select', catalog.map(p => ({ value: p.id, label: p.title })));
    for (const key of ['headline', 'subtitle', 'category', 'focus']) inputField(row, `Slide ${key}`, slide[key], value => { slide[key] = value; changed('spotlight'); });
    inputField(row, 'Toolbar project title (optional)', slide.toolbarTitle || '', value => { slide.toolbarTitle = value; changed('spotlight'); });
    inputField(row, 'Media type', slide.mediaType, value => { slide.mediaType = value; slide.mediaUrl = ''; changed('spotlight'); renderPanel(); }, 'select', [{ value: 'project', label: 'Existing project image/gallery' }, { value: 'image', label: 'Image' }, { value: 'video', label: 'Existing local video' }, { value: 'youtube', label: 'YouTube' }]);
    if (slide.mediaType !== 'project') {
      const imageMode = slide.mediaType === 'image';
      const preview = el('div', 'ed-image-preview'); const image = el('img'); const hint = el('p');
      image.alt = 'Spotlight image preview'; image.referrerPolicy = 'no-referrer'; image.hidden = true;
      hint.setAttribute('role', 'status'); hint.setAttribute('aria-live', 'polite'); preview.append(image, hint);
      const updateImagePreview = () => {
        if (!imageMode) return;
        const source = String(slide.mediaUrl || '').trim();
        image.hidden = true;
        if (!source) { image.removeAttribute('src'); hint.textContent = 'Paste a public HTTPS image URL, or choose/upload an image.'; return; }
        if (!safeUrl(source, { media: true, empty: false })) { image.removeAttribute('src'); hint.textContent = 'Use an HTTPS image URL or a local site image path.'; return; }
        hint.textContent = 'Loading image preview…';
        const url = imageUrl(source, base);
        if (image.getAttribute('src') !== url) image.src = url;
        else if (image.complete) { image.hidden = !image.naturalWidth; hint.textContent = image.naturalWidth ? 'Image preview' : 'Image unavailable. Check that the URL is public and points directly to an image.'; }
      };
      image.addEventListener('load', () => { image.hidden = false; hint.textContent = 'Image preview'; });
      image.addEventListener('error', () => { image.hidden = true; hint.textContent = 'Image unavailable. Check that the URL is public and points directly to an image.'; });
      const field = inputField(row, slide.mediaType === 'youtube' ? 'YouTube URL' : imageMode ? 'Image URL / local path' : 'Media source', slide.mediaUrl, value => { slide.mediaUrl = value.trim(); changed('spotlight'); updateImagePreview(); });
      if (imageMode) { field.setAttribute('placeholder', 'https://example.com/image.jpg'); field.setAttribute('inputmode', 'url'); field.addEventListener('blur', () => { field.value = slide.mediaUrl; }); }
      const set = (url: string) => { slide.mediaUrl = url; field.value = url; changed('spotlight'); updateImagePreview(); };
      if (slide.mediaType !== 'youtube') row.append(button('Choose existing media', () => mediaPicker(slide.mediaType === 'video' ? 'video' : 'image', set)));
      if (slide.mediaType === 'image') row.append(button('Upload slide image', () => uploadImage(set)));
      if (imageMode) { row.append(el('p', '', 'External image links are saved as URLs without downloading. Public Google Drive file-sharing links are converted automatically for display; the original link is preserved.')); row.append(preview); updateImagePreview(); }
    }
    if (slide.mediaType === 'youtube') {
      inputField(row, 'Default YouTube playback speed', slide.playbackRate ?? 1, value => { slide.playbackRate = Number(value); changed('spotlight'); }, 'select', [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(rate => ({ value: String(rate), label: `${rate}×${rate === 1 ? ' (Normal)' : ''}` })));
      row.append(el('p', '', 'Applied when this video plays, including playlist items. Unsupported speeds fall back to 1×.'));
    }
    if (slide.mediaType === 'video' || slide.mediaType === 'youtube') {
      const field = inputField(row, 'Video thumbnail URL / local path (optional)', slide.poster || '', value => { slide.poster = value.trim(); changed('spotlight'); });
      const setPoster = (url: string) => { slide.poster = url; field.value = url; changed('spotlight'); };
      row.append(button('Choose video thumbnail', () => mediaPicker('image', setPoster)), button('Upload video thumbnail', () => uploadImage(setPoster)), button('Use project cover', () => setPoster('')));
      row.append(el('p', '', 'Shown before playback starts. Autoplay remains enabled; leave blank to use the project cover.'));
    }
  });
  box.append(button('+ Spotlight Slide', () => { if (!catalog.length) return; spotlight.slides.push({ id: uid(), projectId: catalog[0].id, headline: catalog[0].title, subtitle: '', category: '', focus: '', mediaType: 'project', mediaUrl: '', visible: true }); changed('spotlight'); renderPanel(); }));
}
function timelinePanel(box: HTMLElement) {
  const home = draft!.content!; inputField(box, 'Timeline heading', home.timelineTitle, value => { home.timelineTitle = value; changed('timeline'); });
  home.timeline.forEach((item: RecordData, index: number) => {
    const row = sortedRow(box, home.timeline, index, item.title || 'Timeline entry', { hide: true, duplicate: true });
    for (const key of ['date', 'title', 'detail']) inputField(row, `Timeline ${key}`, item[key], value => { item[key] = value; changed('timeline'); });
    inputField(row, 'Timeline icon', item.icon, value => { item.icon = value; changed('timeline'); }, 'select', options(icons));
  }); box.append(button('+ Timeline Entry', () => { home.timeline.push({ id: uid(), date: '', title: 'New experience', detail: '', icon: 'education', visible: true }); changed('timeline'); renderPanel(); }));
}
function featuredPanel(box: HTMLElement) {
  const featured = draft!.content!.featured;
  for (const key of ['eyebrow', 'title']) inputField(box, `Featured ${key}`, featured[key], value => { featured[key] = value; changed('featured'); });
  featured.projects.forEach((entry: RecordData, index: number) => {
    const row = sortedRow(box, featured.projects, index, catalog.find(p => p.id === entry.projectId)?.title || entry.projectId, { hide: true });
    inputField(row, 'Featured project', entry.projectId, value => { entry.projectId = value; changed('featured'); }, 'select', catalog.map(p => ({ value: p.id, label: p.title })));
    for (const key of ['title', 'description', 'cover']) inputField(row, `Display ${key} override (optional)`, entry[key], value => { entry[key] = value; changed('featured'); });
    row.append(button('Choose featured image', () => mediaPicker('image', value => { entry.cover = value; changed('featured'); renderPanel(); })));
  }); box.append(button('+ Featured Project', () => { const project = catalog.find(p => !featured.projects.some((entry: RecordData) => entry.projectId === p.id)); if (!project) return; featured.projects.push({ projectId: project.id, title: '', description: '', cover: '', visible: true }); changed('featured'); renderPanel(); }));
}
function highlightSelection() {
  document.querySelectorAll('.jaja-selected').forEach(node => node.classList.remove('jaja-selected'));
  const selector = draft?.kind === 'home' ? ({ hero: '.hero', spotlight: '.cinematic-spotlight', timeline: '.journey', featured: '.featured-list' } as Record<string, string>)[area] : selectedBlock ? `[data-content-block="${CSS.escape(selectedBlock)}"]` : selectedSection ? `[data-content-section="${CSS.escape(selectedSection)}"]` : '.project-heading';
  if (selector) $(selector)?.classList.add('jaja-selected');
}
function showPanelFor(next: string) { area = next; renderPanel(); }
function renderPanel() {
  if (!draft) return;
  const box = openPanel(draft.kind === 'home' ? 'Edit Homepage' : area === 'metadata' ? 'Page Settings' : 'Sections & Blocks');
  if (draft.kind === 'home') {
    const tabs = el('div', 'ed-tools'); for (const key of ['hero', 'spotlight', 'timeline', 'featured']) tabs.append(button(key, () => showPanelFor(key))); box.append(tabs);
    if (area === 'hero') heroPanel(box); if (area === 'spotlight') spotlightPanel(box); if (area === 'timeline') timelinePanel(box); if (area === 'featured') featuredPanel(box);
  } else if (area === 'metadata') {
    if (draft.kind === 'project') metadataFields(box, draft.metadata!);
    else inputField(box, 'About title', draft.title, value => { draft!.title = value; changed(); });
    box.append(button('Edit Sections', () => showPanelFor('sections')));
  } else sectionsPanel(box);
  highlightSelection();
}
function setText(selector: string, value: string, parent: ParentNode = document) { const node = $(selector, parent); if (node) node.textContent = value; }
function safeHref(value: string) { return safeUrl(value, { empty: false }) ? assetUrl(value, base) : '#'; }
function applyPreview(part = '') {
  if (!draft || !editing) return;
  removePencils();
  if (draft.kind !== 'home') {
    const container = $('.kg-card-markdown'); if (container) container.innerHTML = renderSections(draft.sections || [], base) + preservedTail;
    if (draft.kind === 'about') setText('.post-full-title', draft.title || 'About Me');
    else {
      const m = draft.metadata!; setText('.post-full-title', m.title); setText('.project-summary', m.description);
      const tags = $('.project-heading .tech-tags'); if (tags) tags.replaceChildren(...m.technologies.map((text: string) => el('li', '', text)));
      const article = $('.post-full'), heading = $('.post-full-header');
      const existingHero = article && $(':scope>.video-hero,:scope>.post-full-image', article);
      const embed = youtubeEmbed(m.youtubeUrl);
      const iframe = existingHero && $<HTMLIFrameElement>('iframe', existingHero);
      if (embed) {
        if (iframe) {
          let frame = iframe;
          if ((iframe.dataset.projectYoutube || iframe.src) !== embed) { frame = el('iframe'); frame.src = embed; frame.allowFullscreen = true; iframe.replaceWith(frame); }
          configureProjectVideo(frame, embed, m.youtubePlaybackRate); frame.title = m.title + ' — video';
        }
        else if (article && heading) { const figure = el('figure', 'video-hero'); const frame = el('iframe'); frame.src = embed; configureProjectVideo(frame, embed, m.youtubePlaybackRate); frame.title = m.title + ' — video'; frame.allowFullscreen = true; figure.append(frame); if (existingHero) existingHero.replaceWith(figure); else article.insertBefore(figure, heading); }
      } else if (m.cover && article && heading) {
        let cover = existingHero && $<HTMLImageElement>('img', existingHero);
        if (!cover || iframe) { const figure = el('figure', 'post-full-image'); cover = el('img'); figure.append(cover); if (existingHero) existingHero.replaceWith(figure); else article.insertBefore(figure, heading); }
        cover.src = imageUrl(m.cover, base); cover.alt = m.coverAlt; cover.style.objectPosition = m.coverPosition;
      } else existingHero?.remove();
    }
    document.dispatchEvent(new Event('jaja:project-media'));
    addPencils(); return;
  }
  const home = draft.content!;
  if (!part || part === 'hero') {
    const hero = home.hero; setText('.hero-copy .eyebrow', hero.eyebrow); const title = $('.hero-copy h1'); if (title) title.replaceChildren(document.createTextNode(hero.headline + ' '), el('span', '', hero.name));
    const background = resolveHeroBackground(hero, base); const region = $('.hero'); const layer = $('.hero-custom-background'); const backgroundImage = $<HTMLImageElement>('[data-hero-background-image]');
    if (region) { region.dataset.heroBackground = background.type; if (background.type === 'color') region.style.setProperty('--hero-background-color', background.color); else region.style.removeProperty('--hero-background-color'); }
    if (region) {
      if (background.type === 'image') { region.style.setProperty('--hero-image-opacity', String(background.imageOpacity ?? 1)); region.style.setProperty('--hero-overlay-opacity', String(background.overlayOpacity ?? 1)); }
      else { region.style.removeProperty('--hero-image-opacity'); region.style.removeProperty('--hero-overlay-opacity'); }
    }
    if (layer) layer.hidden = background.type !== 'image';
    if (backgroundImage) { if (background.image) { if (backgroundImage.getAttribute('src') !== background.image) backgroundImage.src = background.image; } else backgroundImage.removeAttribute('src'); }
    //const description = $('.hero-description'); if (description) description.innerHTML = richText(hero.description, base); setText('.portrait-caption', hero.portraitCaption);
    const description = $('.hero-description');
    if (description) {description.innerHTML = richText(hero.description, base);}
    setText('.portrait-caption', hero.portraitCaption);

    const portrait = $<HTMLImageElement>('.portrait-frame img'); if (portrait) { portrait.src = imageUrl(hero.portrait, base); portrait.alt = hero.portraitAlt; portrait.style.objectPosition = `${hero.focalX}% ${hero.focalY}%`; }
    const actions = $('.hero-actions'); if (actions) actions.replaceChildren(...hero.buttons.filter((b: RecordData) => b.visible).map((entry: RecordData, index: number) => { const a = el('a', index === 0 ? 'pill primary' : 'pill', entry.label); a.href = safeHref(entry.url); return a; }));
  }
  if (!part || part === 'spotlight') previewSpotlight(home.spotlight);
  if (!part || part === 'timeline') {
    setText('#journey-title', home.timelineTitle); const list = $('.education-timeline'); const items = home.timeline.filter((t: RecordData) => t.visible);
    if (list && templates.timeline) { list.replaceChildren(...items.map((item: RecordData, index: number) => { const node = templates.timeline!.cloneNode(true) as HTMLElement; setText('.timeline-date', item.date, node); setText('h3', item.title, node); const paragraphs = node.querySelectorAll('p'); if (paragraphs[1]) paragraphs[1].textContent = item.detail; node.classList.toggle('is-upcoming', index === items.length - 1); const svg = $('.timeline-node svg', node); if (svg) { svg.innerHTML = iconPaths[item.icon] || iconPaths.education; } return node; })); list.style.setProperty('--timeline-count', String(Math.max(1, items.length))); }
  }
  if (!part || part === 'featured') {
    setText('#featured-title', home.featured.title); setText('.portfolio-section:has(#featured-title) .eyebrow', home.featured.eyebrow);
    const list = $('.featured-list'); const entries = home.featured.projects.filter((p: RecordData) => p.visible && catalog.some(c => c.id === p.projectId && !c.draft));
    if (list && templates.featured) list.replaceChildren(...entries.map((entry: RecordData, index: number) => {
      const p = catalog.find(c => c.id === entry.projectId)!; const node = templates.featured!.cloneNode(true) as HTMLElement; node.classList.toggle('is-reversed', index % 2 === 1);
      const link = $<HTMLAnchorElement>('.featured-project-link', node); if (link) link.href = assetUrl(`/${p.id}/`, base);
      setText('h3', entry.title || p.title, node); setText('.featured-copy>p', entry.description || p.description, node);
      const kicker = $('.featured-kicker', node); if (kicker) kicker.replaceChildren(el('span', '', String(index + 1).padStart(2, '0')), document.createTextNode(' ' + ({ robotics: 'ROBOTICS & AUTONOMOUS SYSTEMS', software: 'SOFTWARE, AI & DATA', embedded: 'EMBEDDED & HARDWARE ENGINEERING' } as Record<string, string>)[p.category]));
      const tags = $('.tech-tags', node); if (tags) tags.replaceChildren(...p.technologies.map((t: string) => el('li', '', t)));
      const source = entry.cover || p.cover; const media = $('.featured-media', node); if (media && source) { const image = el('img'); image.src = imageUrl(source, base); image.alt = p.coverAlt || p.title; image.style.cssText = 'width:100%;height:100%;object-fit:cover'; media.replaceChildren(image); }
      return node;
    }));
  }
  addPencils(); highlightSelection();
}
function previewSpotlight(spotlight: RecordData) {
  const root = $('.cinematic-spotlight'), stage = $('.cinematic-stage'); if (!root || !stage || !templates.slide) return;
  root.dataset.cinematicCaptionDelay = String(spotlight.captionDelay ?? 3);
  root.dataset.cinematicThumbnailDelay = String(spotlight.thumbnailDelay ?? 1);
  setText('.cinematic-eyebrow', spotlight.eyebrow); setText('#cinematic-title', spotlight.title); setText('.cinematic-introduction', spotlight.description); setText('.cinematic-badge', spotlight.badge);
  const entries = spotlight.slides.filter((s: RecordData) => s.visible && catalog.some(p => p.id === s.projectId && !p.draft));
  const nodes = Array.from(stage.querySelectorAll<HTMLElement>('[data-cinematic-slide]'));
  const previousIndex = Math.max(0, nodes.findIndex(node => !node.hidden));
  const initialIndex = spotlightPreviewIndex(entries, nodes[previousIndex]?.dataset.cinematicEntry, previousIndex);
  const updateCopy = (node: HTMLElement, entry: RecordData, index: number) => {
    const project = catalog.find(p => p.id === entry.projectId)!;
    const subtitle = entry.subtitle || project.title;
    node.setAttribute('aria-label', `${index + 1} of ${entries.length}: ${subtitle}`);
    setText('.cinematic-category', entry.category, node); setText('h3', entry.headline, node); setText('.cinematic-subtitle', subtitle, node); setText('.cinematic-focus', entry.focus, node);
    const iframe = node.querySelector('iframe'); if (iframe) iframe.title = subtitle + ' — video';
    const toolbarTitle = stage.querySelectorAll<HTMLElement>('[data-cinematic-toolbar-title]')[index];
    if (toolbarTitle) toolbarTitle.textContent = entry.toolbarTitle || project.title;
    return subtitle;
  };
  // Copy edits must leave the live player, selected slide, and its timers intact.
  if (nodes.length === entries.length && nodes.every((node, index) => node.dataset.cinematicEntry === entries[index].id && node.dataset.cinematicPreviewMedia === spotlightMediaSignature(entries[index], catalog.find(p => p.id === entries[index].projectId)!))) {
    const dots = stage.querySelectorAll('[data-cinematic-dot]');
    entries.forEach((entry: RecordData, index: number) => {
      const subtitle = updateCopy(nodes[index], entry, index);
      dots[index]?.setAttribute('aria-label', `Show project ${index + 1}: ${subtitle}`);
    });
    return;
  }
  root.dispatchEvent(new Event('jaja:spotlight-reset')); delete root.dataset.cinematicReady;
  root.dataset.cinematicStartIndex = String(initialIndex);
  stage.querySelectorAll('[data-cinematic-slide]').forEach(s => s.remove()); const progress = $('.cinematic-progress', stage); progress?.replaceChildren();
  const actions = $('.cinematic-actions', stage); actions?.replaceChildren();
  entries.forEach((entry: RecordData, index: number) => {
    const project = catalog.find(p => p.id === entry.projectId)!; const node = templates.slide!.cloneNode(true) as HTMLElement;
    node.hidden = index !== initialIndex; node.id = `cinematic-slide-${index + 1}`; node.classList.remove('is-playing');
    node.dataset.cinematicEntry = entry.id; node.dataset.cinematicPreviewMedia = spotlightMediaSignature(entry, project);
    const subtitle = updateCopy(node, entry, index);
    const link = el('a', 'cinematic-link', 'Explore Project '); link.href = assetUrl(`/${project.id}/`, base); link.dataset.cinematicExplore = ''; link.hidden = index !== initialIndex;
    const arrow = el('span', '', '↗'); arrow.setAttribute('aria-hidden', 'true'); link.append(arrow); actions?.append(link);
    const toolbarTitle = el('span', 'cinematic-toolbar-title', entry.toolbarTitle || project.title); toolbarTitle.dataset.cinematicToolbarTitle = ''; toolbarTitle.hidden = index !== initialIndex; actions?.append(toolbarTitle);
    const media = $('.cinematic-media', node)!; media.replaceChildren();
    media.style.setProperty('--cinematic-position', project.coverPosition || 'center');
    const images = [{ url: entry.mediaType === 'image' ? entry.mediaUrl : ((entry.mediaType === 'video' || entry.mediaType === 'youtube') && entry.poster) || project.cover, alt: project.coverAlt }, ...(project.gallery || [])].filter(i => i.url && safeUrl(i.url, { media: true }));
    images.forEach((item: RecordData, imageIndex: number) => { const image = el('img', 'cinematic-media-image' + (imageIndex === 0 ? ' is-current' : '') + (imageIndex === 0 && entry.poster && ['video', 'youtube'].includes(entry.mediaType) ? ' cinematic-video-poster' : '')); image.dataset.cinematicImage = ''; image.dataset.cinematicSrc = imageUrl(item.url, base); if (!imageIndex) image.src = image.dataset.cinematicSrc; image.alt = item.alt; media.append(image); });
    if (entry.mediaType === 'youtube') { const url = youtubeEmbed(entry.mediaUrl); if (url) { const iframe = el('iframe', 'cinematic-youtube'); iframe.dataset.cinematicYoutube = url; iframe.dataset.cinematicPlaybackRate = String(entry.playbackRate ?? 1); iframe.title = subtitle + ' — video'; iframe.allow = 'autoplay; encrypted-media; picture-in-picture'; iframe.referrerPolicy = 'strict-origin-when-cross-origin'; iframe.tabIndex = -1; iframe.setAttribute('aria-hidden', 'true'); media.append(iframe); } }
    if (entry.mediaType === 'video' && safeUrl(entry.mediaUrl, { media: true }) && !entry.mediaUrl.startsWith('https:')) { const video = el('video'); video.dataset.cinematicVideo = ''; video.autoplay = true; video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'none'; if (images[0]) video.poster = imageUrl(images[0].url, base); const source = el('source'); source.dataset.cinematicSrc = assetUrl(entry.mediaUrl, base); source.type = entry.mediaUrl.endsWith('.webm') ? 'video/webm' : 'video/mp4'; video.append(source); media.append(video); }
    const note = $('[data-cinematic-media-note]', node); if (note) note.hidden = !!images.length;
    stage.insertBefore(node, $('.cinematic-navigation', stage));
    const dot = el('button', 'cinematic-progress-button'); dot.type = 'button'; dot.dataset.cinematicDot = ''; dot.setAttribute('aria-label', `Show project ${index + 1}: ${subtitle}`); dot.setAttribute('aria-controls', node.id); dot.append(el('span')); progress?.append(dot);
  });
  const navigation = $('.cinematic-navigation', stage); if (navigation) navigation.hidden = !entries.length;
  const counter = $('.cinematic-counter', stage); if (counter) { const current = el('span', '', String(initialIndex + 1).padStart(2, '0')); current.dataset.cinematicCurrent = ''; counter.replaceChildren(current, document.createTextNode(` / ${String(entries.length).padStart(2, '0')}`)); }
  document.dispatchEvent(new Event('jaja:spotlight-init'));
}
// The same safe icon vocabulary as PortfolioIcon; no arbitrary SVG accepted.
const iconPaths: Record<string, string> = {
  education: '<path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v6c4 3 8 3 12 0v-6M22 9v7"/>', research: '<path d="M9 3h6M10 3v7l-6 9a1.3 1.3 0 0 0 1 2h14a1.3 1.3 0 0 0 1-2l-6-9V3M8 15h8M10 18h4"/>', exchange: '<path d="m22 3-8 18-3-8-8-3 19-7ZM11 13l6-6"/>', robotics: '<rect x="4" y="7" width="16" height="13" rx="3"/><path d="M12 3v4M8 16h8M1 11v5M23 11v5"/>', university: '<path d="m2 8 10-5 10 5H2Zm2 13h16M5 9v9M10 9v9M14 9v9M19 9v9M3 18h18"/>',
};
function projectNavigator() {
  const box = openPanel('Open a Project');
  catalog.forEach(p => box.append(button(`${p.draft ? '[Draft] ' : ''}${p.title}`, () => navigate(assetUrl(`/${p.id}/`, base)))));
}
function navigate(url: string) {
  if (dirty && !confirm('Leave this page? Unsaved changes will remain recoverable in this browser tab.')) return;
  dirty = false; location.href = url;
}
async function openCreatedProject(id: string) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) { storage.remove('jaja-editor-pending-project'); return; }
  const url = assetUrl(`/${id}/`, base);
  if (location.pathname === url) { storage.remove('jaja-editor-pending-project'); return; }
  announce('Project created. Preparing its page…');
  // A content-file addition can trigger a full Astro HMR reload. The pending ID
  // survives that reload so navigation resumes after the new route is ready.
  for (let attempt = 0; attempt < 30; attempt++) {
    try { const response = await fetch(url, { method: 'HEAD', cache: 'no-store' }); if (response.ok) { location.href = url; return; } } catch { /* A dev reload may briefly interrupt a probe. */ }
    await new Promise(resolve => window.setTimeout(resolve, 250));
  }
  storage.remove('jaja-editor-pending-project');
  const box = openPanel('Project created'); box.append(el('p', '', 'Astro is still updating its routes.'), button('Open created Project', () => { location.href = url; }));
}
function createProjectPanel() {
  if (dirty) { announce('Save or Cancel this page before creating a Project.'); return; }
  const box = openPanel('Create Project');
  const input = { id: '', metadata: { title: '', description: '', projectCategory: 'robotics', technologies: [], cover: '', coverAlt: '', coverPosition: 'center', youtubeUrl: '', flagship: false, redmark: false, featured: false, showOnHome: false, draft: true, order: 100 }, sections: [] };
  inputField(box, 'Slug (permanent URL)', input.id, value => { input.id = value; }); metadataFields(box, input.metadata, true);
  box.append(el('p', '', 'New projects start as drafts. After adding content, turn off Draft / hidden and save to include the page in your next static build.'));
  const create = button('Create Project', async () => {
    validateMetadata(input.metadata); create.disabled = true;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.id)) { create.disabled = false; throw new Error('Use a lowercase, hyphenated project slug.'); }
    storage.set('jaja-editor-pending-project', input.id);
    try {
      if (input.metadata.flagship && !(await api('session')).capabilities?.flagshipProjects) throw new Error('Restart pnpm run dev to enable Flagship storage before creating this project.');
      if (input.metadata.redmark && !(await api('session')).capabilities?.redmarkProjects) throw new Error('Restart pnpm run dev to enable Redmark storage before creating this project.');
      const result = await api('create', input); storage.set('jaja-edit-mode', 'true'); dirty = false;
      await openCreatedProject(result.id);
    } catch (error) { storage.remove('jaja-editor-pending-project'); create.disabled = false; throw error; }
  }); box.append(create);
}
let initializedPath = '';
async function boot() {
  if (host?.isConnected && initializedPath === location.pathname) return;
  initializedPath = location.pathname; host = null; bar = null; panel = null; editing = false; draft = null; baseline = null; dirty = false;
  try {
    const session = await api('session'); authenticated = session.authenticated; csrf = session.csrf || '';
    if (!authenticated) { if (new URL(location.href).searchParams.get('edit') === '1') loginPanel(session.configured); return; }
    editing = storage.get('jaja-edit-mode') === 'true';
    const pendingProject = storage.get('jaja-editor-pending-project');
    if (pendingProject && location.pathname !== assetUrl(`/${pendingProject}/`, base)) { updateToolbar(); await openCreatedProject(pendingProject); return; }
    if (pendingProject) storage.remove('jaja-editor-pending-project');
    if (editing) await loadPage(); updateToolbar();
  } catch (error) { if (new URL(location.href).searchParams.get('edit') === '1') { openPanel('Local editor'); showError(error); } }
}
window.addEventListener('beforeunload', event => { if (dirty && !saving) { event.preventDefault(); event.returnValue = ''; } });
document.addEventListener('click', event => {
  if (!dirty || !editing || !(event.target instanceof Element)) return;
  const link = event.target.closest('a'); if (!link || host?.contains(link) || link.getAttribute('href')?.startsWith('#') || link.target === '_blank') return;
  if (!confirm('Leave with unsaved changes? Your draft will remain recoverable in this browser tab.')) { event.preventDefault(); event.stopImmediatePropagation(); }
  else dirty = false;
}, true);
document.addEventListener('astro:before-swap', () => { requestGeneration++; toolbarResize?.disconnect(); host?.remove(); removePencils(); document.body.classList.remove('jaja-editing'); initializedPath = ''; });
document.addEventListener('astro:page-load', () => { void boot(); });
void boot();
