import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile, readdir, cp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createStorage, splitMarkdown, importSections } from './storage.mjs';
import { localEditorPlugin } from './server.mjs';
import { validateSections, validateHome, renderSections, richText, newBlock, youtubeEmbed, safeUrl, imageUrl } from '../../src/editor/model.mjs';

const root = resolve('.astro/editor-tests', randomUUID());
await mkdir(root, { recursive: true });
await cp('src/data', resolve(root, 'src/data'), { recursive: true });
await cp('src/content/posts', resolve(root, 'src/content/posts'), { recursive: true });
await mkdir(resolve(root, 'public'), { recursive: true });
const store = createStorage(root);
const metadata = { title: 'Editor Test', description: 'Test content only.', projectCategory: 'robotics', technologies: ['ROS 2'], cover: '', coverAlt: '', coverPosition: 'center', youtubeUrl: '', featured: false, showOnHome: false, draft: true, order: 100 };

test('safe YouTube variants, URL restrictions, and nonexecuting rich text', () => {
  for (const url of ['https://youtu.be/FapvpN5wpkc', 'https://www.youtube.com/watch?v=FapvpN5wpkc', 'https://www.youtube.com/embed/FapvpN5wpkc', 'https://www.youtube.com/shorts/FapvpN5wpkc']) assert.equal(youtubeEmbed(url), 'https://www.youtube-nocookie.com/embed/FapvpN5wpkc');
  assert.match(youtubeEmbed('https://youtube.com/playlist?list=PL-example'), /videoseries\?list=PL-example/);
  for (const url of ['javascript:alert(1)', '//evil.test/a', '../secret', '/uploads/../../config', 'https://user:secret@evil.test/a']) assert.equal(safeUrl(url), false);
  assert.equal(youtubeEmbed('https://youtube.com.evil.test/watch?v=FapvpN5wpkc'), null);
  const rendered = richText('<script>alert(1)</script> **bold** *italic* [bad](javascript:alert(1))\n\n- One\n- Two\n\n1. Number');
  assert(!rendered.includes('<script>')); assert(rendered.includes('<strong>bold</strong>')); assert(rendered.includes('<em>italic</em>')); assert(!rendered.includes('href="javascript:')); assert(rendered.includes('<ul>')); assert(rendered.includes('<ol>'));
});
test('Drive image-sharing links resolve only for display and retain original content URLs', async () => {
  const id = '13crIqDnknShLcWaorVXfxRoiGhUkQlqX';
  const share = `https://drive.google.com/file/d/${id}/view?usp=drive_link`;
  const thumbnail = `https://drive.google.com/thumbnail?id=${id}`;
  assert.equal(imageUrl(share), thumbnail);
  assert.equal(imageUrl(`https://drive.google.com/open?id=${id}`), thumbnail);
  assert.equal(imageUrl(`https://drive.google.com/uc?export=view&id=${id}`), thumbnail);
  assert.equal(imageUrl(`${share}&resourcekey=test-key`), `${thumbnail}&resourcekey=test-key`);
  assert.equal(imageUrl(thumbnail + '&sz=w1200'), thumbnail + '&sz=w1200');
  assert.equal(imageUrl('uploads/image.png', '/custom/'), '/custom/uploads/image.png');
  assert.equal(imageUrl('https://example.com/image.png'), 'https://example.com/image.png');
  assert.equal(imageUrl('javascript:alert(1)'), '');
  assert.equal(imageUrl(`https://drive.google.com.evil.test/file/d/${id}/view`), `https://drive.google.com.evil.test/file/d/${id}/view`);
  const block = { ...newBlock('image', randomUUID()), src: share, alt: 'Navigation project' };
  assert(renderSections([{ id: randomUUID(), title: 'Images', visible: true, blocks: [block] }]).includes(`src="${thumbnail}"`));
  assert(richText(`[Original resource](${share})`).includes(`href="${share}"`), 'Ordinary resource links are never rewritten.');
  const doc = await store.create({ id: 'qa-drive-sharing-image', metadata: { ...metadata, cover: share }, sections: [{ id: randomUUID(), title: 'Images', visible: true, blocks: [block] }] });
  const saved = await createStorage(root).load('project', doc.id);
  assert.equal(saved.metadata.cover, share); assert.equal(saved.sections[0].blocks[0].src, share);
});
test('all 17 project migrations preserve original bodies, stable IDs, and technical material', async () => {
  const list = await store.projects(); assert(list.length >= 17);
  for (const project of list) {
    const source = await readFile(resolve(root, `src/content/posts/${project.id}.md`), 'utf8');
    const first = await store.load('project', project.id), second = await store.load('project', project.id);
    assert.deepEqual(first.sections, second.sections); validateSections(first.sections);
    assert(first.sections.length > 0);
    const saved = await store.save(first); assert(saved.backup.startsWith('.jaja-editor/backups/'));
    const after = await readFile(resolve(root, `src/content/posts/${project.id}.md`), 'utf8');
    assert.equal(splitMarkdown(after).body, splitMarkdown(source).body);
    if (project.id === 'fast-livo2-slam-global-relocalization') assert(first.sections.some(s => s.blocks.some(b => b.type === 'image' && b.src.includes('fast-livo2-concept.svg'))));
  }
});
test('section edits, layout presets, ordering, duplication, visibility, and conflicts persist across storage restart', async () => {
  const doc = await store.load('project', 'autonomous-tomato-harvesting'); const stale = structuredClone(doc);
  doc.sections[0].title = 'QA Overview';
  const block = { ...newBlock('imageText', randomUUID()), text: '**Robot perception**', src: 'uploads/test.png', alt: 'QA test', layout: 'imageRight', ratio: '30/70' };
  doc.sections.unshift({ id: randomUUID(), title: 'QA New Section', visible: true, blocks: [block] });
  const saved = await store.save(doc);
  const reloaded = await createStorage(root).load('project', doc.id);
  assert.equal(reloaded.sections[0].blocks[0].layout, 'imageRight'); assert.equal(reloaded.sections[0].blocks[0].ratio, '30/70');
  assert.equal(reloaded.sections[1].title, 'QA Overview'); assert.equal(saved.document.revision, reloaded.revision);
  await assert.rejects(store.save(stale), /changed on disk/);
  reloaded.sections[0].visible = false;
  assert(!renderSections(reloaded.sections).includes('QA New Section'));
  reloaded.sections[0].blocks[0].layout = 'anything;position:fixed'; await assert.rejects(store.save(reloaded), /Invalid layout/);
});
test('homepage Hero, Spotlight, timeline, Featured, and About save with version checks', async () => {
  const home = await store.load('home'); validateHome(home.content);
  home.content.hero.description = 'QA hero description'; home.content.hero.portrait = 'uploads/test.png';
  home.content.spotlight.slides.reverse(); home.content.spotlight.slides[0].headline = 'QA Spotlight'; home.content.spotlight.slides[0].mediaType = 'youtube'; home.content.spotlight.slides[0].mediaUrl = 'https://youtu.be/FapvpN5wpkc';
  home.content.timeline.unshift({ id: randomUUID(), date: 'QA', title: 'QA experience', detail: 'Test', icon: 'research', visible: true }); home.content.featured.projects.reverse();
  await store.save(home); const again = await createStorage(root).load('home');
  assert.equal(again.content.hero.description, 'QA hero description'); assert.equal(again.content.hero.portrait, 'uploads/test.png'); assert.equal(again.content.timeline[0].date, 'QA'); assert.equal(again.content.spotlight.slides[0].headline, 'QA Spotlight');
  const imageUrl = 'https://drive.google.com/thumbnail?id=1ondk1BARA9rqjXV9rQWgMWPY80q7iw43';
  again.content.spotlight.slides[0].mediaType = 'image'; again.content.spotlight.slides[0].mediaUrl = imageUrl;
  await store.save(again);
  assert.equal((await createStorage(root).load('home')).content.spotlight.slides[0].mediaUrl, imageUrl, 'External image URL is preserved on disk across reloads.');
  const about = await store.load('about'); about.title = 'QA About'; about.sections[0].blocks[0].text += '\n\nQA About addition'; await store.save(about);
  assert.equal((await store.load('about')).title, 'QA About');
});
test('project creation, duplicate/reserved slug prevention, archive, and metadata allowlisting', async () => {
  await store.create({ id: 'qa-empty-optional-fields', metadata: { ...metadata, description: '', coverAlt: '' }, sections: [] });
  const empty = splitMarkdown(await readFile(resolve(root, 'src/content/posts/qa-empty-optional-fields.md'), 'utf8'));
  assert.equal(empty.data.description, ''); assert.equal(empty.data.coverAlt, '');
  const doc = await store.create({ id: 'qa-new-project', metadata: { ...metadata, draft: false, editorSections: 'not accepted', author: 'not accepted' }, sections: [{ id: randomUUID(), title: 'Overview', visible: true, blocks: [{ ...newBlock('paragraph', randomUUID()), text: 'Project body.' }] }] });
  assert.equal(doc.metadata.draft, false); assert.equal((await store.projects()).filter(p => p.id === doc.id).length, 1);
  const parsed = splitMarkdown(await readFile(resolve(root, 'src/content/posts/qa-new-project.md'), 'utf8')); assert.equal(parsed.data.author, 'jaja'); assert(Array.isArray(parsed.data.editorSections));
  await assert.rejects(store.create({ id: 'qa-new-project', metadata, sections: [] }), /already exists/);
  for (const id of ['../outside', 'about', 'projects', 'A Project', 'uploads/x']) await assert.rejects(store.create({ id, metadata, sections: [] }), /slug/);
  doc.metadata.draft = true; await store.save(doc); assert.equal((await store.load('project', doc.id)).metadata.draft, true);
});
test('file uploads validate signatures, size and type; names cannot select arbitrary files', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082', 'hex');
  const uploaded = await store.upload(png, 'image/png'); assert.match(uploaded.url, /^uploads\/[a-f0-9-]+\.png$/); assert.deepEqual(await readFile(resolve(root, 'public', uploaded.url)), png);
  assert((await store.media()).some(m => m.url === uploaded.url));
  await assert.rejects(store.upload(Buffer.from('<svg onload="alert(1)"/>'), 'image/svg+xml'), /Upload/);
  await assert.rejects(store.upload(Buffer.from('not png'), 'image/png'), /Upload/);
  await assert.rejects(store.upload(Buffer.alloc(8 * 1024 * 1024 + 1), 'image/png'), /Upload/);
});
test('authenticated local HTTP API: login, session cookie, CSRF, Origin, Host, upload, logout', async t => {
  const password = randomBytes(24).toString('base64url'); const previous = process.env.JAJASITE_ADMIN_PASSWORD; process.env.JAJASITE_ADMIN_PASSWORD = password;
  let middleware;
  localEditorPlugin({ root }).configureServer({ middlewares: { use(fn) { middleware = fn; } } });
  const server = http.createServer((req, res) => middleware(req, res, () => { res.statusCode = 404; res.end(); }));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`, url = origin + '/JaJaSite/__editor/';
  t.after(async () => { await new Promise(r => server.close(r)); if (previous === undefined) delete process.env.JAJASITE_ADMIN_PASSWORD; else process.env.JAJASITE_ADMIN_PASSWORD = previous; });
  assert.equal((await fetch(url + 'projects')).status, 401);
  assert.equal((await fetch(origin + '/__editor/session')).status, 200, 'Vite base-stripped middleware path');
  const badOrigin = await fetch(url + 'login', { method: 'POST', headers: { Origin: 'https://evil.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) }); assert.equal(badOrigin.status, 403);
  const login = await fetch(url + 'login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) }); assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie'); assert(cookie.includes('HttpOnly')); assert(cookie.includes('SameSite=Strict')); const token = (await login.json()).csrf;
  const headers = { Cookie: cookie.split(';')[0], Origin: origin, 'Content-Type': 'application/json' };
  const home = await (await fetch(url + 'document?kind=home', { headers })).json();
  assert.equal((await fetch(url + 'save', { method: 'POST', headers, body: JSON.stringify(home) })).status, 403);
  headers['X-Editor-CSRF'] = token;
  assert.equal((await fetch(url + 'save', { method: 'POST', headers, body: JSON.stringify(home) })).status, 200);
  const session = await (await fetch(url + 'session', { headers })).json(); assert.equal(session.authenticated, true);
  assert.equal((await fetch(url + 'logout', { method: 'POST', headers, body: '{}' })).status, 200);
  assert.equal((await fetch(url + 'projects', { headers })).status, 401);
});
test('password setup writes only a salted hash in a private local configuration', async () => {
  const directory = resolve(root, 'setup-fixture'); await mkdir(directory);
  const password = randomBytes(24).toString('base64url');
  const child = spawn(process.execPath, [resolve('scripts/editor/setup.mjs')], { cwd: directory, stdio: ['pipe', 'pipe', 'pipe'] });
  let output = '', first = false, second = false;
  child.stdout.on('data', chunk => {
    output += chunk.toString();
    if (!first && output.includes('input is hidden')) { first = true; child.stdin.write(password + '\n'); }
    if (!second && output.includes('Confirm password:')) { second = true; child.stdin.write(password + '\n'); }
  });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  const code = await new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', resolve); });
  assert.equal(code, 0, output);
  const source = await readFile(resolve(directory, '.jaja-editor/config.json'), 'utf8');
  const config = JSON.parse(source); assert.equal(config.hash.length, 128); assert.equal(config.salt.length, 64); assert(!source.includes(password)); assert(!output.includes(password));
});
