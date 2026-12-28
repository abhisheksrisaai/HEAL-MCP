import { createHmac, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { digest } from './heal_mcp/capture';

// Same signed byte representation as audit.py. One writer per file.
export function audit(path: string, event: object) {
  mkdirSync(dirname(path), {recursive:true});
  const key = path + '.key';
  if (!existsSync(key)) writeFileSync(key, randomBytes(32), { mode:0o600, flag:'wx' });
  const secret = readFileSync(key);
  const sign = (payload: string) => createHmac('sha256', secret).update(payload).digest('hex');
  let prevHash = '0'.repeat(64);
  let signed = false;
  if (existsSync(path)) for (const line of readFileSync(path, 'utf8').split('\n').filter(Boolean)) {
    const row = JSON.parse(line);
    if (!row.hash && !signed) prevHash = digest(prevHash + line);
    else {
      signed = true;
      if (row.prevHash !== prevHash || sign(line.slice(0, line.lastIndexOf(',"hash":')) + '}') !== row.hash)
        throw new Error('Audit chain verification failed.');
      prevHash = row.hash;
    }
  }
  const payload = JSON.stringify({...event, prevHash});
  appendFileSync(path, payload.slice(0,-1) + ',"hash":"' + sign(payload) + '"}\n', {mode:0o600});
}
