// Shared by the local write API, the browser editor, and the static renderer.
export const blockTypes = ['paragraph', 'heading', 'list', 'image', 'youtube', 'gallery', 'imageText', 'divider', 'code'];
export const layouts = ['full', 'center', 'left', 'right', 'above', 'below', 'imageLeft', 'imageRight', 'gallery2', 'gallery3'];
export const ratios = ['30/70', '40/60', '50/50', '60/40', '70/30'];
export const icons = ['education', 'research', 'exchange', 'robotics', 'university'];
export const categoryIds = ['robotics', 'software', 'embedded'];
export function safeUrl(value, { media = false, empty = true } = {}) {
  if (value === '' && empty) return true;
  if (typeof value !== 'string' || value.length > 2500 || /[\u0000-\u0020<>"`\\]/.test(value)) return false;
  if (/^https:\/\//i.test(value)) {
    try { const u = new URL(value); return !!u.hostname && !u.username && !u.password; } catch { return false; }
  }
  if (!media && /^(mailto:[^@\s]+@[^@\s]+|#[\w-]+)$/.test(value)) return true;
  if (/^[\w/.-]+$/.test(value) && !value.startsWith('//') && !value.split('/').some(p => p === '..' || p === '.')) return true;
  return false;
}
export function youtubeEmbed(value) {
  if (!value) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const host = u.hostname.replace(/^www\./, '');
    if (!['youtu.be', 'youtube.com', 'm.youtube.com', 'youtube-nocookie.com'].includes(host)) return null;
    const id = host === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v') || (/^\/(embed|shorts)\//.test(u.pathname) ? u.pathname.split('/')[2] : null);
    if (id && id !== 'videoseries' && /^[\w-]{11}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
    const list = u.searchParams.get('list');
    if (list && /^[\w-]{1,100}$/.test(list)) return `https://www.youtube-nocookie.com/embed/videoseries?list=${list}`;
  } catch { /* Invalid input never becomes iframe HTML. */ }
  return null;
}
export function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
export function assetUrl(value, base = '/JaJaSite/') {
  if (!value) return '';
  if (/^https:\/\//i.test(value) || value.startsWith('#') || value.startsWith('mailto:')) return value;
  const prefix = base.replace(/\/$/, '') + '/';
  return value.startsWith(prefix) ? value : prefix + value.replace(/^\//, '');
}
// Resolve image display URLs only. Keep source content and resource links intact.
export function imageUrl(value, base = '/JaJaSite/') {
  const source = typeof value === 'string' ? value.trim() : '';
  if (!source || !safeUrl(source, { media: true, empty: false })) return '';
  try {
    const url = new URL(source);
    if (url.hostname === 'drive.google.com' && url.pathname !== '/thumbnail') {
      const file = /^\/file\/d\/([\w-]+)(?:\/|$)/.exec(url.pathname)?.[1];
      const id = file || (/^\/(open|uc)\/?$/.test(url.pathname) ? url.searchParams.get('id') : null);
      if (id && /^[\w-]{1,200}$/.test(id)) {
        const thumbnail = new URL('https://drive.google.com/thumbnail');
        thumbnail.searchParams.set('id', id);
        const key = url.searchParams.get('resourcekey');
        if (key) thumbnail.searchParams.set('resourcekey', key);
        return thumbnail.href;
      }
    }
  } catch { /* Local image paths are resolved against Astro's base below. */ }
  return assetUrl(source, base);
}
export function resolveHeroBackground(hero, base = '/JaJaSite/') {
  const background = hero?.background;
  if (background?.type === 'image') {
    const image = imageUrl(background.image, base);
    const opacity = value => Number.isFinite(value) && value >= 0 && value <= 100 ? value / 100 : 1;
    if (image) return { type: 'image', image, color: '', imageOpacity: opacity(background.imageOpacity), overlayOpacity: opacity(background.overlayOpacity) };
  }
  if (background?.type === 'color' && /^#[0-9a-f]{6}$/i.test(background.color)) return { type: 'color', image: '', color: background.color };
  // Default deliberately has no stored color or background CSS override.
  return { type: 'default', image: '', color: '' };
}
export function spotlightMediaSignature(entry, project) {
  return JSON.stringify([entry.projectId, entry.mediaType, entry.mediaUrl || '', entry.poster || '', entry.playbackRate ?? 1, project.cover || '', project.coverAlt || project.title || '', project.coverPosition || 'center', (project.gallery || []).map(image => [image.url, image.alt, image.caption || ''])]);
}
export function resolveRedmarkTheme(value) {
  const background = typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : '#fbe8e8';
  const channels = background.slice(1).match(/../g).map(hex => { const s = parseInt(hex, 16) / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  const light = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722 > .35;
  return { background, title: light ? '#4e303b' : '#fff5f7', text: light ? '#694e54' : '#f1e4e7', accent: light ? '#914e5e' : '#ffd0da', border: light ? '#d7b0b5' : '#9c7180' };
}
export function assertSavedYouTubeSettings(requested, saved) {
  const same = (a, b) => (a ?? 1) === (b ?? 1);
  let matches = !!saved;
  if (requested.kind === 'home') {
    if (requested.content.spotlight.thumbnailDelay !== undefined && requested.content.spotlight.thumbnailDelay !== saved?.content?.spotlight?.thumbnailDelay) matches = false;
    for (const slide of requested.content.spotlight.slides) {
      const result = saved?.content?.spotlight?.slides?.find(item => item.id === slide.id);
      if (!result || !same(slide.playbackRate, result.playbackRate)) matches = false;
    }
  } else {
    if (requested.kind === 'project' && !same(requested.metadata?.youtubePlaybackRate, saved?.metadata?.youtubePlaybackRate)) matches = false;
    for (const section of requested.sections || []) for (const block of section.blocks) {
      if (block.type !== 'youtube') continue;
      const result = saved?.sections?.flatMap(item => item.blocks).find(item => item.id === block.id);
      if (!result || !same(block.playbackRate, result.playbackRate)) matches = false;
    }
  }
  if (!matches) throw new Error('Video settings were not confirmed in the saved content. Your draft is retained. Restart pnpm run dev, reload, and restore your draft before saving again.');
}
export function spotlightPreviewIndex(entries, activeId, previousIndex = 0) {
  const retained = entries.findIndex(entry => entry.id === activeId);
  return retained >= 0 ? retained : Math.max(0, Math.min(previousIndex, entries.length - 1));
}
// One cancellable, visibility-aware intro clock per Spotlight (not per slide).
export function createSpotlightIntro({ onPhase, onReady, now = () => performance.now(), setTimer = setTimeout, clearTimer = clearTimeout }) {
  let phase = 'intro', remaining = 0, fade = 350, hold = 0, visible = false, timer, started = 0, disposed = false;
  const pause = () => {
    if (timer !== undefined) { clearTimer(timer); remaining = Math.max(0, remaining - (now() - started)); timer = undefined; }
  };
  const schedule = () => {
    if (disposed || !visible || phase === 'ready' || timer !== undefined) return;
    started = now();
    timer = setTimer(() => {
      timer = undefined;
      if (disposed) return;
      if (phase === 'intro') { phase = 'fading'; remaining = fade; onPhase(phase); schedule(); }
      else if (phase === 'fading' && hold > 0) { phase = 'holding'; remaining = hold; onPhase(phase); schedule(); }
      else { phase = 'ready'; onPhase(phase); onReady(); }
    }, remaining);
  };
  return {
    get phase() { return phase; },
    start(seconds, fadeMs = 350, holdSeconds = 0) {
      pause(); phase = 'intro'; remaining = (Number.isFinite(seconds) ? Math.max(0, Math.min(60, seconds)) : 3) * 1000;
      hold = (Number.isFinite(holdSeconds) ? Math.max(0, Math.min(60, holdSeconds)) : 0) * 1000;
      fade = fadeMs; onPhase(phase); schedule();
    },
    setVisible(value) { if (!value) pause(); visible = value; schedule(); },
    skipCaptions() {
      if (disposed || phase !== 'intro') return;
      pause(); phase = 'fading'; remaining = fade; onPhase(phase); schedule();
    },
    finish() { pause(); remaining = phase === 'holding' ? 0 : fade; hold = 0; phase = 'fading'; onPhase(phase); schedule(); },
    cancel() { pause(); phase = 'ready'; },
    dispose() { pause(); disposed = true; },
  };
}
// A deliberately small Markdown dialect. Raw HTML is always text, never executable.
function inline(text, base) {
  const tokens = [];
  const token = html => `\u0000${tokens.push(html) - 1}\u0000`;
  let s = text.replace(/`([^`\n]+)`/g, (_, code) => token(`<code>${escapeHtml(code)}</code>`));
  s = s.replace(/(!?)\[([^\]\n]*)\]\(([^\s)]+)\)/g, (all, image, label, url) => {
    if (!safeUrl(url, { media: !!image, empty: false })) return all;
    const href = escapeHtml(image ? imageUrl(url, base) : assetUrl(url, base));
    return token(image ? `<img src="${href}" alt="${escapeHtml(label)}" loading="lazy">` : `<a href="${href}"${url.startsWith('https:') ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(label)}</a>`);
  });
  s = escapeHtml(s).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_\n]+)__/g, '<strong>$1</strong>').replace(/\*([^*\n]+)\*/g, '<em>$1</em>').replace(/_([^_\n]+)_/g, '<em>$1</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => tokens[Number(i)] || '');
}
export function richText(markdown = '', base = '/JaJaSite/', quoteDepth = 0) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let out = '', paragraph = [], list = '', fence = false, code = [], quote = [];
  const flushParagraph = () => { if (paragraph.length) out += `<p>${paragraph.map(s => inline(s, base)).join('<br>')}</p>`; paragraph = []; };
  const closeList = () => { if (list) out += `</${list}>`; list = ''; };
  const flushQuote = () => { if (quote.length) { out += `<blockquote class="editor-blockquote">${richText(quote.join('\n'), base, quoteDepth + 1)}</blockquote>`; quote = []; } };
  for (const line of lines) {
    if (/^```/.test(line)) {
      flushQuote(); flushParagraph(); closeList();
      if (fence) { out += `<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`; code = []; }
      fence = !fence; continue;
    }
    if (fence) { code.push(line); continue; }
    const quoted = quoteDepth < 32 && /^>(?:[ \t](.*)|$)/.exec(line);
    if (quoted) { flushParagraph(); closeList(); quote.push(quoted[1] || ''); continue; }
    flushQuote();
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const item = /^\s*(?:([-*+])|\d+[.)])\s+(.+)$/.exec(line);
    if (!line.trim()) { flushParagraph(); closeList(); }
    else if (heading) { flushParagraph(); closeList(); const level = Math.max(3, heading[1].length); out += `<h${level}>${inline(heading[2], base)}</h${level}>`; }
    else if (item) { flushParagraph(); const tag = item[1] ? 'ul' : 'ol'; if (list !== tag) { closeList(); out += `<${tag}>`; list = tag; } out += `<li>${inline(item[2], base)}</li>`; }
    else { closeList(); paragraph.push(line); }
  }
  flushQuote(); flushParagraph(); closeList();
  if (fence) out += `<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`;
  return out;
}
export function setMediaColumns(block, columns) {
  if (!['image', 'imageText'].includes(block.type) || ![1, 2, 3, 4].includes(columns)) throw new Error('Choose 1, 2, 3, or 4 image columns.');
  block.columns = columns;
  block.additionalMedia ??= [];
  while (block.additionalMedia.length < columns - 1) block.additionalMedia.push({ src: '', alt: '', caption: '', text: '', focalX: 50, focalY: 50 });
  // Reducing columns hides additional items; it never discards their content.
}
export function renderBlock(block, base = '/JaJaSite/') {
  const e = escapeHtml, b = block;
  const image = item => item.src ? `<figure><img src="${e(imageUrl(item.src, base))}" alt="${e(item.alt)}" loading="lazy" referrerpolicy="no-referrer" style="object-position:${Number(item.focalX ?? 50)}% ${Number(item.focalY ?? 50)}%">${item.caption ? `<figcaption>${e(item.caption)}</figcaption>` : ''}</figure>` : '';
  let body = '';
  if (b.type === 'paragraph') body = richText(b.text, base);
  if (b.type === 'heading') body = `<h${b.level || 3}>${e(b.text)}</h${b.level || 3}>`;
  if (b.type === 'list') { const tag = b.ordered ? 'ol' : 'ul'; body = `<${tag}>${b.items.map(t => `<li>${inline(t, base)}</li>`).join('')}</${tag}>`; }
  const columns = [1, 2, 3, 4].includes(b.columns) ? b.columns : 1;
  const mediaItems = [b, ...(b.additionalMedia || [])].slice(0, columns);
  const mediaGrid = render => `<div class="editor-media-grid" data-media-columns="${columns}" style="--media-columns:${columns}">${mediaItems.map(item => `<div class="editor-media-item">${render(item)}</div>`).join('')}</div>`;
  if (b.type === 'image') body = columns === 1 ? image(b) : mediaGrid(image);
  if (b.type === 'youtube') { const url = youtubeEmbed(b.url); body = url ? `<figure><div class="editor-video"><iframe src="${e(url)}" data-project-youtube="${e(url)}" data-youtube-playback-rate="${e(b.playbackRate ?? 1)}" title="${e(b.caption || 'Project video')}" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>${b.caption ? `<figcaption>${e(b.caption)}</figcaption>` : ''}</figure>` : ''; }
  if (b.type === 'gallery') body = `<div class="editor-gallery">${b.images.map(image).join('')}</div>`;
  if (b.type === 'imageText') {
    const pair = item => `<div class="editor-image-text">${image(item)}<div>${richText(item.text, base)}</div></div>`;
    body = columns === 1 ? pair(b) : mediaGrid(pair);
  }
  if (b.type === 'divider') body = '<hr>';
  if (b.type === 'code') body = `<pre><code class="language-${e(b.language || 'text')}">${e(b.text)}</code></pre>`;
  const ratio = (b.ratio || '50/50').split('/').map(Number);
  return `<div class="content-block layout-${e(b.layout || 'full')} size-${e(b.size || 'large')} aspect-${e(b.aspect || 'natural')} align-${e(b.align || 'center')}" data-content-block="${e(b.id)}" style="--image-column:${ratio[0]}fr;--text-column:${ratio[1]}fr">${body}</div>`;
}
export function renderSections(sections, base = '/JaJaSite/') {
  return sections.filter(s => s.visible !== false).map(s => `<section class="content-section" data-content-section="${escapeHtml(s.id)}">${s.title ? `<h2>${escapeHtml(s.title)}</h2>` : ''}${s.blocks.map(b => renderBlock(b, base)).join('')}</section>`).join('');
}
export function newBlock(type, id) {
  return { id, type, text: '', level: 3, items: [], ordered: false, src: '', alt: '', caption: '', url: '', images: [], layout: type === 'gallery' ? 'gallery2' : type === 'imageText' ? 'imageLeft' : 'full', ratio: '50/50', align: 'center', size: 'large', aspect: 'natural', language: 'text', focalX: 50, focalY: 50 };
}
const fail = message => { throw new Error(message); };
const object = (v, label) => { if (!v || typeof v !== 'object' || Array.isArray(v)) fail(`${label} must be an object.`); };
const text = (v, label, max = 500, required = false) => { if (typeof v !== 'string' || v.length > max || (required && !v.trim())) fail(`${label} must be ${required ? 'nonempty ' : ''}text (up to ${max} characters).`); };
const one = (v, options, label) => { if (!options.includes(v)) fail(`Invalid ${label}.`); };
const url = (v, label, media = false) => { if (!safeUrl(v, { media })) fail(`Invalid ${label}; use HTTPS or a local site path.`); };
const flag = (v, label) => { if (typeof v !== 'boolean') fail(`${label} must be true or false.`); };
const array = (v, label, max = 100) => { if (!Array.isArray(v) || v.length > max) fail(`${label} exceeds its limit or is not a list.`); };
function identity(v, seen) { text(v, 'ID', 100, true); if (!/^[\w-]+$/.test(v) || seen.has(v)) fail('Every ID must be unique and contain only letters, numbers, - or _.'); seen.add(v); }
function imageFields(b) {
  url(b.src, 'image source', true); text(b.alt, 'image alternative text', 1000); text(b.caption ?? '', 'caption', 2000);
  for (const key of ['focalX', 'focalY']) if (b[key] !== undefined && (!Number.isFinite(b[key]) || b[key] < 0 || b[key] > 100)) fail('Focal point must be between 0 and 100.');
}
export function validateSections(sections) {
  array(sections, 'Sections', 80); const seen = new Set(); let count = 0;
  for (const s of sections) {
    object(s, 'Section'); identity(s.id, seen); text(s.title, 'Section title', 300); flag(s.visible, 'Section visibility'); array(s.blocks, 'Blocks', 200);
    for (const b of s.blocks) {
      if (++count > 800) fail('Too many blocks.'); object(b, 'Block'); identity(b.id, seen); one(b.type, blockTypes, 'block type');
      if (b.layout !== undefined) one(b.layout, layouts, 'layout');
      if (b.ratio !== undefined) one(b.ratio, ratios, 'column ratio');
      if (b.align !== undefined) one(b.align, ['left', 'center', 'right'], 'alignment');
      if (b.size !== undefined) one(b.size, ['small', 'medium', 'large'], 'size');
      if (b.aspect !== undefined) one(b.aspect, ['natural', 'square', 'video', 'portrait'], 'aspect ratio');
      if (['paragraph', 'heading', 'code', 'imageText'].includes(b.type)) text(b.text, 'Block text', 50000);
      if (b.type === 'heading') one(b.level, [3, 4, 5, 6], 'heading level');
      if (b.type === 'code') { text(b.language ?? 'text', 'Code language', 30); if (!/^[\w+-]*$/.test(b.language || 'text')) fail('Invalid code language.'); }
      if (b.type === 'list') { array(b.items, 'List items', 300); b.items.forEach(i => text(i, 'List item', 5000)); flag(b.ordered, 'Numbered list'); }
      if (['image', 'imageText'].includes(b.type)) {
        imageFields(b);
        if (b.columns !== undefined) one(b.columns, [1, 2, 3, 4], 'image column count');
        if (b.additionalMedia !== undefined) {
          array(b.additionalMedia, 'Additional image items', 3);
          for (const item of b.additionalMedia) { object(item, 'Image item'); imageFields(item); if (item.text !== undefined) text(item.text, 'Image item text', 50000); }
        }
      }
      if (b.type === 'gallery') { array(b.images, 'Gallery images', 30); b.images.forEach(imageFields); }
      if (b.type === 'youtube') { if (b.url && !youtubeEmbed(b.url)) fail('Enter a valid YouTube video or playlist URL.'); text(b.caption ?? '', 'Caption', 2000); if (b.playbackRate !== undefined && ![0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].includes(b.playbackRate)) fail('Invalid YouTube playback speed.'); }
    }
  }
  return sections;
}
export function validateMetadata(m) {
  object(m, 'Project metadata');
  text(m.title, 'Project title', 300, true); text(m.description, 'Description', 3000); one(m.projectCategory, categoryIds, 'category');
  array(m.technologies, 'Technologies', 80); m.technologies.forEach(t => text(t, 'Technology', 100, true));
  url(m.cover, 'Cover', true); text(m.coverAlt, 'Cover alternative text', 1000);
  text(m.coverPosition ?? 'center', 'Cover position', 50);
  if (!/^(center|top|bottom|left|right|\d{1,3}% \d{1,3}%)$/.test(m.coverPosition || 'center')) fail('Invalid cover focal point.');
  if (m.youtubeUrl && !youtubeEmbed(m.youtubeUrl)) fail('Invalid project YouTube URL.');
  if (m.youtubePlaybackRate !== undefined && ![0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].includes(m.youtubePlaybackRate)) fail('Invalid project YouTube playback speed.');
  for (const k of ['featured', 'showOnHome', 'draft']) flag(m[k], k);
  if (m.flagship !== undefined) flag(m.flagship, 'Flagship Project');
  if (m.redmark !== undefined) flag(m.redmark, 'Redmark');
  if (!Number.isFinite(m.order) || m.order < 0 || m.order > 100000) fail('Invalid project order.');
  return m;
}
export function validateHome(h) {
  if (h?.projectAppearance !== undefined) { object(h.projectAppearance, 'Project appearance'); if (!/^#[0-9a-f]{6}$/i.test(h.projectAppearance.redmarkColor)) fail('Choose a valid Redmark color (#RRGGBB).'); }
  object(h, 'Homepage'); object(h.hero, 'Hero');
  for (const key of ['eyebrow', 'headline', 'name', 'description', 'portraitCaption']) text(h.hero[key], `Hero ${key}`, 3000);
  imageFields({ src: h.hero.portrait, alt: h.hero.portraitAlt, focalX: h.hero.focalX, focalY: h.hero.focalY });
  if (h.hero.background !== undefined) {
    const background = h.hero.background; object(background, 'Hero background');
    one(background.type, ['default', 'image', 'color'], 'Hero background type');
    if (background.type === 'image') {
      url(background.image === undefined ? '' : background.image, 'Hero background image', true);
      for (const key of ['imageOpacity', 'overlayOpacity']) if (background[key] !== undefined && (!Number.isFinite(background[key]) || background[key] < 0 || background[key] > 100)) fail('Hero image opacity and overlay strength must be numbers between 0 and 100.');
    }
    if (background.type === 'color' && !/^#[0-9a-f]{6}$/i.test(background.color)) fail('Choose a valid Hero background color.');
  }
  array(h.hero.buttons, 'Hero buttons', 12); const seen = new Set();
  h.hero.buttons.forEach(b => { identity(b.id, seen); text(b.label, 'Button label', 100, true); url(b.url, 'Button URL'); flag(b.visible, 'Button visibility'); });
  for (const key of ['eyebrow', 'title', 'description', 'badge']) text(h.spotlight[key], `Spotlight ${key}`, 2000);
  array(h.spotlight.slides, 'Spotlight slides', 30);
  if (h.spotlight.captionDelay !== undefined && (!Number.isFinite(h.spotlight.captionDelay) || h.spotlight.captionDelay < 0 || h.spotlight.captionDelay > 60)) fail('Caption delay must be between 0 and 60 seconds.');
  if (h.spotlight.thumbnailDelay !== undefined && (!Number.isFinite(h.spotlight.thumbnailDelay) || h.spotlight.thumbnailDelay < 0 || h.spotlight.thumbnailDelay > 60)) fail('Thumbnail delay must be between 0 and 60 seconds.');
  h.spotlight.slides.forEach(s => {
    identity(s.id, seen); text(s.projectId, 'Project ID', 150, true); flag(s.visible, 'Slide visibility');
    for (const k of ['headline', 'subtitle', 'category', 'focus']) text(s[k], `Slide ${k}`, 2000);
    one(s.mediaType, ['project', 'image', 'video', 'youtube'], 'media type');
    if (s.playbackRate !== undefined && ![0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].includes(s.playbackRate)) fail('Invalid YouTube playback speed.');
    if (s.poster) url(s.poster, 'Video thumbnail', true);
    if (s.toolbarTitle !== undefined) text(s.toolbarTitle, 'Toolbar project title', 2000);
    if (s.mediaType === 'youtube') { if (!youtubeEmbed(s.mediaUrl)) fail('Invalid Spotlight YouTube URL.'); } else url(s.mediaUrl, 'Slide media', true);
    if (s.mediaType === 'video' && (s.mediaUrl.startsWith('https:') || !/\.(mp4|webm)$/i.test(s.mediaUrl))) fail('Choose an existing local MP4 or WebM video.');
  });
  text(h.timelineTitle, 'Timeline heading', 300); array(h.timeline, 'Timeline', 40);
  h.timeline.forEach(t => { identity(t.id, seen); for (const k of ['date', 'title', 'detail']) text(t[k], `Timeline ${k}`, 1000); one(t.icon, icons, 'timeline icon'); flag(t.visible, 'Timeline visibility'); });
  for (const key of ['eyebrow', 'title']) text(h.featured[key], `Featured ${key}`, 300);
  array(h.featured.projects, 'Featured projects', 40); const featuredIds = new Set();
  h.featured.projects.forEach(p => { identity(p.projectId, featuredIds); for (const k of ['title', 'description']) text(p[k], `Featured ${k}`, 3000); url(p.cover, 'Featured cover', true); flag(p.visible, 'Featured visibility'); });
  return h;
}
