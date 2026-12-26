import { mkdir, writeFile, lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomBytes, scryptSync } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

const directory = resolve('.jaja-editor');
await mkdir(directory, { recursive: true });
if ((await lstat(directory)).isSymbolicLink()) throw new Error('The local editor directory must not be a symlink.');
const target = resolve(directory, 'config.json');
try { if ((await lstat(target)).isSymbolicLink()) throw new Error('The editor configuration must not be a symlink.'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const muted = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
const terminal = createInterface({ input: process.stdin, output: muted, terminal: true });
process.stdout.write('Set local editor password (at least 12 characters; input is hidden): ');
const password = await terminal.question('');
process.stdout.write('\nConfirm password: ');
const confirmation = await terminal.question('');
terminal.close(); process.stdout.write('\n');
if (password !== confirmation || password.length < 12 || password.length > 1024) throw new Error('Passwords must match and contain 12–1024 characters. Configuration was not changed.');
const salt = randomBytes(32).toString('hex');
await writeFile(target, JSON.stringify({ salt, hash: scryptSync(password, salt, 64).toString('hex') }) + '\n', { mode: 0o600 });
console.log('Local editor password saved. Start pnpm dev, then open /JaJaSite/?edit=1.');
