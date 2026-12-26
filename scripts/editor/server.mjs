import { readFile } from 'node:fs/promises';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { createStorage } from './storage.mjs';

export function localEditorPlugin({ root = process.cwd(), base = '/JaJaSite/' } = {}) {
  const prefix = `${base.replace(/\/$/, '')}/__editor/`;
  return {
    name: 'jaja-local-inline-editor', apply: 'serve',
    configureServer(server) {
      const storage = createStorage(root, base), sessions = new Map(), attempts = new Map();
      let queue = Promise.resolve();
      const send = (res, status, payload) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.end(JSON.stringify(payload)); };
      async function credentials() {
        if (process.env.JAJASITE_ADMIN_PASSWORD) {
          if (process.env.JAJASITE_ADMIN_PASSWORD.length < 12) throw new Error('JAJASITE_ADMIN_PASSWORD must contain at least 12 characters.');
          return { plain: process.env.JAJASITE_ADMIN_PASSWORD };
        }
        try { return JSON.parse(await readFile(resolve(root, '.jaja-editor/config.json'), 'utf8')); }
        catch (e) { if (e.code === 'ENOENT') return null; throw e; }
      }
      async function body(req, limit = 2 * 1024 * 1024) {
        const chunks = []; let total = 0;
        for await (const chunk of req) { total += chunk.length; if (total > limit) throw Object.assign(new Error('Request is too large.'), { status: 413 }); chunks.push(chunk); }
        return Buffer.concat(chunks);
      }
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url || '').split('?')[0];
        // Vite may strip its configured base before invoking plugin middleware.
        const matchedPrefix = path.startsWith(prefix) ? prefix : path.startsWith('/__editor/') ? '/__editor/' : null;
        if (!matchedPrefix) return next();
        try {
          const hostname = new URL(`http://${req.headers.host}`).hostname;
          if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname) || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return send(res, 403, { error: 'The editor is available on loopback only.' });
          const origin = `http://${req.headers.host}`;
          if (req.headers.origin && req.headers.origin !== origin) return send(res, 403, { error: 'Cross-origin editor requests are not allowed.' });
          if (!['GET', 'POST'].includes(req.method)) return send(res, 405, { error: 'Unsupported method.' });
          if (req.method === 'POST' && req.headers.origin !== origin) return send(res, 403, { error: 'A same-origin request is required.' });
          const route = path.slice(matchedPrefix.length);
          const cookie = /(?:^|;\s*)jaja_editor=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
          const session = cookie && sessions.get(cookie);
          const authenticated = session && session.expires > Date.now();
          for (const [key, s] of sessions) if (s.expires <= Date.now()) sessions.delete(key);
          if (req.method === 'GET' && route === 'session') return send(res, 200, { authenticated: !!authenticated, csrf: authenticated ? session.csrf : undefined, configured: !!await credentials(), capabilities: storage.capabilities });
          if (req.method === 'POST' && route === 'login') {
            const config = await credentials();
            if (!config) return send(res, 503, { error: 'Run pnpm editor:setup in the project directory first.' });
            const key = req.socket.remoteAddress, previous = attempts.get(key);
            const record = previous && previous.until > Date.now() ? previous : { count: 0, until: Date.now() + 60000 };
            attempts.set(key, record);
            if (++record.count > 6) return send(res, 429, { error: 'Too many login attempts. Try again in one minute.' });
            if (!req.headers['content-type']?.startsWith('application/json')) return send(res, 415, { error: 'Use JSON.' });
            const { password } = JSON.parse((await body(req, 4096)).toString());
            if (typeof password !== 'string' || password.length > 1024) return send(res, 401, { error: 'Incorrect password.' });
            const salt = config.plain ? 'jaja-local-env-password' : config.salt;
            const expected = config.plain ? scryptSync(config.plain, salt, 64) : Buffer.from(config.hash, 'hex');
            const supplied = scryptSync(password, salt, 64);
            if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return send(res, 401, { error: 'Incorrect password.' });
            const token = randomBytes(32).toString('hex'), csrf = randomBytes(32).toString('hex');
            if (cookie) sessions.delete(cookie);
            sessions.set(token, { csrf, expires: Date.now() + 8 * 60 * 60 * 1000 }); attempts.delete(key);
            res.setHeader('Set-Cookie', `jaja_editor=${token}; HttpOnly; SameSite=Strict; Path=${base}; Max-Age=28800`);
            return send(res, 200, { authenticated: true, csrf });
          }
          if (!authenticated) return send(res, 401, { error: 'Sign in to the local editor.' });
          if (req.method === 'POST' && req.headers['x-editor-csrf'] !== session.csrf) return send(res, 403, { error: 'Invalid editing session. Sign in again.' });
          if (req.method === 'POST' && route === 'logout') { sessions.delete(cookie); res.setHeader('Set-Cookie', `jaja_editor=; HttpOnly; SameSite=Strict; Path=${base}; Max-Age=0`); return send(res, 200, { ok: true }); }
          const query = new URL(req.url, origin).searchParams;
          if (req.method === 'GET' && route === 'document') return send(res, 200, await storage.load(query.get('kind'), query.get('id')));
          if (req.method === 'GET' && route === 'projects') return send(res, 200, await storage.projects());
          if (req.method === 'GET' && route === 'media') return send(res, 200, await storage.media());
          if (req.method === 'POST' && route === 'upload') return send(res, 200, await storage.upload(await body(req, 8 * 1024 * 1024), req.headers['content-type']));
          if (req.method === 'POST' && ['save', 'create'].includes(route)) {
            if (!req.headers['content-type']?.startsWith('application/json')) return send(res, 415, { error: 'Use JSON.' });
            const input = JSON.parse((await body(req)).toString());
            const task = queue.then(() => route === 'save' ? storage.save(input) : storage.create(input)); queue = task.catch(() => {});
            const result = await task;
            return send(res, 200, result);
          }
          return send(res, 404, { error: 'Unknown editor operation.' });
        } catch (error) {
          const status = error.status || (error.code === 'ENOENT' ? 404 : 400);
          // Do not expose absolute paths, stack traces, or password configuration.
          return send(res, status, { error: error.code ? 'The requested content or media file could not be accessed.' : error.message || 'The operation failed.' });
        }
      });
    },
  };
}
