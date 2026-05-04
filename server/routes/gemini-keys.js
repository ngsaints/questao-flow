import express from 'express';
import keyManager from '../utils/geminiKeyManager.js';

const router = express.Router();

/**
 * GET /api/gemini-keys
 * Lista todas as chaves e suas estatísticas
 */
router.get('/', (req, res) => {
  try {
    const stats = keyManager.getStats();
    res.json({
      keys: stats,
      availableCount: keyManager.getAvailableCount(),
      totalCount: stats.length
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/gemini-keys
 * Adiciona uma nova chave
 */
router.post('/', (req, res) => {
  try {
    const { key, name } = req.body;
    
    if (!key) {
      return res.status(400).json({ error: 'Chave é obrigatória' });
    }
    
    keyManager.addKey(key, name || 'Unnamed Key');
    
    res.json({
      success: true,
      message: 'Chave adicionada com sucesso',
      stats: keyManager.getStats()
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

/**
 * DELETE /api/gemini-keys/:id
 * Remove uma chave
 */
router.delete('/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id);
    
    if (isNaN(id)) {
      return res.status(400).json({ error: 'ID inválido' });
    }
    
    keyManager.removeKey(id);
    
    res.json({
      success: true,
      message: 'Chave removida com sucesso',
      stats: keyManager.getStats()
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

/**
 * PATCH /api/gemini-keys/:id/toggle
 * Habilita/desabilita uma chave
 */
router.patch('/:id/toggle', (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const { enabled } = req.body;
    
    if (isNaN(id)) {
      return res.status(400).json({ error: 'ID inválido' });
    }
    
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'Campo "enabled" deve ser boolean' });
    }
    
    keyManager.toggleKey(id, enabled);
    
    res.json({
      success: true,
      message: `Chave ${enabled ? 'habilitada' : 'desabilitada'} com sucesso`,
      stats: keyManager.getStats()
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

/**
 * POST /api/gemini-keys/reset-stats
 * Reseta estatísticas de todas as chaves
 */
router.post('/reset-stats', (req, res) => {
  try {
    keyManager.resetStats();
    
    res.json({
      success: true,
      message: 'Estatísticas resetadas com sucesso',
      stats: keyManager.getStats()
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
