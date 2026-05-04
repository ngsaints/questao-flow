import db from './database.js';

/**
 * Sistema de gerenciamento de múltiplas API keys do Gemini
 * com rotação automática e controle de rate limit
 * Armazena chaves em SQLite
 */
class GeminiKeyManager {
  constructor() {
    this.currentIndex = 0;
    this.loadKeys();
  }

  /**
   * Carrega chaves do banco SQLite
   */
  loadKeys() {
    try {
      const keys = db.prepare('SELECT * FROM gemini_keys ORDER BY id').all();
      
      if (keys.length === 0) {
        console.warn('[KeyManager] ⚠️  Nenhuma chave configurada. Adicione chaves em http://localhost:5173/gemini-keys');
      } else {
        console.log(`[KeyManager] ✓ Carregadas ${keys.length} chave(s) Gemini do banco`);
      }
    } catch (err) {
      console.error('[KeyManager] Erro ao carregar chaves:', err.message);
    }
  }

  /**
   * Adiciona uma nova chave
   */
  addKey(key, name = 'Unnamed Key') {
    if (!key || typeof key !== 'string') {
      throw new Error('Chave inválida');
    }

    try {
      const stmt = db.prepare(`
        INSERT INTO gemini_keys (key, name, enabled, added_at)
        VALUES (?, ?, 1, datetime('now'))
      `);
      
      const result = stmt.run(key, name);
      console.log(`[KeyManager] ✓ Chave adicionada: ${name} (ID: ${result.lastInsertRowid})`);
      return result.lastInsertRowid;
    } catch (err) {
      if (err.message.includes('UNIQUE constraint failed')) {
        throw new Error('Chave já existe');
      }
      throw err;
    }
  }

  /**
   * Remove uma chave
   */
  removeKey(id) {
    const key = db.prepare('SELECT name FROM gemini_keys WHERE id = ?').get(id);
    if (!key) {
      throw new Error('Chave não encontrada');
    }

    db.prepare('DELETE FROM gemini_keys WHERE id = ?').run(id);
    console.log(`[KeyManager] ✓ Chave removida: ${key.name}`);
  }

  /**
   * Habilita/desabilita uma chave
   */
  toggleKey(id, enabled) {
    const key = db.prepare('SELECT name FROM gemini_keys WHERE id = ?').get(id);
    if (!key) {
      throw new Error('Chave não encontrada');
    }

    db.prepare('UPDATE gemini_keys SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
    console.log(`[KeyManager] ✓ Chave ${enabled ? 'habilitada' : 'desabilitada'}: ${key.name}`);
  }

  /**
   * Retorna a próxima chave disponível (rotação round-robin)
   */
  getNextKey() {
    const now = Date.now();

    // Busca chaves habilitadas e não bloqueadas
    const keys = db.prepare(`
      SELECT * FROM gemini_keys 
      WHERE enabled = 1 
      AND (is_blocked = 0 OR block_until IS NULL OR block_until < ?)
      ORDER BY id
    `).all(now);

    if (keys.length === 0) {
      // Verifica se há chaves bloqueadas
      const blockedKeys = db.prepare(`
        SELECT name, block_until FROM gemini_keys 
        WHERE enabled = 1 AND is_blocked = 1 AND block_until > ?
        ORDER BY block_until ASC
        LIMIT 1
      `).get(now);

      if (blockedKeys) {
        const waitTime = Math.ceil((blockedKeys.block_until - now) / 1000);
        console.warn(`[KeyManager] ⚠️  Todas as chaves bloqueadas. Próxima disponível em ${waitTime}s`);
      } else {
        console.warn('[KeyManager] ⚠️  Nenhuma chave disponível');
      }

      return null;
    }

    // Desbloqueia chaves que expiraram
    db.prepare(`
      UPDATE gemini_keys 
      SET is_blocked = 0, block_until = NULL, consecutive_errors = 0
      WHERE is_blocked = 1 AND block_until <= ?
    `).run(now);

    // Rotação round-robin
    this.currentIndex = (this.currentIndex + 1) % keys.length;
    const selected = keys[this.currentIndex];

    console.log(`[KeyManager] → Usando chave: ${selected.name} (${this.currentIndex + 1}/${keys.length})`);
    return selected;
  }

  /**
   * Marca sucesso de uma requisição
   */
  recordSuccess(keyId) {
    db.prepare(`
      UPDATE gemini_keys 
      SET total_requests = total_requests + 1,
          successful_requests = successful_requests + 1,
          last_used = datetime('now'),
          consecutive_errors = 0
      WHERE id = ?
    `).run(keyId);
  }

  /**
   * Marca falha de uma requisição
   */
  recordFailure(keyId, isRateLimit = false) {
    const key = db.prepare('SELECT * FROM gemini_keys WHERE id = ?').get(keyId);
    if (!key) return;

    const updates = {
      total_requests: key.total_requests + 1,
      failed_requests: key.failed_requests + 1,
      consecutive_errors: key.consecutive_errors + 1
    };

    if (isRateLimit) {
      updates.rate_limit_hits = key.rate_limit_hits + 1;
      
      // Bloqueia temporariamente (aumenta tempo a cada hit)
      const blockMinutes = Math.min((key.rate_limit_hits + 1) * 2, 30); // Máximo 30 minutos
      updates.is_blocked = 1;
      updates.block_until = Date.now() + (blockMinutes * 60 * 1000);

      db.prepare(`
        UPDATE gemini_keys 
        SET total_requests = ?,
            failed_requests = ?,
            consecutive_errors = ?,
            rate_limit_hits = ?,
            last_rate_limit_at = datetime('now'),
            is_blocked = ?,
            block_until = ?,
            last_used = datetime('now')
        WHERE id = ?
      `).run(
        updates.total_requests,
        updates.failed_requests,
        updates.consecutive_errors,
        updates.rate_limit_hits,
        updates.is_blocked,
        updates.block_until,
        keyId
      );

      console.warn(`[KeyManager] ⚠️  Rate limit: ${key.name}. Bloqueada por ${blockMinutes} minutos.`);
    } else if (updates.consecutive_errors >= 3) {
      // Bloqueia após 3 erros consecutivos
      updates.is_blocked = 1;
      updates.block_until = Date.now() + (5 * 60 * 1000); // 5 minutos

      db.prepare(`
        UPDATE gemini_keys 
        SET total_requests = ?,
            failed_requests = ?,
            consecutive_errors = ?,
            is_blocked = ?,
            block_until = ?,
            last_used = datetime('now')
        WHERE id = ?
      `).run(
        updates.total_requests,
        updates.failed_requests,
        updates.consecutive_errors,
        updates.is_blocked,
        updates.block_until,
        keyId
      );

      console.warn(`[KeyManager] ⚠️  Muitos erros: ${key.name}. Bloqueada por 5 minutos.`);
    } else {
      db.prepare(`
        UPDATE gemini_keys 
        SET total_requests = ?,
            failed_requests = ?,
            consecutive_errors = ?,
            last_used = datetime('now')
        WHERE id = ?
      `).run(
        updates.total_requests,
        updates.failed_requests,
        updates.consecutive_errors,
        keyId
      );
    }
  }

  /**
   * Retorna estatísticas de todas as chaves
   */
  getStats() {
    const keys = db.prepare('SELECT * FROM gemini_keys ORDER BY id').all();
    
    return keys.map(key => ({
      id: key.id,
      name: key.name,
      enabled: key.enabled === 1,
      masked: this.maskKey(key.key),
      totalRequests: key.total_requests,
      successfulRequests: key.successful_requests,
      failedRequests: key.failed_requests,
      rateLimitHits: key.rate_limit_hits,
      lastUsed: key.last_used,
      lastRateLimitAt: key.last_rate_limit_at,
      isBlocked: key.is_blocked === 1,
      blockUntil: key.block_until,
      consecutiveErrors: key.consecutive_errors,
      successRate: key.total_requests > 0
        ? ((key.successful_requests / key.total_requests) * 100).toFixed(1) + '%'
        : 'N/A'
    }));
  }

  /**
   * Mascara a chave para exibição
   */
  maskKey(key) {
    if (!key || key.length < 8) return '***';
    return key.slice(0, 4) + '*'.repeat(Math.max(0, key.length - 8)) + key.slice(-4);
  }

  /**
   * Retorna total de chaves disponíveis
   */
  getAvailableCount() {
    const now = Date.now();
    const result = db.prepare(`
      SELECT COUNT(*) as count FROM gemini_keys 
      WHERE enabled = 1 
      AND (is_blocked = 0 OR block_until IS NULL OR block_until < ?)
    `).get(now);
    
    return result.count;
  }

  /**
   * Reseta estatísticas
   */
  resetStats() {
    db.prepare(`
      UPDATE gemini_keys 
      SET total_requests = 0,
          successful_requests = 0,
          failed_requests = 0,
          rate_limit_hits = 0,
          consecutive_errors = 0,
          is_blocked = 0,
          block_until = NULL
    `).run();
    
    console.log('[KeyManager] ✓ Estatísticas resetadas');
  }

  /**
   * Retorna todas as chaves (para migração/debug)
   */
  getAllKeys() {
    return db.prepare('SELECT * FROM gemini_keys ORDER BY id').all();
  }
}

// Singleton
const keyManager = new GeminiKeyManager();

export default keyManager;
