import { readFile, writeFile, mkdir, rename, readdir, lstat, realpath, unlink, access } from 'node:fs/promises';
import { resolve, relative, dirname, extname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import * as yaml from 'js-yaml';
import { newBlock, validateSections, validateMetadata, validateHome } from '../../src/editor/model.mjs';

export const revision = value => createHash('sha256').update(value).digest('hex');
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reserved = new Set(['about', 'projects', 'admin', 'author', 'tag', 'feed', '404', 'page-backup', 'index', 'src', 'uploads']);
const metadataKeys = ['title', 'description', 'projectCategory', 'technologies', 'cover', 'coverAlt', 'coverPosition', 'youtubeUrl', 'youtubePlaybackRate', 'flagship', 'redmark', 'showOnHome', 'draft', 'order'];
const metadataOnly = input => Object.fromEntries(metadataKeys.filter(key => input[key] !== undefined).map(key => [key, input[key]]));
export function validSlug(id) { return typeof id === 'string' && id.length < 120 && slugPattern.test(id) && !reserved.has(id); }
export function splitMarkdown(source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source);
  if (!match) throw new Error('The existing Markdown frontmatter could not be read. No changes were written.');
  return { data: yaml.load(match[1], { schema: yaml.JSON_SCHEMA }), body: source.slice(match[0].length) };
}
// JSON is a YAML subset. Explicit JSON scalars keep empty strings distinct from
// null across js-yaml and Astro's frontmatter parser, without altering the body.
function encodeMarkdown(data, body) { return `---\n${JSON.stringify(data, null, 2)}\n---\n${body}`; }
export function importSections(body, prefix) {
  const sections = []; let section; let buffer = []; let inFence = false;
  const nextId = (type, index) => `legacy-${revision(prefix).slice(0, 10)}-${type}-${index}`;
  const flush = () => {
    let text = buffer.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim(); buffer = [];
    if (!text) return;
    if (!section) { section = { id: nextId('section', sections.length), title: '', visible: true, blocks: [] }; sections.push(section); }
    // Preserve the existing trusted architecture illustration as an editable image.
    const figure = /<figure\b[^>]*>[\s\S]*?<\/figure>/gi;
    let last = 0;
    const paragraph = value => { if (value.trim()) section.blocks.push({ ...newBlock('paragraph', nextId('block', sections.reduce((n,s) => n+s.blocks.length,0))), text: value.trim() }); };
    for (const match of text.matchAll(figure)) {
      paragraph(text.slice(last, match.index));
      const src = /<img\b[^>]*\bsrc="([^"]+)"/.exec(match[0])?.[1];
      if (src) section.blocks.push({ ...newBlock('image', nextId('block', sections.reduce((n,s) => n+s.blocks.length,0))), src, alt: /\balt="([^"]*)"/.exec(match[0])?.[1] || '', caption: /<figcaption>([\s\S]*?)<\/figcaption>/.exec(match[0])?.[1].replace(/<[^>]+>/g, '') || '' });
      else paragraph(match[0]);
      last = match.index + match[0].length;
    }
    paragraph(text.slice(last));
  };
  for (const line of body.replace(/\r\n/g, '\n').split('\n')) {
    if (/^```/.test(line)) inFence = !inFence;
    const heading = !inFence && /^##\s+(.+)$/.exec(line);
    if (heading) { flush(); section = { id: nextId('section', sections.length), title: heading[1], visible: true, blocks: [] }; sections.push(section); }
    else buffer.push(line);
  }
  flush(); return sections;
}
export function createStorage(root, base = '/JaJaSite/') {
  root = resolve(root);
  const homePath = 'src/data/home.json', aboutPath = 'src/data/about.md';
  let serial = Promise.resolve();
  async function safePath(path, createParents = false) {
    const target = resolve(root, path);
    if (!relative(root, target) || relative(root, target).startsWith('..')) throw new Error('Invalid content path.');
    let current = root;
    for (const part of relative(root, target).split(/[\\/]/).slice(0, -1)) {
      current = join(current, part);
      if (createParents) await mkdir(current, { recursive: false }).catch(e => { if (e.code !== 'EEXIST') throw e; });
      if ((await lstat(current)).isSymbolicLink() || relative(root, await realpath(current)).startsWith('..')) throw new Error('Symlink content directories are not writable.');
    }
    try { if ((await lstat(target)).isSymbolicLink()) throw new Error('Symlink content files are not writable.'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    return target;
  }
  const read = async path => readFile(await safePath(path), 'utf8');
  const exists = async path => { try { await access(await safePath(path)); return true; } catch { return false; } };
  const projectPath = id => { if (!validSlug(id)) throw new Error('Invalid or reserved project slug.'); return `src/content/posts/${id}.md`; };
  async function transaction(changes) {
    const backup = `.jaja-editor/backups/${Date.now()}-${randomUUID()}`;
    const originals = [];
    for (const [path] of changes) originals.push([path, await exists(path) ? await read(path) : null]);
    for (const [path, source] of originals) if (source !== null) await writeFile(await safePath(`${backup}/${path}`, true), source, { flag: 'wx' });
    await writeFile(await safePath(`${backup}/manifest.json`, true), JSON.stringify({ files: originals.map(([path, source]) => ({ path, existed: source !== null })) }, null, 2));
    async function atomic(path, source) {
      const target = await safePath(path, true); const temporary = `${target}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, source, { flag: 'wx', mode: 0o600 });
        // Windows scanners/watchers can briefly hold an otherwise writable file.
        // Retry the same atomic rename; never unlink or weaken permissions.
        for (let attempt = 0; ; attempt++) {
          try { await rename(temporary, target); break; }
          catch (error) {
            if (process.platform !== 'win32' || !['EPERM', 'EBUSY'].includes(error.code) || attempt >= 5) throw error;
            await new Promise(resolve => setTimeout(resolve, 25 * 2 ** attempt));
          }
        }
      }
      finally { await unlink(temporary).catch(() => {}); }
    }
    try { for (const [path, source] of changes) await atomic(path, source); }
    catch (error) {
      for (const [path, source] of originals) {
        if (source !== null) await atomic(path, source);
        else await unlink(await safePath(path)).catch(() => {});
      }
      throw error;
    }
    return backup;
  }
  function locked(action) { const pending = serial.then(action); serial = pending.catch(() => {}); return pending; }
  async function projects() {
    const directory = await safePath('src/content/posts/.list');
    const home = JSON.parse(await read(homePath));
    const entries = [];
    for (const file of await readdir(dirname(directory))) {
      if (!file.endsWith('.md') || !validSlug(file.slice(0, -3))) continue;
      const { data } = splitMarkdown(await read(`src/content/posts/${file}`));
      if (!data.projectCategory) continue;
      const id = file.slice(0, -3);
      entries.push({ id, title: data.title, description: data.description || '', technologies: data.technologies || [], cover: data.cover || '', coverAlt: data.coverAlt || data.title, coverPosition: data.coverPosition || 'center', gallery: data.gallery || [], youtubeUrl: data.youtubeUrl || '', draft: !!data.draft, flagship: !!data.flagship, redmark: !!data.redmark, featured: home.featured.projects.some(p => p.projectId === id && p.visible), category: data.projectCategory });
    }
    return entries;
  }
  async function load(kind, id) {
    const path = kind === 'home' ? homePath : kind === 'about' ? aboutPath : kind === 'project' ? projectPath(id) : null;
    if (!path) throw new Error('Unknown document kind.');
    const source = await read(path);
    if (kind === 'home') return { kind, id: 'home', revision: revision(source), content: JSON.parse(source) };
    const { data, body } = splitMarkdown(source);
    if (kind === 'project' && !data.projectCategory) throw new Error('Only portfolio projects can be edited.');
    const homeSource = await read(homePath); const home = JSON.parse(homeSource);
    return { kind, id: kind === 'about' ? 'about' : id, revision: revision(source), homeRevision: revision(homeSource), title: kind === 'about' ? data.editorTitle || 'About Me' : data.title,
      projectAppearance: kind === 'project' ? { redmarkColor: home.projectAppearance?.redmarkColor || '#fbe8e8' } : undefined,
      metadata: kind === 'project' ? { title: data.title, description: data.description || '', projectCategory: data.projectCategory, technologies: data.technologies || [], cover: data.cover || '', coverAlt: data.coverAlt || '', coverPosition: data.coverPosition || 'center', youtubeUrl: data.youtubeUrl || '', youtubePlaybackRate: data.youtubePlaybackRate ?? 1, flagship: !!data.flagship, redmark: !!data.redmark, featured: home.featured.projects.some(p => p.projectId === id && p.visible), showOnHome: !!data.showOnHome, draft: !!data.draft, order: data.order ?? 100 } : undefined,
      sections: data.editorSections || importSections(body, path), migrated: !!data.editorSections };
  }
  async function verifyHome(content) {
    validateHome(content);
    const ids = new Set((await projects()).map(p => p.id));
    for (const entry of [...content.spotlight.slides, ...content.featured.projects]) if (!ids.has(entry.projectId)) throw new Error(`Project does not exist: ${entry.projectId}`);
    for (const s of content.spotlight.slides) if (s.mediaType === 'video') {
      const path = s.mediaUrl.startsWith(base) ? s.mediaUrl.slice(base.length) : s.mediaUrl.replace(/^\//, '');
      if (!await exists(`public/${path}`)) throw new Error('The selected local video does not exist.');
    }
  }
  async function save(document) { return locked(async () => {
    const current = await load(document.kind, document.id);
    if (document.revision !== current.revision) throw Object.assign(new Error('This page changed on disk. Reload the editor before saving; your draft has not been overwritten.'), { status: 409 });
    const changes = [];
    if (document.kind === 'home') { await verifyHome(document.content); changes.push([homePath, JSON.stringify(document.content, null, 2) + '\n']); }
    else {
      validateSections(document.sections);
      const path = document.kind === 'about' ? aboutPath : projectPath(document.id);
      const { data, body } = splitMarkdown(await read(path));
      data.editorSections = document.sections;
      if (document.kind === 'about') { if (typeof document.title !== 'string' || document.title.length > 300 || !document.title.trim()) throw new Error('Enter an About title.'); data.editorTitle = document.title; }
      else {
        validateMetadata(document.metadata);
        const { featured } = document.metadata;
        const metadata = metadataOnly(document.metadata);
        if (data.projectCategory !== metadata.projectCategory) data.tags = [...new Set([metadata.projectCategory, ...(data.tags || []).filter(t => !['robotics', 'software', 'embedded'].includes(t))])];
        Object.assign(data, metadata); if (!data.youtubeUrl) delete data.youtubeUrl;
        const homeSource = await read(homePath); const home = JSON.parse(homeSource);
        let homeChanged = false;
        const previous = home.featured.projects.find(p => p.projectId === document.id);
        const wasFeatured = !!previous?.visible;
        if (featured !== wasFeatured) {
          if (document.homeRevision !== revision(homeSource)) throw Object.assign(new Error('Homepage Featured selection changed. Reload before saving.'), { status: 409 });
          if (previous) previous.visible = featured;
          else if (featured) home.featured.projects.push({ projectId: document.id, title: '', description: '', cover: '', visible: true });
          homeChanged = true;
        }
        if (document.projectAppearanceChanged === true) {
          const color = document.projectAppearance?.redmarkColor;
          if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Choose a valid Redmark color (#RRGGBB).');
          if (document.homeRevision !== revision(homeSource)) throw Object.assign(new Error('Shared project colors changed on disk. Reload before saving; your draft is retained.'), { status: 409 });
          home.projectAppearance = { ...home.projectAppearance, redmarkColor: color };
          homeChanged = true;
        }
        if (homeChanged) changes.push([homePath, JSON.stringify(home, null, 2) + '\n']);
      }
      // The original Markdown body is retained byte-for-byte after frontmatter.
      changes.push([path, encodeMarkdown(data, body)]);
    }
    const backup = await transaction(changes);
    return { document: await load(document.kind, document.id), backup };
  }); }
  async function create(input) { return locked(async () => {
    const id = input.id, path = projectPath(id);
    if (await exists(path)) throw Object.assign(new Error('That slug already exists.'), { status: 409 });
    validateMetadata(input.metadata); validateSections(input.sections || []);
    const { featured } = input.metadata;
    const metadata = metadataOnly(input.metadata);
    const data = { ...metadata, date: new Date().toISOString().slice(0, 10), dateVerified: false, author: 'jaja', tags: [metadata.projectCategory], editorSections: input.sections || [] };
    if (!data.youtubeUrl) delete data.youtubeUrl;
    const changes = [[path, encodeMarkdown(data, '')]];
    if (featured) { const home = JSON.parse(await read(homePath)); home.featured.projects.push({ projectId: id, title: '', description: '', cover: '', visible: true }); changes.push([homePath, JSON.stringify(home, null, 2) + '\n']); }
    await transaction(changes); return load('project', id);
  }); }
  async function media() {
    const found = [];
    async function walk(directory) {
      for (const file of await readdir(dirname(await safePath(`${directory}/.list`)), { withFileTypes: true })) {
        if (file.isSymbolicLink() || file.name.startsWith('.')) continue;
        const path = `${directory}/${file.name}`;
        if (file.isDirectory()) await walk(path);
        else if (/\.(png|jpe?g|webp|gif|avif|svg|mp4|webm)$/i.test(file.name)) found.push({ url: path.slice(7), name: path.slice(7), type: /\.(mp4|webm)$/i.test(file.name) ? 'video' : 'image' });
        if (found.length >= 500) return;
      }
    }
    await walk('public');
    for (const p of await projects()) if (p.cover.startsWith('https:') && !found.some(m => m.url === p.cover)) found.push({ url: p.cover, name: p.title, type: 'image' });
    return found;
  }
  async function upload(buffer, mime) {
    const formats = {
      'image/png': ['png', b => b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))],
      'image/jpeg': ['jpg', b => b[0] === 255 && b[1] === 216 && b[2] === 255],
      'image/gif': ['gif', b => /^GIF8[79]a$/.test(b.subarray(0, 6).toString())],
      'image/webp': ['webp', b => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8,12).toString() === 'WEBP'],
    };
    const format = formats[mime];
    if (!format || !format[1](buffer) || buffer.length < 12 || buffer.length > 8 * 1024 * 1024) throw new Error('Upload a PNG, JPEG, GIF, or WebP image up to 8 MB.');
    const path = `public/uploads/${randomUUID()}.${format[0]}`;
    await writeFile(await safePath(path, true), buffer, { flag: 'wx' });
    return { url: path.slice(7) };
  }
  return { root, load, save, create, projects, media, upload, capabilities: { youtubePlaybackRates: true, flagshipProjects: true, redmarkProjects: true, mediaColumns: true } };
}
