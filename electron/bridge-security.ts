import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';

export async function prepareExtension(source: string, directory: string): Promise<string> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const pairing = path.join(directory, 'pairing.js');
  let key: string;
  try {
    const saved = await readFile(pairing, 'utf8');
    const match = /^const BRIDGE_KEY = '([0-9a-f]{64})';\n$/.exec(saved);
    if (!match) throw new Error('Invalid pairing file. Remove the generated extension folder and restart Rival Shift.');
    key = match[1];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    key = randomBytes(32).toString('hex');
    await writeFile(pairing, "const BRIDGE_KEY = '" + key + "';\n", { mode: 0o600, flag: 'wx' });
  }
  for (const file of ['background.js', 'parser.js', 'content.js', 'manifest.json']) {
    const target = path.join(directory, file);
    const data = await readFile(path.join(source, file));
    const existing = await readFile(target).catch(() => null);
    if (existing?.equals(data)) continue;
    const temp = target + '.' + randomBytes(8).toString('hex');
    await writeFile(temp, data, { mode: 0o600, flag: 'wx' });
    await rename(temp, target);
  }
  return key;
}

export class BridgeAuth {
  private readonly used = new Map<string, number>();

  constructor(private readonly key = randomBytes(32).toString('hex')) {}

  private mac(message: string) {
    return createHmac('sha256', this.key).update(message).digest();
  }

  verify(request: IncomingMessage, body: string) {
    const nonce = request.headers['x-rival-nonce'];
    const signature = request.headers['x-rival-signature'];
    if (typeof nonce !== 'string' || !/^\d{13}:[0-9a-f-]{36}$/.test(nonce) ||
        typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)) return;
    const now = Date.now();
    const time = Number(nonce.slice(0, 13));
    if (Math.abs(time - now) > 30_000 || this.used.has(nonce)) return;
    const expected = this.mac(['request', nonce, request.method, request.url, body].join('\n'));
    if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return;
    for (const [id, expiry] of this.used) if (expiry < now) this.used.delete(id);
    if (this.used.size >= 2048) return;
    this.used.set(nonce, time + 30_000);
    return (status: number, text: string) =>
      this.mac(['response', nonce, status, text].join('\n')).toString('hex');
  }
}
