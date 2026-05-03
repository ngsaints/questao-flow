import { GoogleGenerativeAI } from '@google/generative-ai';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const pdfjsDistRoot = path.join(__dirname, '../../node_modules/pdfjs-dist');
function pdfjsAssetBaseUrl(subDir) {
  const abs = path.join(pdfjsDistRoot, subDir);
  const withTrailing = abs.endsWith(path.sep) ? abs : abs + path.sep;
  return pathToFileURL(withTrailing).href;
}

let pdfjsPatched = false;
function patchPdfjsForNode() {
  if (pdfjsPatched) return;
  pdfjsPatched = true;
  const orig = fs.promises.readFile;
  fs.promises.readFile = (pathLike, options) => {
    if (typeof pathLike === 'string' && pathLike.startsWith('file:')) {
      return orig(new URL(pathLike), options);
    }
    return orig(pathLike, options);
  };
}

const GEMINI_VISION_CONFIG = {
  responseMimeType: 'application/json',
  temperature: 0.1
};

const MODEL_FALLBACK = ['gemini-2.5-flash', 'gemini-2.0-flash'];

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function parseGeminiJsonSafely(rawResponse) {
  const raw = String(rawResponse || '').trim();
  if (!raw) throw new Error('Resposta vazia do Gemini');

  try {
    return JSON.parse(raw);
  } catch {}

  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence?.[1]) {
    try {
      return JSON.parse(fence[1].trim());
    } catch {}
  }

  const start = raw.indexOf('[');
  if (start !== -1) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < raw.length; i++) {
      const ch = raw[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === '[') depth += 1;
      if (ch === ']') {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(raw.slice(start, i + 1));
          } catch {}
        }
      }
    }
  }

  throw new Error('Resposta do Gemini não pôde ser parseada como JSON');
}

async function renderPdfPageToImageData(filePath, pageNum, scale = 2.0) {
  patchPdfjsForNode();

  const pdfData = fs.readFileSync(filePath);
  const pdfDoc = await getDocument({
    data: new Uint8Array(pdfData),
    standardFontDataUrl: pdfjsAssetBaseUrl('standard_fonts'),
    cMapUrl: pdfjsAssetBaseUrl('cmaps'),
    wasmUrl: pdfjsAssetBaseUrl('wasm')
  }).promise;

  const page = await pdfDoc.getPage(pageNum);
  const viewport = page.getViewport({ scale });

  const width = Math.floor(viewport.width);
  const height = Math.floor(viewport.height);

  const canvas = {
    width,
    height,
    getContext: () => ({
      fillRect: () => {},
      clearRect: () => {},
      getImageData: () => ({ data: new Uint8Array(width * height * 4) }),
      putImageData: () => {},
      createImageData: () => ({ data: new Uint8Array(width * height * 4) }),
      setTransform: () => {},
      drawImage: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      stroke: () => {},
      fill: () => {},
      scale: () => {},
      translate: () => {},
      rotate: () => {},
      arc: () => {},
      fillText: () => {},
      measureText: () => ({ width: 0 })
    })
  };

  const canvasFactory = {
    create: (w, h) => {
      const pixelRatio = scale;
      const pw = Math.floor(w * pixelRatio);
      const ph = Math.floor(h * pixelRatio);
      const ctx = canvas.getContext();
      return {
        canvas: {
          width: pw,
          height: ph,
          getContext: () => ctx
        },
        width: pw,
        height: ph
      };
    },
    reset: () => {},
    destroy: () => {}
  };

  await page.render({
    canvasContext: canvas.getContext(),
    viewport,
    canvasFactory
  }).promise;

  const { canvas: canvasObj } = canvasFactory.create(width, height);
  const ctx = canvasObj.getContext('2d');

  await page.render({
    canvasContext: ctx,
    viewport,
    canvasFactory
  }).promise;

  const imageData = ctx.getImageData(0, 0, canvasObj.width, canvasObj.height);
  return {
    data: imageData.data,
    width: canvasObj.width,
    height: canvasObj.height
  };
}

function imageDataToPngBase64(imageData, width, height) {
  const zlib = require('zlib');

  const pixels = imageData;
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const crc32Table = (() => {
    const t = new Int32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      t[i] = c;
    }
    return t;
  })();

  function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc = crc32Table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function createChunk(type, data) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const typeBuffer = Buffer.from(type);
    const crcData = Buffer.concat([typeBuffer, data]);
    const crcValue = crc32(crcData);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crcValue);
    return Buffer.concat([length, typeBuffer, data, crc]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const rawData = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    rawData[y * (1 + width * 4)] = 0;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const outIdx = y * (1 + width * 4) + 1 + x * 4;
      rawData[outIdx] = pixels[idx];
      rawData[outIdx + 1] = pixels[idx + 1];
      rawData[outIdx + 2] = pixels[idx + 2];
      rawData[outIdx + 3] = pixels[idx + 3];
    }
  }

  const deflated = zlib.deflateSync(rawData, { level: 9 });

  const iend = Buffer.alloc(0);
  const ihdrChunk = createChunk('IHDR', ihdr);
  const idatChunk = createChunk('IDAT', deflated);
  const iendChunk = createChunk('IEND', iend);

  return Buffer.concat([pngSignature, ihdrChunk, idatChunk, iendChunk]).toString('base64');
}

async function extractTextFromPdfPage(filePath, pageNum) {
  patchPdfjsForNode();

  const pdfData = fs.readFileSync(filePath);
  const pdfDoc = await getDocument({
    data: new Uint8Array(pdfData),
    standardFontDataUrl: pdfjsAssetBaseUrl('standard_fonts'),
    cMapUrl: pdfjsAssetBaseUrl('cmaps'),
    wasmUrl: pdfjsAssetBaseUrl('wasm')
  }).promise;

  const page = await pdfDoc.getPage(pageNum);
  const textContent = await page.getTextContent();

  const items = (textContent?.items || [])
    .map(item => item?.str || '')
    .filter(Boolean)
    .join(' ');

  return items;
}

async function convertPdfPageToImage(filePath, pageNum, outputPath) {
  return new Promise((resolve, reject) => {
    const { exec } = require('child_process');
    const cmd = `pdftoppm -png -f ${pageNum} -l ${pageNum} -r 150 "${filePath}" "${outputPath}"`;
    exec(cmd, (err, stdout, stderr) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(outputPath + `.${pageNum}.png`);
    });
  });
}

async function processPdfPageByPage(filePath, metadata, apiKey, fileId, onProgress) {
  patchPdfjsForNode();

  const pdfData = fs.readFileSync(filePath);
  const pdfDoc = await getDocument({
    data: new Uint8Array(pdfData),
    standardFontDataUrl: pdfjsAssetBaseUrl('standard_fonts'),
    cMapUrl: pdfjsAssetBaseUrl('cmaps'),
    wasmUrl: pdfjsAssetBaseUrl('wasm')
  }).promise;

  const totalPages = pdfDoc.numPages;
  console.log(`[GeminiVision] Processando ${totalPages} páginas`);

  const genAI = new GoogleGenerativeAI(apiKey);
  const allQuestions = [];
  const errors = [];
  let quotaExceeded = false;

  const baseName = path.basename(filePath, '.pdf');
  const imagesDir = path.join(__dirname, '../../uploads/images');
  if (!fs.existsSync(imagesDir)) {
    fs.mkdirSync(imagesDir, { recursive: true });
  }

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    if (quotaExceeded) {
      console.log(`[GeminiVision] Parando por quota exceeded. Página ${pageNum} não processada.`);
      for (let p = pageNum; p <= totalPages; p++) {
        errors.push({ page: p, error: 'Quota exceeded - parar antes de continuar' });
      }
      break;
    }

    try {
      let base64Image = null;
      let text = null;
      let useImage = false;

      console.log(`[GeminiVision] Extraindo texto da página ${pageNum}/${totalPages}...`);
      text = await extractTextFromPdfPage(filePath, pageNum);

      if (!text || text.trim().length < 50) {
        console.log(`[GeminiVision] Página ${pageNum} sem texto suficiente, convertendo para imagem...`);
        try {
          const imagePath = path.join(imagesDir, `${baseName}_page_${pageNum}`);
          await convertPdfPageToImage(filePath, pageNum, imagePath);
          const fullImagePath = `${imagePath}.${pageNum}.png`;
          if (fs.existsSync(fullImagePath)) {
            const imageBuffer = fs.readFileSync(fullImagePath);
            base64Image = imageBuffer.toString('base64');
            useImage = true;
            console.log(`[GeminiVision] Imagem salva: ${fullImagePath}`);
          }
        } catch (imgErr) {
          console.error(`[GeminiVision] Conversão para imagem falhou: ${imgErr.message}`);
        }
      }

      let prompt;
      let contents;

      if (useImage && base64Image) {
        prompt = buildVisionPromptPage(pageNum, totalPages, metadata);
        contents = [{
          parts: [
            { inlineData: { mimeType: 'image/png', data: base64Image } },
            { text: prompt }
          ]
        }];
        console.log(`[GeminiVision] Enviando página ${pageNum} como imagem ao Gemini...`);
      } else {
        prompt = buildVisionPromptPageText(pageNum, totalPages, metadata);
        contents = [{
          parts: [{ text: `${prompt}\n\nTEXTO DA PÁGINA:\n${text || 'Sem texto extraído'}` }]
        }];
        console.log(`[GeminiVision] Enviando página ${pageNum} como texto ao Gemini...`);
      }

      let result;
      try {
        result = await generateWithModelFallback(genAI, contents);
      } catch (err) {
        if (err?.message?.includes('429') || err?.status === 429) {
          console.error(`[GeminiVision] QUOTA EXCEEDED na página ${pageNum}. Parando.`);
          quotaExceeded = true;
          for (let p = pageNum; p <= totalPages; p++) {
            errors.push({ page: p, error: 'Quota exceeded' });
          }
          break;
        }
        throw err;
      }

      const rawText = result?.response?.text?.() || '';

      let parsed;
      try {
        parsed = parseGeminiJsonSafely(rawText);
      } catch (err) {
        console.error(`[GeminiVision] Erro ao parsear página ${pageNum}:`, err.message);
        errors.push({ page: pageNum, error: err.message });
        if (pageNum < totalPages) await sleep(2000);
        continue;
      }

      const questions = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.questions)
        ? parsed.questions
        : [];

      console.log(`[GeminiVision] Página ${pageNum}: ${questions.length} questões`);

      const imageUrl = useImage ? `/uploads/images/${baseName}_page_${pageNum}.${pageNum}.png` : null;

      const pageQuestions = questions.map((q, i) => ({
        ...q,
        questao_idx: q.questao_idx || i + 1,
        numero_questao: q.numero_questao || q.questao_idx || i + 1,
        imagemUrl: q.tem_imagem ? imageUrl : null,
        pagina: pageNum
      }));

      allQuestions.push(...pageQuestions);

      if (onProgress) {
        onProgress(pageNum, totalPages, pageQuestions);
      }

      if (pageNum < totalPages) {
        await sleep(2000);
      }
    } catch (err) {
      console.error(`[GeminiVision] Erro na página ${pageNum}:`, err.message);
      errors.push({ page: pageNum, error: err.message });
      if (pageNum < totalPages) await sleep(2000);
    }
  }

  return { questions: allQuestions, errors, totalPages, quotaExceeded };
}

function buildVisionPromptPage(pageNum, totalPages, metadata = {}) {
  const discInfo = metadata.disciplina ? `\nDisciplina principal: ${metadata.disciplina}` : '';
  const yearInfo = metadata.ano ? `\nAno: ${metadata.ano}` : '';
  const bancaInfo = metadata.banca ? `\nBanca: ${metadata.banca}` : '';

  return `Você é um extrator de dados hiper-preciso de provas de concurso. Analise esta imagem de uma página de prova e extraia TODAS as questões encontradas.

PÁGINA ${pageNum} de ${totalPages}${discInfo}${yearInfo}${bancaInfo}

REGRAS CRÍTICAS:
1. Extraia TODAS as questões visíveis nesta página, SEM PULAR NENHUMA.
2. Questões podem começar com: "1.", "1)", "Q1.", "Questão 1", etc.
3. Alternativas: A, B, C, D, E (pode ser "A)", "A.", "A-")
4. Preserve o texto EXATAMENTE como aparece - NÃO reescreva.
5. Se houver gabarito visível, associe cada questão à sua resposta.
6. Ignore cabeçalhos e rodapés.
7. IMPORTANTE: Se uma questão possui gráfico, imagem, tabela ou figura importante para sua resolução, marque "tem_imagem": true.

FORMATO JSON:
{
  "questions": [
    {
      "questao_idx": 1,
      "numero_questao": 1,
      "disciplina": "Disciplina",
      "enunciado": "Texto do enunciado",
      "tem_imagem": true,
      "alternativas": {"A": "...", "B": "...", "C": "...", "D": "...", "E": "..."},
      "resposta_correta": "A",
      "resolucao": ""
    }
  ]
}`;
}

function buildVisionPromptPageText(pageNum, totalPages, metadata = {}) {
  const discInfo = metadata.disciplina ? `\nDisciplina principal: ${metadata.disciplina}` : '';
  const yearInfo = metadata.ano ? `\nAno: ${metadata.ano}` : '';
  const bancaInfo = metadata.banca ? `\nBanca: ${metadata.banca}` : '';

  return `Você é um extrator de dados hiper-preciso de provas de concurso. Analise o texto extraído de uma página de prova e extraia TODAS as questões encontradas.

PÁGINA ${pageNum} de ${totalPages}${discInfo}${yearInfo}${bancaInfo}

REGRAS CRÍTICAS:
1. Extraia TODAS as questões do texto, SEM PULAR NENHUMA.
2. Questões podem começar com: "1.", "1)", "Q1.", "Questão 1", etc.
3. Alternativas: A, B, C, D, E (pode ser "A)", "A.", "A-")
4. Preserve o texto EXATAMENTE como aparece - NÃO reescreva.
5. Se houver gabarito, associe cada questão à sua resposta.
6. Ignore cabeçalhos e rodapés.

FORMATO JSON:
{
  "questions": [
    {
      "questao_idx": 1,
      "numero_questao": 1,
      "disciplina": "Disciplina",
      "enunciado": "Texto do enunciado",
      "alternativas": {"A": "...", "B": "...", "C": "...", "D": "...", "E": "..."},
      "resposta_correta": "A",
      "resolucao": ""
    }
  ]
}`;
}

function buildVisionPrompt(metadata = {}) {
  const discInfo = metadata.disciplina ? `\nDisciplina principal: ${metadata.disciplina}` : '';
  const yearInfo = metadata.ano ? `\nAno: ${metadata.ano}` : '';
  const bancaInfo = metadata.banca ? `\nBanca: ${metadata.banca}` : '';

  return `Você é um extrator de dados hiper-preciso de provas de concurso. Analise este documento PDF e extraia TODAS as questões encontradas.

INFORMAÇÕES DO DOCUMENTO:${discInfo}${yearInfo}${bancaInfo}

REGRAS CRÍTICAS DE EXTRAÇÃO:
1. Analise CADA PÁGINA do documento e extraia TODAS as questões, sem pular nenhuma.
2. Questões podem começar com diversos padrões: "1.", "1)", "Q1.", "Questão 1", números no início de linha, etc.
3. Alternativas podem ser A, B, C, D, E (maiúsculas ou minúsculas) em diferentes formatos: "A)", "A.", "A-"
4. Preserve o texto EXATAMENTE como aparece - NÃO reescreva, não corrija, não formate fórmulas matemáticas.
5. Localize e associe a tabela de gabarito (respostas corretas) no final do documento.
6. Se houver múltiplas disciplinas (Matemática, Português, etc.), identifique cada uma.
7. Preserve caracteres especiais, símbolos matemáticos e formatação.
8. Ignore cabeçalhos repetitivos, rodapés e numeração de páginas.

PARA CADA QUESTÃO, EXTRAIA:
- numero_questao: número da questão conforme aparece no documento
- disciplina: disciplina/matéria identificada
- enunciado: texto completo do enunciado (pode conter parágrafos)
- alternativas: objeto com A, B, C, D, E e seus textos completos
- resposta_correta: letra do gabarito (A, B, C, D ou E) - OBRIGATÓRIO extrair do gabarito
- resolucao: explicação se disponível, ou string vazia

FORMATO JSON DE RESPOSTA:
{
  "questions": [
    {
      "numero_questao": 1,
      "disciplina": "Matemática",
      "enunciado": "Em um triângulo retângulo...",
      "alternativas": {
        "A": "Valor de x = 3",
        "B": "Valor de x = 5",
        "C": "Valor de x = 7",
        "D": "Valor de x = 9",
        "E": "Valor de x = 11"
      },
      "resposta_correta": "C",
      "resolucao": ""
    }
  ],
  "gabarito_encontrado": true,
  "total_questoes_identificadas": 10
}

Retorne APENAS o JSON válido, sem texto antes ou depois.`;
}

async function uploadFileToGemini(genAI, filePath, mimeType) {
  const fileSize = fs.statSync(filePath).size;
  const maxInlineSize = 20 * 1024 * 1024;

  if (fileSize <= maxInlineSize) {
    const fileBuffer = fs.readFileSync(filePath);
    const base64Data = fileBuffer.toString('base64');
    return {
      inlineData: { mimeType, data: base64Data }
    };
  }

  console.log(`[GeminiVision] Upload via File API (${(fileSize / 1024 / 1024).toFixed(2)}MB)`);

  try {
    const fileUpload = await genAI.files.upload({
      file: filePath,
      config: { mimeType }
    });
    console.log(`[GeminiVision] File uploaded: ${fileUpload.uri}`);
    return { fileUri: fileUpload.uri, mimeType };
  } catch (uploadErr) {
    console.error('[GeminiVision] File API upload failed, trying inline:', uploadErr.message);
    const fileBuffer = fs.readFileSync(filePath);
    const base64Data = fileBuffer.toString('base64');
    return { inlineData: { mimeType, data: base64Data } };
  }
}

async function generateWithModelFallback(genAI, contents) {
  let lastError;

  for (let i = 0; i < MODEL_FALLBACK.length; i++) {
    const modelName = MODEL_FALLBACK[i];
    const model = genAI.getGenerativeModel({ model: modelName });

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        console.log(`[GeminiVision] Tentando modelo: ${modelName} (attempt ${attempt}/3)`);
        const result = await model.generateContent({
          contents,
          generationConfig: GEMINI_VISION_CONFIG
        });
        console.log(`[GeminiVision] Sucesso com modelo: ${modelName}`);
        return result;
      } catch (err) {
        console.error(`[GeminiVision] Falha com ${modelName} attempt ${attempt}:`, err?.message);
        lastError = err;
        const status = Number(err?.status);

        if ((status === 429 || status === 503 || status === 400) && attempt < 3) {
          const delay = err?.retryDelay || 10000;
          console.warn(`[GeminiVision] Rate limit; aguardando ${delay}ms...`);
          await sleep(delay);
          continue;
        }

        if (err?.message?.includes('not found') || err?.message?.includes('does not exist')) {
          console.warn(`[GeminiVision] Modelo ${modelName} não existe; tentando próximo...`);
          break;
        }

        if (attempt < 3 && err?.message?.includes('timeout')) {
          console.warn(`[GeminiVision] Timeout; retry...`);
          await sleep(5000);
          continue;
        }

        throw err;
      }
    }

    if (i < MODEL_FALLBACK.length - 1) {
      await sleep(2000);
    }
  }

  throw lastError || new Error('Todos os modelos falharam');
}

export async function extractQuestionsFromPdfVision(filePath, metadata = {}, apiKey, fileId = null, onProgress = null) {
  if (!apiKey) throw new Error('GEMINI_API_KEY não fornecida');

  if (!fs.existsSync(filePath)) {
    throw new Error(`Arquivo não encontrado: ${filePath}`);
  }

  const fileSize = fs.statSync(filePath).size;
  console.log(`[GeminiVision] Processando PDF: ${path.basename(filePath)} (${(fileSize / 1024 / 1024).toFixed(2)}MB)`);
  console.log('[GeminiVision] Usando método: página por página (prioridade)');

  const progressFile = path.join(__dirname, `../../data/progress_${fileId}.json`);

  const saveProgress = (page, total, questions, status, error = null) => {
    const progress = {
      fileId,
      fileName: path.basename(filePath),
      page,
      totalPages: total,
      status,
      questionsExtracted: questions,
      error,
      updatedAt: new Date().toISOString()
    };
    fs.writeFileSync(progressFile, JSON.stringify(progress, null, 2));
    console.log(`[GeminiVision] Progresso: página ${page}/${total} - ${questions} questões - ${status}`);
  };

  saveProgress(0, 0, 0, 'started');

  const pageResult = await processPdfPageByPage(filePath, metadata, apiKey, fileId, (page, total, questions) => {
    saveProgress(page, total, questions.length, 'processing');
    if (onProgress) onProgress(page, total, questions);
  });

  if (pageResult.quotaExceeded) {
    saveProgress(pageResult.processedPages, pageResult.totalPages, pageResult.questions.length, 'quota_exceeded');
  } else {
    saveProgress(pageResult.totalPages, pageResult.totalPages, pageResult.questions.length, 'completed');
  }

  return {
    questions: pageResult.questions,
    totalPages: pageResult.totalPages,
    processedPages: pageResult.totalPages - pageResult.errors.length,
    errors: pageResult.errors,
    quotaExceeded: pageResult.quotaExceeded,
    audit: {
      mode: 'gemini-vision',
      method: 'page-by-page',
      questionsExtracted: pageResult.questions.length,
      pagesWithErrors: pageResult.errors.length,
      quotaExceeded: pageResult.quotaExceeded
    }
  };
}

export async function extractQuestionsFromImageVision(filePath, metadata = {}, apiKey) {
  if (!apiKey) throw new Error('GEMINI_API_KEY não fornecida');

  const genAI = new GoogleGenerativeAI(apiKey);

  if (!fs.existsSync(filePath)) {
    throw new Error(`Arquivo não encontrado: ${filePath}`);
  }

  const buffer = fs.readFileSync(filePath);
  const base64Image = buffer.toString('base64');

  const ext = path.extname(filePath).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';

  console.log(`[GeminiVision] Processando imagem: ${path.basename(filePath)}`);

  const prompt = buildVisionPrompt(metadata);

  const contents = [
    {
      parts: [
        { inlineData: { mimeType, data: base64Image } },
        { text: prompt }
      ]
    }
  ];

  let result;
  try {
    result = await generateWithModelFallback(genAI, contents);
  } catch (err) {
    console.error('[GeminiVision] Erro na geração:', err.message);
    throw err;
  }

  const rawText = result?.response?.text?.() || '';

  let parsed;
  try {
    parsed = parseGeminiJsonSafely(rawText);
  } catch (err) {
    console.error('[GeminiVision] Erro ao parsear JSON:', err.message);
    throw new Error(`Falha ao parsear resposta do Gemini: ${err.message}`);
  }

  const questions = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.questions)
    ? parsed.questions
    : [];

  console.log(`[GeminiVision] Extração concluída: ${questions.length} questões`);

  return {
    questions,
    totalPages: 1,
    processedPages: 1,
    errors: [],
    audit: {
      mode: 'gemini-vision',
      method: 'inline-image',
      questionsExtracted: questions.length
    }
  };
}