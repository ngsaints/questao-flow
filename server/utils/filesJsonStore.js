import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILES_PATH = path.join(__dirname, '../../data/files.json');

let queue = Promise.resolve();

function readFilesSync() {
  if (!fs.existsSync(FILES_PATH)) return [];
  const raw = fs.readFileSync(FILES_PATH, 'utf8');
  if (!raw.trim()) return [];
  return JSON.parse(raw);
}

function writeFilesSync(data) {
  const dir = path.dirname(FILES_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const serialized = JSON.stringify(data, null, 2);
  const tmp = `${FILES_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, serialized, 'utf8');
  fs.renameSync(tmp, FILES_PATH);
}

/**
 * Serializa leituras/escritas em data/files.json. Durante awaits longos (ex.: Gemini)
 * outras rotas não devem intercalar get+save com estado antigo.
 * @param {(api: { getFiles: () => any[], saveFiles: (data: any[]) => void }) => any} fn
 */
export function runWithFilesJsonLock(fn) {
  const job = queue.then(() =>
    fn({
      getFiles: readFilesSync,
      saveFiles: writeFilesSync
    })
  );
  queue = job.catch(() => {});
  return job;
}
