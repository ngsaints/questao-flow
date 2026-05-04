import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

const configPath = path.join(__dirname, '../../data/config.json');

const getConfig = () => {
  if (!fs.existsSync(configPath)) {
    return { geminiApiKey: null, geminiConfigured: false };
  }
  const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  return {
    geminiApiKey: data.geminiApiKey || null,
    geminiConfigured: !!(data.geminiApiKey && data.geminiApiKey.trim())
  };
};

const saveConfig = (data) => {
  fs.writeFileSync(configPath, JSON.stringify(data, null, 2));
};

router.get('/', (req, res) => {
  res.status(410).json({
    error: 'Esta rota está DEPRECATED',
    message: 'Use /api/gemini-keys para gerenciar chaves API',
    redirect: '/gemini-keys'
  });
});

router.post('/', (req, res) => {
  res.status(410).json({
    error: 'Esta rota está DEPRECATED',
    message: 'Use /api/gemini-keys para gerenciar chaves API',
    redirect: '/gemini-keys'
  });
});

router.get('/status', (req, res) => {
  res.status(410).json({
    error: 'Esta rota está DEPRECATED',
    message: 'Use /api/gemini-keys para gerenciar chaves API',
    redirect: '/gemini-keys'
  });
});

export default router;