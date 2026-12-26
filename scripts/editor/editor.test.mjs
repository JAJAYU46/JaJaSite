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
import { validateSections, validateHome, renderSections, richText, newBlock, youtubeEmbed, safeUrl, imageUrl, resolveHeroBackground, spotlightMediaSignature, spotlightPreviewIndex, createSpotlightIntro } from '../../src/editor/model.mjs';

const root = resolve('.astro/editor-tests', randomUUID());
await mkdir(root, { recursive: true });
await cp('src/data', resolve(root, 'src/data'), { recursive: true });
await cp('src/content/posts', resolve(root, 'src/content/posts'), { recursive: true });
await mkdir(resolve(root, 'public'), { recursive: true });
const store = createStorage(root);
const metadata = { title: 'Editor Test', description: 'Test content only.', projectCategory: 'robotics', technologies: ['ROS 2'], cover: '', coverAlt: '', coverPosition: 'center', youtubeUrl: '', featured: false, showOnHome: false, draft: true, order: 100 };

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
  intro.start(1); intro.dispose(); tick(5000); assert.equal(plays, 5); assert.equal(timers.size, 0);
  assert(phases.includes('fading'));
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
  }
  class Video extends Node {
    paused = true; plays = 0; load() {} pause() { this.paused = true; }
    play() { this.paused = false; this.plays++; this.dispatchEvent(new Event('playing')); return Promise.resolve(); }
  }
  const videos = [new Video(), null, new Video()];
  const slides = videos.map(video => { const node = new Node(); node.querySelector = selector => selector === '[data-cinematic-video]' ? video : null; return node; });
  const prev = new Node(), next = new Node(), stage = new Node(), root = new Node(), document = new Node();
  const dots = slides.map(() => new Node());
  root.dataset.cinematicCaptionDelay = '3';
  root.querySelector = selector => ({ '[data-cinematic-prev]': prev, '[data-cinematic-next]': next, '.cinematic-stage': stage })[selector] || null;
  root.querySelectorAll = selector => ({ '[data-cinematic-slide]': slides, '[data-cinematic-dot]': dots, '.cinematic-arrow': [prev, next] })[selector] || [];
  document.querySelector = () => root; document.hidden = false;
  const motion = new Node(); motion.matches = false;
  const context = {
    document, window: { matchMedia: () => motion, setTimeout: clock.setTimer, clearTimeout: clock.clearTimer },
    createSpotlightIntro: options => createSpotlightIntro({ ...options, ...clock }),
    AbortController, Event, HTMLVideoElement: Video, HTMLButtonElement: Node, YouTubeBackground: class {},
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
  tick(3000); assert.equal(root.dataset.cinematicPhase, 'fading'); assert.equal(videos[2].plays, 0);
  tick(350); assert.equal(videos[2].plays, 1);
  next.dispatchEvent(new Event('pointerenter'));
  assert.equal(root.dataset.cinematicPhase, undefined, 'Reentering an arrow restores normal hover after the countdown.');
  dots[0].dispatchEvent(new Event('click'));
  assert.equal(root.dataset.cinematicPhase, undefined, 'Progress-dot navigation does not start a countdown.');
  prev.dispatchEvent(new Event('click')); assert.equal(root.dataset.cinematicPhase, 'intro');
  next.dispatchEvent(new Event('click')); tick(3350);
  assert.equal(slides[0].hidden, false); assert.equal(slides[2].hidden, true);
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
  for (const change of [{ mediaUrl: 'new.mp4' }, { mediaType: 'image' }, { projectId: 'nbv' }, { poster: 'uploads/poster.jpg' }]) assert.notEqual(spotlightMediaSignature({ ...entry, ...change }, project), signature);
  assert.notEqual(spotlightMediaSignature(entry, { ...project, cover: 'new.jpg' }), signature);
  assert.notEqual(spotlightMediaSignature(entry, { ...project, gallery: [] }), signature);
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
  slide.poster = 'uploads/thumbnail.jpg'; slide.toolbarTitle = 'Research demo';
  await store.save(home);
  const saved = await createStorage(root).load('home');
  assert.equal(saved.content.spotlight.slides[0].poster, slide.poster);
  assert.equal(saved.content.spotlight.slides[0].toolbarTitle, slide.toolbarTitle);
  assert.equal(saved.content.spotlight.slides[0].mediaUrl, originalMediaUrl);
  assert.equal(saved.content.spotlight.captionDelay, 4.5);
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
