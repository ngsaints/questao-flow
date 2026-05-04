import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.join(__dirname, '../../data/questao-flow.db');

// Inicializa o banco de dados
const db = new Database(dbPath);

// Habilita foreign keys
db.pragma('foreign_keys = ON');

// Cria tabela de chaves Gemini se não existir
db.exec(`
  CREATE TABLE IF NOT EXISTS gemini_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    enabled INTEGER DEFAULT 1,
    added_at TEXT DEFAULT (datetime('now')),
    total_requests INTEGER DEFAULT 0,
    successful_requests INTEGER DEFAULT 0,
    failed_requests INTEGER DEFAULT 0,
    rate_limit_hits INTEGER DEFAULT 0,
    last_used TEXT,
    last_rate_limit_at TEXT,
    is_blocked INTEGER DEFAULT 0,
    block_until INTEGER,
    consecutive_errors INTEGER DEFAULT 0
  )
`);

console.log('[Database] ✓ SQLite inicializado:', dbPath);

export default db;
