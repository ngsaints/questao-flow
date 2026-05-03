import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { fileURLToPath } from 'url';
import { runWithFilesJsonLock } from '../utils/filesJsonStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, '../../uploads');
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const fileFilter = (req, file, cb) => {
  const allowedMimes = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];
  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Only PDF, JPG, and PNG are allowed.'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 50 * 1024 * 1024 }
});

router.post('/', upload.array('files', 10), async (req, res) => {
  try {
    const uploadedFiles = req.files.map(file => ({
      id: uuidv4(),
      originalName: file.originalname,
      filename: file.filename,
      path: file.path,
      size: file.size,
      mimeType: file.mimetype,
      status: 'pending',
      uploadedAt: new Date().toISOString(),
      metadata: null
    }));

    await runWithFilesJsonLock(({ getFiles, saveFiles }) => {
      saveFiles([...getFiles(), ...uploadedFiles]);
    });

    res.json({
      success: true,
      files: uploadedFiles,
      message: `${uploadedFiles.length} file(s) uploaded successfully`
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/', async (req, res) => {
  const files = await runWithFilesJsonLock(({ getFiles }) => getFiles());
  res.json({ files });
});

router.delete('/:id', async (req, res) => {
  try {
    let notFound = false;
    await runWithFilesJsonLock(({ getFiles, saveFiles }) => {
      const files = getFiles();
      const fileIndex = files.findIndex(f => f.id === req.params.id);

      if (fileIndex === -1) {
        notFound = true;
        return;
      }

      const file = files[fileIndex];
      if (fs.existsSync(file.path)) {
        fs.unlinkSync(file.path);
      }

      const next = files.filter((_, i) => i !== fileIndex);
      saveFiles(next);
    });

    if (notFound) {
      return res.status(404).json({ error: 'File not found' });
    }

    res.json({ success: true, message: 'File deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
