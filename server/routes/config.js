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
  const config = getConfig();
  const maskedKey = config.geminiApiKey
    ? `${config.geminiApiKey.slice(0, 4)}${'*'.repeat(Math.max(0, config.geminiApiKey.length - 8))}${config.geminiApiKey.slice(-4)}`
    : null;
  res.json({
    geminiConfigured: config.geminiConfigured,
    geminiApiKey: maskedKey
  });
});

router.post('/', (req, res) => {
  const { geminiApiKey } = req.body;
  const currentConfig = getConfig();
  const newConfig = { ...currentConfig, geminiApiKey: geminiApiKey || null };
  saveConfig(newConfig);
  const maskedKey = geminiApiKey
    ? `${geminiApiKey.slice(0, 4)}${'*'.repeat(Math.max(0, geminiApiKey.length - 8))}${geminiApiKey.slice(-4)}`
    : null;
  res.json({
    success: true,
    geminiConfigured: !!(geminiApiKey && geminiApiKey.trim()),
    geminiApiKey: maskedKey
  });
});

router.get('/status', (req, res) => {
  const config = getConfig();
  res.json({
    geminiConfigured: config.geminiConfigured,
    hasEnvVar: !!(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    source: config.geminiConfigured ? 'file' : (process.env.GEMINI_API_KEY ? 'env' : 'none')
  });
});

export default router;