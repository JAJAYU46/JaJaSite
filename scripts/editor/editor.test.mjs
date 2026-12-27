import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile, readdir, cp } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { createStorage, splitMarkdown, importSections } from './storage.mjs';
import { localEditorPlugin } from './server.mjs';
import { validateSections, validateHome, renderSections, renderBlock, richText, newBlock, setMediaColumns, youtubeEmbed, safeUrl, imageUrl, resolveHeroBackground, resolveRedmarkTheme, spotlightMediaSignature, spotlightPreviewIndex, createSpotlightIntro, assertSavedYouTubeSettings } from '../../src/editor/model.mjs';

const root = resolve('.astro/editor-tests', randomUUID());
await mkdir(root, { recursive: true });
await cp('src/data', resolve(root, 'src/data'), { recursive: true });
await cp('src/content/posts', resolve(root, 'src/content/posts'), { recursive: true });
await mkdir(resolve(root, 'public'), { recursive: true });
const store = createStorage(root);
const metadata = { title: 'Editor Test', description: 'Test content only.', projectCategory: 'robotics', technologies: ['ROS 2'], cover: '', coverAlt: '', coverPosition: 'center', youtubeUrl: '', featured: false, showOnHome: false, draft: true, order: 100 };

test('Image and Image + Text support 1–4 independent columns without losing legacy or hidden content', async () => {
  for (const type of ['image', 'imageText']) {
    const block = { ...newBlock(type, randomUUID()), src: 'uploads/original.png', alt: 'Original image', caption: 'Original caption', text: '**Original text**' };
    const legacy = renderBlock(block, '/custom/');
    for (const columns of [1, 2, 3, 4]) {
      setMediaColumns(block, columns);
      block.additionalMedia.forEach((item, index) => Object.assign(item, { src: `uploads/extra-${index}.png`, alt: `Image ${index + 2}`, caption: `<caption ${index}>`, text: `**Text ${index + 2}**`, focalX: 25 + index }));
      const sections = [{ id: randomUUID(), title: 'Columns', visible: true, blocks: [block] }]; validateSections(sections);
      const html = renderSections(sections, '/custom/');
      assert.equal((html.match(/<img /g) || []).length, columns);
      assert(html.includes('/custom/uploads/original.png'));
      if (columns > 1) { assert(html.includes(`data-media-columns="${columns}"`)); assert(html.includes('&lt;caption 0&gt;')); }
      if (type === 'imageText') assert.equal((html.match(/class="editor-image-text"/g) || []).length, columns);
    }
    const additional = structuredClone(block.additionalMedia);
    setMediaColumns(block, 1); assert.deepEqual(block.additionalMedia, additional); assert.equal(renderBlock(block, '/custom/'), legacy);
    setMediaColumns(block, 4); assert.deepEqual(block.additionalMedia, additional);
    const doc = await store.create({ id: `qa-columns-${type.toLowerCase()}`, metadata, sections: [{ id: randomUUID(), title: 'Media columns', visible: true, blocks: [block] }] });
    const saved = await createStorage(root).load('project', doc.id); assert.deepEqual(saved.sections[0].blocks[0], block);
    saved.sections[0].blocks[0].columns = 1; await store.save(saved);
    const reopened = await store.load('project', doc.id); setMediaColumns(reopened.sections[0].blocks[0], 4);
    assert.deepEqual(reopened.sections[0].blocks[0].additionalMedia, additional);
  }
});

test('Multi-column image validation covers hidden items, sources, limits and focal points', () => {
  const block = { ...newBlock('imageText', randomUUID()), src: 'uploads/first.png' }; setMediaColumns(block, 4);
  const sections = [{ id: randomUUID(), title: 'Columns', visible: true, blocks: [block] }];
  for (const count of [0, 5, '2', null]) { const invalid = structuredClone(sections); invalid[0].blocks[0].columns = count; assert.throws(() => validateSections(invalid), /column count/); }
  block.columns = 1; block.additionalMedia[2].src = 'javascript:alert(1)'; assert.throws(() => validateSections(sections), /image source/);
  block.additionalMedia[2].src = ''; block.additionalMedia[2].focalX = 101; assert.throws(() => validateSections(sections), /Focal point/);
  block.additionalMedia[2].focalX = 50; block.additionalMedia.push({ src: '', alt: '', text: '' }); assert.throws(() => validateSections(sections), /Additional image items/);
  assert.throws(() => setMediaColumns(newBlock('paragraph', randomUUID()), 2), /image columns/);
});

test('Flagship opt-in and opt-out persist independently of category, body, and homepage Featured', async () => {
  const homeBefore = await readFile(resolve(root, 'src/data/home.json'), 'utf8');
  const catalog = await store.projects();
  // Normalize only the copied fixture; the user may already have chosen Flagships.
  for (const project of catalog.filter(p => p.flagship)) { const doc = await store.load('project', project.id); doc.metadata.flagship = false; await store.save(doc); }
  const chosen = [...catalog.filter(p => p.category === 'robotics').slice(0, 2), ...catalog.filter(p => p.category === 'software').slice(0, 1)];
  assert.equal(chosen.length, 3);
  for (const project of chosen) {
    const path = resolve(root, 'src/content/posts', `${project.id}.md`);
    const body = splitMarkdown(await readFile(path, 'utf8')).body;
    const doc = await store.load('project', project.id); const category = doc.metadata.projectCategory, featured = doc.metadata.featured;
    assert.equal(doc.metadata.flagship, false);
    doc.metadata.flagship = true; await store.save(doc);
    const saved = await createStorage(root).load('project', project.id);
    assert.equal(saved.metadata.flagship, true); assert.equal(saved.metadata.projectCategory, category); assert.equal(saved.metadata.featured, featured);
    assert.equal(splitMarkdown(await readFile(path, 'utf8')).body, body);
  }
  assert.equal((await store.projects()).filter(p => p.flagship).length, 3);
  const doc = await store.load('project', chosen[0].id); doc.metadata.flagship = false; await store.save(doc);
  assert.equal((await createStorage(root).load('project', doc.id)).metadata.flagship, false);
  assert.equal(splitMarkdown(await readFile(resolve(root, 'src/content/posts', `${doc.id}.md`), 'utf8')).data.flagship, false);
  assert.equal((await store.projects()).filter(p => p.flagship).length, 2);
  assert.equal(await readFile(resolve(root, 'src/data/home.json'), 'utf8'), homeBefore);
  const invalid = await store.load('project', doc.id); invalid.metadata.flagship = 'true'; await assert.rejects(store.save(invalid), /Flagship Project/);
  const created = await store.create({ id: 'qa-new-flagship', metadata: { ...metadata, flagship: true }, sections: [{ id: randomUUID(), title: 'Overview', visible: true, blocks: [{ ...newBlock('paragraph', randomUUID()), text: 'QA Flagship fixture.' }] }] }); assert.equal(created.metadata.flagship, true);
});

test('Redmark persists independently and its shared color updates atomically without overwriting concurrent edits', async () => {
  const catalog = (await store.projects()).filter(p => !p.id.startsWith('qa-'));
  const original = await store.load('home');
  const doc = await store.load('project', catalog[0].id);
  const before = await readFile(resolve(root, 'src/content/posts', `${doc.id}.md`), 'utf8');
  const originalFlagship = doc.metadata.flagship, category = doc.metadata.projectCategory;
  assert.equal(typeof doc.metadata.redmark, 'boolean');
  doc.metadata.redmark = true; doc.projectAppearance = { redmarkColor: '#f4dddd' }; doc.projectAppearanceChanged = true;
  await store.save(doc);
  let saved = await createStorage(root).load('project', doc.id);
  assert.equal(saved.metadata.redmark, true); assert.equal(saved.metadata.flagship, originalFlagship); assert.equal(saved.metadata.projectCategory, category);
  assert.equal(saved.projectAppearance.redmarkColor, '#f4dddd');
  assert.equal((await store.load('project', catalog[1].id)).projectAppearance.redmarkColor, '#f4dddd');
  const home = await store.load('home'); const withoutAppearance = structuredClone(home.content); delete withoutAppearance.projectAppearance;
  const originalContent = structuredClone(original.content); delete originalContent.projectAppearance;
  assert.deepEqual(withoutAppearance, originalContent, 'Shared color leaves Hero, timeline, and Featured content untouched.');
  assert.equal(splitMarkdown(await readFile(resolve(root, 'src/content/posts', `${doc.id}.md`), 'utf8')).body, splitMarkdown(before).body);
  saved.metadata.redmark = false; await store.save(saved); saved = await store.load('project', doc.id);
  assert.equal(saved.metadata.redmark, false);
  saved.metadata.redmark = 'true'; await assert.rejects(store.save(saved), /Redmark/);
  saved = await store.load('project', doc.id); saved.projectAppearanceChanged = true; saved.projectAppearance.redmarkColor = 'red;display:none';
  await assert.rejects(store.save(saved), /Redmark color/);
  const stale = await store.load('project', doc.id); stale.projectAppearanceChanged = true; stale.projectAppearance.redmarkColor = '#ffeedd';
  const other = await store.load('project', catalog[1].id); other.projectAppearanceChanged = true; other.projectAppearance.redmarkColor = '#fce1df'; await store.save(other);
  const beforeConflict = await readFile(resolve(root, 'src/content/posts', `${doc.id}.md`), 'utf8');
  await assert.rejects(store.save(stale), /Shared project colors changed/);
  assert.equal(await readFile(resolve(root, 'src/content/posts', `${doc.id}.md`), 'utf8'), beforeConflict);
  assert.equal((await store.load('project', doc.id)).projectAppearance.redmarkColor, '#fce1df');
  assert.equal(resolveRedmarkTheme().background, '#fbe8e8');
  assert.equal(resolveRedmarkTheme('invalid').background, '#fbe8e8');
  assert.equal(resolveRedmarkTheme('#111111').title, '#fff5f7');
  const badHome = await store.load('home'); badHome.content.projectAppearance.redmarkColor = 'transparent'; await assert.rejects(store.save(badHome), /Redmark color/);
});

test('Projects prioritizes multiple Flagships within a category, preserving existing secondary order', async () => {
  const source = await readFile('src/data/portfolio.ts', 'utf8');
  const functions = stripTypeScriptTypes(source.slice(source.indexOf('export function sortProjects')).replaceAll('export function', 'function'));
  const sort = runInNewContext(`${functions}\nsortFlagshipProjects`);
  const projects = [{ id: 'regular-first', data: { order: 1 } }, { id: 'flag-later', data: { order: 30, flagship: true } }, { id: 'flag-first', data: { order: 10, flagship: true } }, { id: 'regular-last', data: { order: 2, flagship: false } }];
  assert.deepEqual([...projects].sort(sort).map(p => p.id), ['flag-first', 'flag-later', 'regular-first', 'regular-last']);
  assert.deepEqual(projects.filter(p => !p.data.flagship).sort(sort).map(p => p.id), ['regular-first', 'regular-last']);
});

test('Save rejects outdated servers and dropped speeds without clearing drafts or reporting success', async () => {
  const source = await readFile('src/editor/client.ts', 'utf8');
  const save = stripTypeScriptTypes(source.slice(source.indexOf('async function saveChanges()'), source.indexOf('\nfunction removePencils()')));
  for (const scenario of ['old-server', 'dropped-speed', 'flag-old-server', 'flag-dropped', 'red-old-server', 'red-dropped', 'color-dropped', 'saved', 'edit-during-save']) {
    const initial = { kind: 'project', id: 'demo', revision: 'old', metadata: { youtubePlaybackRate: 1.5 }, sections: [] };
    if (scenario.startsWith('flag-')) initial.metadata.flagship = true;
    if (scenario.startsWith('red-')) initial.metadata.redmark = true;
    if (scenario === 'color-dropped') { initial.projectAppearance = { redmarkColor: '#f4dddd' }; initial.projectAppearanceChanged = true; }
    const cache = new Map([['draft', JSON.stringify(initial)]]); let writes = 0;
    const context = {
      initial, clone: structuredClone, assertSavedYouTubeSettings,
      validateSections() {}, validateMetadata() {}, updateToolbar() {},
      storage: { set: (key, value) => cache.set(key, value), remove: key => cache.delete(key) }, draftKey: () => 'draft',
      location: { reload() { assert.fail('Save must not force a reload before the user sees confirmation.'); } },
      api: async (route, payload) => {
        if (route === 'session') return scenario === 'old-server' ? {} : { capabilities: { youtubePlaybackRates: true, flagshipProjects: scenario !== 'flag-old-server', redmarkProjects: scenario !== 'red-old-server' } };
        writes++;
        if (scenario === 'edit-during-save') context.changeDuringSave();
        const document = structuredClone(payload); document.revision = 'new';
        if (scenario === 'dropped-speed') delete document.metadata.youtubePlaybackRate;
        if (scenario === 'flag-dropped') delete document.metadata.flagship;
        if (scenario === 'red-dropped') delete document.metadata.redmark;
        if (scenario === 'color-dropped') delete document.projectAppearance;
        return { document };
      },
    };
    const state = runInNewContext(`let draft = initial, baseline = null, saving = false, dirty = true, editorMessage = ''; function showError(error) { editorMessage = error.message; } ${save}\n({ saveChanges, read: () => ({ draft, dirty, saving, editorMessage }), edit: () => { draft.metadata.youtubePlaybackRate = 2; } })`, context);
    context.changeDuringSave = state.edit;
    await state.saveChanges(); const result = state.read();
    assert.equal(result.saving, false);
    if (scenario === 'old-server') { assert.equal(writes, 0); assert.match(result.editorMessage, /server is outdated/); }
    if (scenario === 'dropped-speed') { assert.match(result.editorMessage, /not confirmed/); assert.equal(result.draft.revision, 'new'); }
    if (scenario === 'flag-old-server') { assert.equal(writes, 0); assert.match(result.editorMessage, /Flagship storage/); }
    if (scenario === 'flag-dropped') assert.match(result.editorMessage, /Flagship status was not confirmed/);
    if (scenario === 'red-old-server') { assert.equal(writes, 0); assert.match(result.editorMessage, /Redmark storage/); }
    if (scenario === 'red-dropped') assert.match(result.editorMessage, /Redmark status was not confirmed/);
    if (scenario === 'color-dropped') assert.match(result.editorMessage, /Redmark color was not confirmed/);
    if (scenario === 'saved') { assert.equal(result.dirty, false); assert.equal(cache.size, 0); assert.match(result.editorMessage, /^Saved/); }
    else { assert.equal(result.dirty, true); assert(cache.has('draft')); }
    if (scenario === 'edit-during-save') { assert.equal(result.draft.metadata.youtubePlaybackRate, 2); assert.match(result.editorMessage, /Newer edits/); }
  }
});

test('Spotlight waits on the thumbnail, finishes its caption fade, and cancels stale slide countdowns', () => {
  let time = 0, id = 0, plays = 0;
  const timers = new Map(), phases = [];
  const intro = createSpotlightIntro({
    onPhase: phase => phases.push(phase), onReady: () => plays++, now: () => time,
    setTimer(callback, delay) { const key = ++id; timers.set(key, { callback, at: time + delay }); return key; },
    clearTimer(key) { timers.delete(key); },
  });
  const tick = duration => {
    const until = time + duration;
    while (true) {
      const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > until) break;
      time = next[1].at; timers.delete(next[0]); next[1].callback();
    }
    time = until;
  };
  intro.start(3); tick(5000); assert.equal(intro.phase, 'intro'); assert.equal(plays, 0);
  intro.setVisible(true); tick(2999); assert.equal(intro.phase, 'intro');
  tick(1); assert.equal(intro.phase, 'fading'); assert.equal(plays, 0);
  tick(349); assert.equal(plays, 0); tick(1); assert.equal(plays, 1); assert.equal(intro.phase, 'ready');
  intro.start(4); tick(1000); intro.start(2); tick(1999); assert.equal(plays, 1);
  tick(351); assert.equal(plays, 2);
  intro.start(3); tick(1000); intro.setVisible(false); tick(10000); assert.equal(intro.phase, 'intro');
  intro.setVisible(true); tick(1999); assert.equal(intro.phase, 'intro'); tick(351); assert.equal(plays, 3);
  intro.start(0, 0); tick(0); assert.equal(plays, 4);
  intro.start(60); intro.finish(); tick(350); assert.equal(plays, 5);
  intro.start(0, 0, 2); tick(0); assert.equal(intro.phase, 'holding'); assert.equal(plays, 5);
  tick(1000); intro.setVisible(false); tick(10000); assert.equal(intro.phase, 'holding');
  intro.setVisible(true); tick(999); assert.equal(plays, 5); tick(1); assert.equal(plays, 6);
  intro.start(0, 0, 3); tick(0); intro.start(1, 0, 0); tick(1000); assert.equal(plays, 7, 'Switching cancels the previous thumbnail hold.');
  tick(3000); assert.equal(plays, 7);
  intro.start(60, 350, 2); tick(500); intro.skipCaptions(); assert.equal(intro.phase, 'fading');
  tick(350); assert.equal(intro.phase, 'holding'); tick(1000); intro.skipCaptions(); tick(999); assert.equal(plays, 7);
  tick(1); assert.equal(plays, 8, 'Skipping captions retains the full thumbnail hold and repeated hover cannot restart it.');
  intro.start(1); intro.dispose(); tick(5000); assert.equal(plays, 8); assert.equal(timers.size, 0);
  assert(phases.includes('fading'));
});

test('YouTube defaults apply before playback and after playlist changes, with safe speed fallback', async () => {
  const source = await readFile('src/pages/[...page].astro', 'utf8');
  const adapter = stripTypeScriptTypes(source.slice(source.indexOf('  class YouTubeBackground'), source.indexOf('  function setupCinematicSpotlight()')), { mode: 'transform' });
  for (const [requested, supported, expected] of [[1.5, [1, 1.5, 2], 1.5], [2, [1], 1], [undefined, [0.5, 1, 2], 1]]) {
    let player, events;
    class Player {
      rate = 1; ratesAtPlay = []; changes = [];
      constructor(iframe, config) { player = this; events = config.events; queueMicrotask(() => events.onReady()); }
      mute() {} pauseVideo() {} destroy() {}
      getAvailablePlaybackRates() { return supported; }
      getPlaybackRate() { return this.rate; }
      setPlaybackRate(rate) { this.changes.push(rate); this.rate = rate; }
      playVideo() { this.ratesAtPlay.push(this.rate); }
    }
    const Background = runInNewContext(`${adapter}\nYouTubeBackground`, {
      EventTarget, Event, URL, clearTimeout,
      loadYouTubeAPI: async () => ({ Player }),
      window: { setTimeout, location: { origin: 'http://localhost:4321' } },
    });
    const iframe = { dataset: { cinematicYoutube: 'https://www.youtube-nocookie.com/embed/FapvpN5wpkc', ...(requested === undefined ? {} : { cinematicPlaybackRate: String(requested) }) } };
    const background = new Background(iframe);
    background.load(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(player.ratesAtPlay.length, 0, 'YouTube can initialize behind the thumbnail without playing.');
    assert.equal(new URL(iframe.src).searchParams.get('autoplay'), '0');
    await background.play(); assert.equal(player.ratesAtPlay[0], expected);
    player.rate = 1; events.onStateChange({ data: 1 }); assert.equal(player.rate, expected, 'Playlist transitions reapply the preference.');
    const count = player.changes.length; events.onStateChange({ data: 1 }); assert.equal(player.changes.length, count, 'Do not repeatedly request an unchanged rate.');
    background.pause(); await background.play(); assert.equal(player.ratesAtPlay[1], expected);
    background.destroy();
  }
});

test('Project hero and content players apply independent defaults without autoplay and clean up on navigation', async () => {
  const source = await readFile('src/scripts/project-youtube.ts', 'utf8');
  const runtime = stripTypeScriptTypes(source.replace(/^import[^\n]*\n/, '').replace('export function setupProjectYouTube', 'function setupProjectYouTube'));
  const frames = [1.5, 0.5, 1].map(rate => ({
    dataset: { projectYoutube: 'https://www.youtube-nocookie.com/embed/FapvpN5wpkc', youtubePlaybackRate: String(rate) },
    isConnected: true, src: 'https://www.youtube-nocookie.com/embed/FapvpN5wpkc',
  }));
  frames[1].dataset.projectYoutube = 'https://www.youtube-nocookie.com/embed/videoseries?list=PL-example';
  const players = [];
  class Player {
    rate = 1; available = [0.5, 1, 1.5, 2]; destroyed = false;
    constructor(frame, config) { this.frame = frame; this.events = config.events; players.push(this); queueMicrotask(() => this.events.onReady()); }
    getAvailablePlaybackRates() { return this.available; }
    getPlaybackRate() { return this.rate; }
    setPlaybackRate(rate) { this.rate = rate; }
    destroy() { this.destroyed = true; }
  }
  const document = new EventTarget();
  document.querySelectorAll = () => frames.filter(frame => frame.isConnected);
  runInNewContext(runtime, { youtubeEmbed, document, Event, URL, clearTimeout, location: { origin: 'http://localhost:4321' }, window: { YT: { Player }, setTimeout } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(players.length, 2, 'Default 1× embeds do not need an API player.');
  assert.equal(players[0].rate, 1.5); assert.equal(players[1].rate, 0.5);
  assert.equal(new URL(frames[1].src).searchParams.get('list'), 'PL-example');
  for (const frame of frames) assert.notEqual(new URL(frame.src).searchParams.get('autoplay'), '1');
  frames[0].dataset.youtubePlaybackRate = '1'; document.dispatchEvent(new Event('jaja:project-media'));
  assert.equal(players[0].rate, 1); assert.equal(players.length, 2, 'Editing speed updates the existing hero player.');
  players[1].rate = 1; players[1].events.onStateChange({ data: 1 }); assert.equal(players[1].rate, 0.5);
  players[1].available = [1]; players[1].events.onStateChange({ data: 5 }); assert.equal(players[1].rate, 1);
  frames[0].isConnected = false; document.dispatchEvent(new Event('jaja:project-media')); assert(players[0].destroyed);
  document.dispatchEvent(new Event('astro:before-swap')); assert(players[1].destroyed);
});

test('Project hero and per-block YouTube speeds persist, render safely, and validate independently', async () => {
  const block = { ...newBlock('youtube', randomUUID()), url: 'https://youtube.com/playlist?list=PL-example', playbackRate: 0.5 };
  const doc = await store.create({ id: 'qa-project-youtube-speeds', metadata: { ...metadata, youtubeUrl: 'https://youtu.be/FapvpN5wpkc', youtubePlaybackRate: 1.5 }, sections: [{ id: randomUUID(), title: 'Demos', visible: true, blocks: [block] }] });
  let saved = await createStorage(root).load('project', doc.id);
  assert.equal(saved.metadata.youtubePlaybackRate, 1.5); assert.equal(saved.sections[0].blocks[0].playbackRate, 0.5);
  const html = renderSections(saved.sections);
  assert(html.includes('data-youtube-playback-rate="0.5"'));
  assert(html.includes('data-project-youtube="https://www.youtube-nocookie.com/embed/videoseries?list=PL-example"'));
  assert(!html.includes('autoplay=1'));
  assert.equal(youtubeEmbed('https://www.youtube-nocookie.com/embed/videoseries?list=PL-example'), 'https://www.youtube-nocookie.com/embed/videoseries?list=PL-example');
  saved.metadata.youtubePlaybackRate = 2; saved.sections[0].blocks[0].playbackRate = 1.25;
  await store.save(saved); saved = await createStorage(root).load('project', doc.id);
  assert.equal(saved.metadata.youtubePlaybackRate, 2); assert.equal(saved.sections[0].blocks[0].playbackRate, 1.25);
  for (const value of [0, 3, '1.5', null]) {
    const badHero = structuredClone(saved); badHero.metadata.youtubePlaybackRate = value; await assert.rejects(store.save(badHero), /playback speed/);
    const badBlock = structuredClone(saved); badBlock.sections[0].blocks[0].playbackRate = value; await assert.rejects(store.save(badBlock), /playback speed/);
  }
  delete saved.metadata.youtubePlaybackRate; delete saved.sections[0].blocks[0].playbackRate;
  await store.save(saved);
  assert.equal((await store.load('project', doc.id)).metadata.youtubePlaybackRate, 2, 'Omitting a newly added metadata field must not erase its saved value.');
  assert(renderSections(saved.sections).includes('data-youtube-playback-rate="1"'));
});

test('Spotlight countdown only starts for arrow navigation to a video', async () => {
  const source = await readFile('src/pages/[...page].astro', 'utf8');
  const setup = stripTypeScriptTypes(source.slice(source.indexOf('  function setupCinematicSpotlight()'), source.indexOf('\n  setupCinematicSpotlight();')));
  let time = 0, id = 0, observerCallback;
  const timers = new Map();
  const clock = {
    now: () => time,
    setTimer(callback, delay) { const key = ++id; timers.set(key, { callback, at: time + delay }); return key; },
    clearTimer(key) { timers.delete(key); },
  };
  const tick = duration => {
    const until = time + duration;
    while (true) { const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0]; if (!next || next[1].at > until) break; time = next[1].at; timers.delete(next[0]); next[1].callback(); }
    time = until;
  };
  class Node extends EventTarget {
    dataset = {}; hidden = false; classList = { add() {}, remove() {}, toggle() {} };
    setAttribute() {} removeAttribute() {} getAttribute() { return ''; }
    querySelector() { return null; } querySelectorAll() { return []; }
    closest() { return null; }
  }
  class Video extends Node {
    paused = true; plays = 0; loads = 0; load() { this.loads++; } pause() { this.paused = true; }
    play() { this.paused = false; this.plays++; this.dispatchEvent(new Event('playing')); return Promise.resolve(); }
  }
  const videos = [new Video(), null, new Video()];
  const slides = videos.map(video => { const node = new Node(); node.querySelector = selector => selector === '[data-cinematic-video]' ? video : null; return node; });
  const prev = new Node(), next = new Node(), stage = new Node(), root = new Node(), document = new Node();
  prev.closest = () => prev; next.closest = () => next;
  const dots = slides.map(() => new Node());
  root.dataset.cinematicCaptionDelay = '3';
  root.dataset.cinematicThumbnailDelay = '2';
  root.querySelector = selector => ({ '[data-cinematic-prev]': prev, '[data-cinematic-next]': next, '.cinematic-stage': stage })[selector] || null;
  root.querySelectorAll = selector => ({ '[data-cinematic-slide]': slides, '[data-cinematic-dot]': dots, '.cinematic-arrow': [prev, next] })[selector] || [];
  document.querySelector = () => root; document.hidden = false;
  const motion = new Node(); motion.matches = false;
  const pointer = { matches: true };
  const context = {
    document, window: { matchMedia: query => query.includes('hover: hover') ? pointer : motion, setTimeout: clock.setTimer, clearTimeout: clock.clearTimer },
    createSpotlightIntro: options => createSpotlightIntro({ ...options, ...clock }),
    AbortController, Event, Element: Node, HTMLVideoElement: Video, HTMLButtonElement: Node, YouTubeBackground: class {},
    IntersectionObserver: class { constructor(callback) { observerCallback = callback; } observe() {} disconnect() {} },
  };
  runInNewContext(`${setup}\nsetupCinematicSpotlight();`, context);
  observerCallback([{ isIntersecting: true }]);
  assert.equal(root.dataset.cinematicPhase, undefined, 'Initial display uses hover behavior.');
  assert.equal(videos[0].plays, 1);
  next.dispatchEvent(new Event('click')); tick(5000);
  assert.equal(root.dataset.cinematicPhase, undefined, 'Images never start the caption countdown.');
  next.dispatchEvent(new Event('click'));
  assert.equal(root.dataset.cinematicPhase, 'intro'); assert.equal(videos[2].plays, 0);
  assert.equal(videos[2].loads, 1); assert.equal(videos[2].autoplay, false); assert.equal(videos[2].preload, 'auto');
  tick(3000); assert.equal(root.dataset.cinematicPhase, 'fading'); assert.equal(videos[2].plays, 0);
  tick(350); assert.equal(root.dataset.cinematicPhase, 'holding'); assert.equal(videos[2].plays, 0);
  tick(1999); assert.equal(videos[2].plays, 0); tick(1); assert.equal(videos[2].plays, 1);
  next.dispatchEvent(new Event('pointerenter'));
  assert.equal(root.dataset.cinematicPhase, undefined, 'Reentering an arrow restores normal hover after the countdown.');
  dots[0].dispatchEvent(new Event('click'));
  assert.equal(root.dataset.cinematicPhase, undefined, 'Progress-dot navigation does not start a countdown.');
  prev.dispatchEvent(new Event('click')); assert.equal(root.dataset.cinematicPhase, 'intro');
  next.dispatchEvent(new Event('click')); tick(5350);
  assert.equal(slides[0].hidden, false); assert.equal(slides[2].hidden, true);
  const hover = (target, pointerType = 'mouse') => {
    const event = new Event('pointermove'); Object.defineProperties(event, { target: { value: target }, pointerType: { value: pointerType } }); stage.dispatchEvent(event);
  };
  prev.dispatchEvent(new Event('click')); const beforeHover = videos[2].plays;
  hover(next); assert.equal(root.dataset.cinematicPhase, 'intro', 'Hovering arrows keeps the caption wait.');
  hover(stage, 'touch'); assert.equal(root.dataset.cinematicPhase, 'intro', 'Touch does not trigger hover skipping.');
  pointer.matches = false; hover(stage); assert.equal(root.dataset.cinematicPhase, 'intro'); pointer.matches = true;
  document.body = { classList: { contains: () => true } }; hover(stage); assert.equal(root.dataset.cinematicPhase, 'intro', 'Edit Mode keeps captions editable.');
  delete document.body;
  tick(500); hover(stage); assert.equal(root.dataset.cinematicPhase, 'fading'); assert.equal(videos[2].plays, beforeHover);
  tick(350); assert.equal(root.dataset.cinematicPhase, 'holding'); hover(stage); tick(1000); hover(stage);
  tick(999); assert.equal(videos[2].plays, beforeHover); tick(1); assert.equal(videos[2].plays, beforeHover + 1);
  root.dispatchEvent(new Event('jaja:spotlight-reset')); assert.equal(timers.size, 0);
});

test('Spotlight copy edits retain the selected live player on every keystroke', async () => {
  // Execute the actual client preview with only the DOM surface it needs.
  const source = await readFile('src/editor/client.ts', 'utf8');
  const preview = stripTypeScriptTypes(source.slice(source.indexOf('function previewSpotlight('), source.indexOf('// The same safe icon vocabulary')));
  const projects = ['nbv', 'fast', 'navigation'].map(id => ({ id, title: id, cover: `${id}.jpg`, gallery: [] }));
  const slides = projects.map((project, index) => ({ id: `slide-${index}`, projectId: project.id, visible: true, headline: project.title, subtitle: '', category: 'Robotics', focus: '', mediaType: 'video', mediaUrl: `${project.id}.mp4` }));
  const makeNode = () => ({ dataset: {}, attributes: {}, textContent: '', setAttribute(name, value) { this.attributes[name] = value; } });
  const nodes = slides.map((entry, index) => {
    const node = makeNode(); node.hidden = index !== 1;
    node.dataset = { cinematicEntry: entry.id, cinematicPreviewMedia: spotlightMediaSignature(entry, projects[index]) };
    node.copy = Object.fromEntries(['h3', '.cinematic-category', '.cinematic-subtitle', '.cinematic-focus'].map(selector => [selector, makeNode()]));
    node.player = { currentTime: 42, muted: false, paused: true };
    node.querySelector = selector => node.copy[selector] || null;
    return node;
  });
  const dots = slides.map(makeNode);
  let resets = 0;
  const root = { dataset: { cinematicReady: 'true' }, dispatchEvent() { resets++; } };
  const titles = slides.map(makeNode);
  const stage = { querySelectorAll: selector => selector === '[data-cinematic-slide]' ? nodes : selector === '[data-cinematic-toolbar-title]' ? titles : dots };
  const headings = {};
  const context = {
    catalog: projects, spotlightMediaSignature, spotlightPreviewIndex,
    templates: { slide: { cloneNode() { assert.fail('Copy edits must not recreate slides or media'); } } },
    $: selector => selector === '.cinematic-spotlight' ? root : selector === '.cinematic-stage' ? stage : null,
    setText(selector, value, node) { if (node) node.querySelector(selector).textContent = value; else headings[selector] = value; },
    Event,
  };
  const update = runInNewContext(`${preview}\npreviewSpotlight`, context);
  const player = nodes[1].player;
  for (const character of 'LIVO-2') {
    slides[1].headline += character;
    update({ slides, title: 'Spotlight' });
    assert.equal(nodes[1].copy.h3.textContent, slides[1].headline);
    assert.deepEqual(nodes.map(node => node.hidden), [true, false, true]);
    assert.equal(nodes[1].player, player);
    assert.deepEqual(player, { currentTime: 42, muted: false, paused: true });
  }
  slides[1].subtitle = 'Updated FAST demo'; slides[1].category = 'SLAM'; slides[1].focus = 'Relocalization'; slides[1].toolbarTitle = 'FAST-LIVO2';
  update({ slides, title: 'Spotlight' });
  assert.equal(dots[1].attributes['aria-label'], 'Show project 2: Updated FAST demo');
  assert.equal(nodes[1].attributes['aria-label'], '2 of 3: Updated FAST demo');
  assert.equal(titles[1].textContent, 'FAST-LIVO2');
  assert.equal(resets, 0);
  assert.equal(root.dataset.cinematicReady, 'true');
});

test('Spotlight structural edits retain slide identity and detect media changes', () => {
  const entries = [{ id: 'nbv' }, { id: 'fast' }, { id: 'navigation' }];
  assert.equal(spotlightPreviewIndex(entries, 'fast', 1), 1);
  assert.equal(spotlightPreviewIndex([entries[1], entries[0], entries[2]], 'fast', 1), 0);
  assert.equal(spotlightPreviewIndex([entries[0], entries[2]], 'fast', 1), 1);
  assert.equal(spotlightPreviewIndex([entries[0]], 'navigation', 2), 0);
  assert.equal(spotlightPreviewIndex([], 'fast', 1), 0);
  const entry = { projectId: 'fast', mediaType: 'video', mediaUrl: 'demo.mp4' };
  const project = { title: 'FAST', cover: 'cover.jpg', gallery: [{ url: 'detail.jpg', alt: 'Detail' }] };
  const signature = spotlightMediaSignature(entry, project);
  assert.equal(spotlightMediaSignature({ ...entry, headline: 'New headline', subtitle: 'New subtitle', category: 'SLAM', focus: 'Updated' }, project), signature);
  for (const change of [{ mediaUrl: 'new.mp4' }, { mediaType: 'image' }, { projectId: 'nbv' }, { poster: 'uploads/poster.jpg' }, { playbackRate: 1.5 }]) assert.notEqual(spotlightMediaSignature({ ...entry, ...change }, project), signature);
  assert.notEqual(spotlightMediaSignature(entry, { ...project, cover: 'new.jpg' }), signature);
  assert.notEqual(spotlightMediaSignature(entry, { ...project, gallery: [] }), signature);
});

test('Editable Markdown groups quotes while preserving inline formatting, lists, fences and safe HTML', () => {
  assert.equal(richText('Before\n\n> **Important** *detail*\n> Second line\n\nAfter'), '<p>Before</p><blockquote class="editor-blockquote"><p><strong>Important</strong> <em>detail</em><br>Second line</p></blockquote><p>After</p>');
  assert.equal(richText('> First\n>\n> Second\r\n'), '<blockquote class="editor-blockquote"><p>First</p><p>Second</p></blockquote>');
  const list = richText('- Before\n> - Quoted item\n> - Another\n- After');
  assert.equal(list, '<ul><li>Before</li></ul><blockquote class="editor-blockquote"><ul><li>Quoted item</li><li>Another</li></ul></blockquote><ul><li>After</li></ul>');
  assert.equal(richText('```text\n> literal\n```'), '<pre><code>&gt; literal</code></pre>');
  assert.equal(richText('> ```\n> > literal code\n> ```'), '<blockquote class="editor-blockquote"><pre><code>&gt; literal code</code></pre></blockquote>');
  assert.equal((richText('> Outer\n> > Nested').match(/<blockquote /g) || []).length, 2);
  assert.equal(richText('1 > 0\n\n>literal'), '<p>1 &gt; 0</p><p>&gt;literal</p>');
  const safe = richText('> <script>alert(1)</script> [unsafe](javascript:alert(1))\n> [Resource](https://example.com/report)');
  assert(!safe.includes('<script>')); assert(!safe.includes('href="javascript:')); assert(safe.includes('rel="noopener noreferrer"'));
  assert(richText('> '.repeat(1000) + 'Deep quote').includes('Deep quote'), 'Bound nesting rather than overflowing the renderer stack.');
});

test('Blockquotes survive content save/reopen and use the same renderer for paragraph and Image + Text', async () => {
  const blocks = ['paragraph', 'imageText'].map(type => ({ ...newBlock(type, randomUUID()), text: '> **Saved quote**\n> Continued line' }));
  const sections = [{ id: randomUUID(), title: 'Quotes', visible: true, blocks }];
  const before = renderSections(sections);
  const doc = await store.create({ id: 'qa-markdown-blockquotes', metadata, sections });
  const saved = await createStorage(root).load('project', doc.id);
  assert.equal(renderSections(saved.sections), before);
  assert.equal((before.match(/<blockquote class="editor-blockquote">/g) || []).length, 2);
  assert.equal(saved.sections[0].blocks[0].text, blocks[0].text, 'Store the original Markdown, not generated HTML.');
});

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
test('Spotlight video thumbnails and toolbar titles persist without changing media URLs', async () => {
  const home = await store.load('home');
  const slide = home.content.spotlight.slides[0];
  const originalMediaUrl = slide.mediaUrl;
  home.content.spotlight.captionDelay = 4.5;
  home.content.spotlight.thumbnailDelay = 2.5;
  slide.poster = 'uploads/thumbnail.jpg'; slide.toolbarTitle = 'Research demo';
  slide.playbackRate = 1.5;
  await store.save(home);
  const saved = await createStorage(root).load('home');
  assert.equal(saved.content.spotlight.slides[0].poster, slide.poster);
  assert.equal(saved.content.spotlight.slides[0].toolbarTitle, slide.toolbarTitle);
  assert.equal(saved.content.spotlight.slides[0].playbackRate, 1.5);
  for (const rate of [0, -1, 3, '1.5', null]) { const invalid = structuredClone(saved); invalid.content.spotlight.slides[0].playbackRate = rate; await assert.rejects(store.save(invalid), /playback speed/); }
  assert.equal(saved.content.spotlight.slides[0].mediaUrl, originalMediaUrl);
  assert.equal(saved.content.spotlight.captionDelay, 4.5);
  assert.equal(saved.content.spotlight.thumbnailDelay, 2.5);
  assertSavedYouTubeSettings(home, saved);
  const droppedHold = structuredClone(saved); delete droppedHold.content.spotlight.thumbnailDelay;
  assert.throws(() => assertSavedYouTubeSettings(home, droppedHold), /not confirmed/);
  for (const value of [-1, 61, '2', null]) { const invalid = structuredClone(saved); invalid.content.spotlight.thumbnailDelay = value; await assert.rejects(store.save(invalid), /Thumbnail delay/); }
  for (const value of [-1, 61, '3', null]) { const invalid = structuredClone(saved); invalid.content.spotlight.captionDelay = value; await assert.rejects(store.save(invalid), /Caption delay/); }
  saved.content.spotlight.slides[0].poster = 'javascript:alert(1)';
  await assert.rejects(store.save(saved), /thumbnail/);
});

test('Hero backgrounds preserve Default and persist explicit image/color choices', async () => {
  const defaults = { type: 'default', image: '', color: '' };
  assert.deepEqual(resolveHeroBackground({}), defaults);
  assert.deepEqual(resolveHeroBackground({ background: { type: 'default', color: '#ff0000', image: 'uploads/unused.png' } }), defaults);
  assert.deepEqual(resolveHeroBackground({ background: { type: 'image', image: '' } }), defaults);
  const home = await store.load('home');
  const share = 'https://drive.google.com/file/d/13crIqDnknShLcWaorVXfxRoiGhUkQlqX/view?usp=drive_link';
  home.content.hero.background = { type: 'image', image: share, color: '#ffffff' };
  await store.save(home);
  let saved = await createStorage(root).load('home');
  assert.equal(saved.content.hero.background.image, share);
  assert.equal(resolveHeroBackground(saved.content.hero).image, 'https://drive.google.com/thumbnail?id=13crIqDnknShLcWaorVXfxRoiGhUkQlqX');
  saved.content.hero.background = { type: 'color', color: '#123456', image: share }; await store.save(saved);
  saved = await store.load('home'); assert.equal(resolveHeroBackground(saved.content.hero).color, '#123456');
  saved.content.hero.background.type = 'default'; await store.save(saved);
  saved = await createStorage(root).load('home'); assert.deepEqual(resolveHeroBackground(saved.content.hero), defaults);
  saved.content.hero.background = { type: 'default', image: 'not a valid URL', color: 'not a color' }; await store.save(saved);
  saved = await store.load('home'); assert.deepEqual(resolveHeroBackground(saved.content.hero), defaults, 'Restoring Default ignores unused custom values.');
  saved.content.hero.background = { type: 'color', color: 'red;position:fixed' }; await assert.rejects(store.save(saved), /color/);
  saved.content.hero.background = { type: 'image', image: 'javascript:alert(1)' }; await assert.rejects(store.save(saved), /background image/);
});
test('Hero image opacity and overlay controls persist while Default stays unchanged', async () => {
  const home = await store.load('home');
  home.content.hero.background = { type: 'image', image: 'uploads/test.png', imageOpacity: 65, overlayOpacity: 20 };
  await store.save(home);
  let saved = await createStorage(root).load('home');
  assert.equal(saved.content.hero.background.imageOpacity, 65);
  assert.equal(saved.content.hero.background.overlayOpacity, 20);
  assert.equal(resolveHeroBackground(saved.content.hero).imageOpacity, 0.65);
  assert.equal(resolveHeroBackground(saved.content.hero).overlayOpacity, 0.2);
  saved.content.hero.background.imageOpacity = 100; saved.content.hero.background.overlayOpacity = 0;
  await store.save(saved); saved = await store.load('home');
  assert.equal(resolveHeroBackground(saved.content.hero).imageOpacity, 1);
  assert.equal(resolveHeroBackground(saved.content.hero).overlayOpacity, 0);
  const legacy = resolveHeroBackground({ background: { type: 'image', image: 'uploads/test.png' } });
  assert.equal(legacy.imageOpacity, 1); assert.equal(legacy.overlayOpacity, 1);
  for (const value of [-1, 101, '50', null]) {
    for (const key of ['imageOpacity', 'overlayOpacity']) {
      const invalid = structuredClone(saved); invalid.content.hero.background[key] = value;
      await assert.rejects(store.save(invalid), /between 0 and 100/);
    }
  }
  saved.content.hero.background.type = 'default'; await store.save(saved);
  const defaults = await createStorage(root).load('home');
  assert.deepEqual(resolveHeroBackground(defaults.content.hero), { type: 'default', image: '', color: '' });
  defaults.content.hero.background = { type: 'color', color: '#123456', imageOpacity: 0, overlayOpacity: 0 };
  assert.deepEqual(resolveHeroBackground(defaults.content.hero), { type: 'color', image: '', color: '#123456' });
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
  assert.equal(session.capabilities.youtubePlaybackRates, true);
  assert.equal(session.capabilities.flagshipProjects, true);
  assert.equal(session.capabilities.redmarkProjects, true);
  assert.equal(session.capabilities.mediaColumns, true);
  const project = await (await fetch(url + 'document?kind=project&id=qa-project-youtube-speeds', { headers })).json();
  project.metadata.youtubePlaybackRate = 1.75;
  project.metadata.flagship = true;
  project.metadata.redmark = true; project.projectAppearance = { redmarkColor: '#f4dddd' }; project.projectAppearanceChanged = true;
  project.sections[0].blocks[0].playbackRate = 0.75;
  const response = await fetch(url + 'save', { method: 'POST', headers, body: JSON.stringify(project) }); assert.equal(response.status, 200);
  assertSavedYouTubeSettings(project, (await response.json()).document);
  const reopened = await (await fetch(url + 'document?kind=project&id=qa-project-youtube-speeds', { headers })).json();
  assert.equal(reopened.metadata.youtubePlaybackRate, 1.75); assert.equal(reopened.sections[0].blocks[0].playbackRate, 0.75);
  assert.equal(reopened.metadata.flagship, true);
  assert.equal(reopened.metadata.redmark, true); assert.equal(reopened.projectAppearance.redmarkColor, '#f4dddd');
  reopened.metadata.flagship = false;
  reopened.metadata.redmark = false;
  const unflag = await fetch(url + 'save', { method: 'POST', headers, body: JSON.stringify(reopened) }); assert.equal(unflag.status, 200);
  const cleared = (await unflag.json()).document; assert.equal(cleared.metadata.flagship, false); assert.equal(cleared.metadata.redmark, false);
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
