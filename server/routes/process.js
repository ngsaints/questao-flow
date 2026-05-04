import express from 'express';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { fileURLToPath, pathToFileURL } from 'url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import Tesseract from 'tesseract.js';
import {
  parseQuestionsWithGeminiDetailed,
  preprocessExtractedText
} from '../utils/geminiParse.js';
import {
  extractQuestionsFromPdfVision,
  extractQuestionsFromImageVision
} from '../utils/geminiVisionParse.js';
import { runWithFilesJsonLock } from '../utils/filesJsonStore.js';
import {
  hardenQuestionFields,
  inferDisciplinaFromBlock,
  normalizeRespostaCorreta
} from '../utils/questionNormalize.js';
import { shortAlternativeContentIsPlausible } from '../utils/alternativeValidation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configCache = { value: null, loadedAt: 0 };
const CONFIG_CACHE_TTL = 5000;

const loadGeminiApiKey = () => {
  const now = Date.now();
  if (configCache.value && (now - configCache.loadedAt) < CONFIG_CACHE_TTL) {
    return configCache.value;
  }
  try {
    const configPath = path.join(__dirname, '../../data/config.json');
    if (fs.existsSync(configPath)) {
      const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      configCache.value = (data.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
    } else {
      configCache.value = (process.env.GEMINI_API_KEY || '').trim();
    }
  } catch {
    configCache.value = (process.env.GEMINI_API_KEY || '').trim();
  }
  configCache.loadedAt = now;
  return configCache.value;
};

const getGeminiApiKey = () => loadGeminiApiKey();

function getMaskedGeminiKey() {
  const key = getGeminiApiKey();
  if (!key) return '[undefined]';
  const prefix = key.slice(0, 4);
  return `${prefix}${'*'.repeat(Math.max(0, key.length - 4))}`;
}

/** pdfjs-dist 5+ needs file:// base URLs ending in / for Node (standard fonts, cmaps, wasm). */
const pdfjsDistRoot = path.join(__dirname, '../../node_modules/pdfjs-dist');
function pdfjsAssetBaseUrl(subDir) {
  const abs = path.join(pdfjsDistRoot, subDir);
  const withTrailing = abs.endsWith(path.sep) ? abs : abs + path.sep;
  return pathToFileURL(withTrailing).href;
}

/** pdfjs NodeBinaryDataFactory passes `file://` strings to fs.readFile; Node requires `new URL(...)`. */
let pdfjsReadFilePatched = false;
function patchFsReadFileForPdfjsFileUrls() {
  if (pdfjsReadFilePatched) return;
  pdfjsReadFilePatched = true;
  const orig = fs.promises.readFile;
  fs.promises.readFile = (pathLike, options) => {
    if (typeof pathLike === 'string' && pathLike.startsWith('file:')) {
      return orig(new URL(pathLike), options);
    }
    return orig(pathLike, options);
  };
}

const router = express.Router();

async function runOcrOnFilePath(filePath, sourceLabel) {
  console.log(`[OCR Fallback] Iniciando OCR via Tesseract para ${sourceLabel}`);
  const result = await Tesseract.recognize(filePath, 'por', {
    logger: m => {
      if (m.status === 'recognizing text') {
        console.log(`[OCR Fallback] ${Math.round(m.progress * 100)}%`);
      }
    }
  });
  const text = String(result?.data?.text || '');
  console.log('[OCR Fallback] OCR concluido', { chars: text.length });
  return {
    text,
    words: result?.data?.words || [],
    confidence: result?.data?.confidence
  };
}

function normalizePdfToken(value) {
  return String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pageTextContentToStructuredLines(content) {
  const items = (content?.items || [])
    .map((item) => {
      const str = normalizePdfToken(item?.str || '');
      const tr = Array.isArray(item?.transform) ? item.transform : [];
      const x = Number(tr[4] || 0);
      const y = Number(tr[5] || 0);
      return { str, x, y };
    })
    .filter((it) => it.str.length > 0);

  items.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 0.8) return b.y - a.y;
    return a.x - b.x;
  });

  const lines = [];
  const yTol = 2.2;
  for (const it of items) {
    const last = lines[lines.length - 1];
    if (!last || Math.abs(last.y - it.y) > yTol) {
      lines.push({ y: it.y, parts: [it] });
    } else {
      last.parts.push(it);
    }
  }

  return lines
    .map((line) => line.parts.sort((a, b) => a.x - b.x).map((p) => p.str).join(' '))
    .map((s) => s.replace(/[ \t]{2,}/g, ' ').trim())
    .filter(Boolean);
}

const getQuestions = () => {
  const qPath = path.join(__dirname, '../../data/questions.json');
  return fs.existsSync(qPath) ? JSON.parse(fs.readFileSync(qPath, 'utf8')) : [];
};

const saveQuestions = (data) => {
  fs.writeFileSync(path.join(__dirname, '../../data/questions.json'), JSON.stringify(data, null, 2));
};

const getMetrics = () => {
  const mPath = path.join(__dirname, '../../data/metrics.json');
  return fs.existsSync(mPath) ? JSON.parse(fs.readFileSync(mPath, 'utf8')) : {};
};

const saveMetrics = (data) => {
  fs.writeFileSync(path.join(__dirname, '../../data/metrics.json'), JSON.stringify(data, null, 2));
};

/** Corta gabarito e páginas seguintes do bloco para o parser local (evita E) ... GABARITO). */
function truncateLocalQuestionBlock(raw) {
  let s = String(raw || '');
  const pageIdx = s.search(/\n===\s*PAGE\s+\d+\s*===/i);
  if (pageIdx !== -1) s = s.slice(0, pageIdx);
  const gabIdx = s.search(/(?:^|\n)\s*GABARITO\b/i);
  if (gabIdx !== -1) s = s.slice(0, gabIdx);
  return s.trim();
}

const parseQuestions = (text, metadata = {}) => {
  const questions = [];
  const normalizedText = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  const leadingQuestionNumber = (block) => {
    const t = String(block || '').trim();
    let m = t.match(/^(\d{1,3})(?:\s*[.)]|\s{1,8})/);
    if (m) return Number(m[1]);
    m = t.match(/(?<![A-E)\]])(?<=[\d.:)\]°])\s+(\d{1,3})(?:\s*[.)]\s+|\s{1,8}(?=[A-ZÀ-Ú]))/);
    return m ? Number(m[1]) : null;
  };

  /**
   * Início de questão: linha "1." / "1 )" / "1 Texto", ou "…2026 1 Qual" (só se a letra após o nº for maiúscula,
   * para não cortar "3x" em equações).
   */
  const numberedQuestionBoundary =
    /(?=QUEST[AÃ]O\s*\d|(?:^|\n)\d{1,3}(?:\s*[.)]\s+|\s{1,8}(?=[A-ZÀ-Ú\d"'(]))|(?<![A-E)\]])(?<=[\d.:)\]°])\s+\d{1,3}(?:\s*[.)]\s+|\s{1,8}(?=[A-ZÀ-Ú])))/gim;
  const looksLikeNumberedQuestionBlock = (q) => {
    const t = q.trim();
    return (
      /^\d{1,3}\s*[.)]\s*\S/m.test(t) ||
      /^\d{1,3}\s{1,8}[A-ZÀ-Ú\d"'(]/m.test(t) ||
      /(?<![A-E)\]])(?<=[\d.:)\]°])\s+\d{1,3}\s{1,8}[A-ZÀ-Ú]/.test(t)
    );
  };

  const questionBlocks = normalizedText
    .split(numberedQuestionBoundary)
    .filter(block => block.trim().length > 20)
    .map(block => block.trim());

  const meaningfulBlocks = questionBlocks.filter(looksLikeNumberedQuestionBlock);

  if (meaningfulBlocks.length > 1) {
    meaningfulBlocks.forEach((block) => {
      const qNum = leadingQuestionNumber(block) ?? questions.length + 1;
      const question = extractQuestionFromBlock(block, qNum, metadata);
      if (question) questions.push(question);
    });
  } else {
    const numberedQuestions = normalizedText
      .split(numberedQuestionBoundary)
      .map(s => s.trim())
      .filter(looksLikeNumberedQuestionBlock);

    if (numberedQuestions.length > 0) {
      numberedQuestions.forEach((block) => {
        const qNum = leadingQuestionNumber(block) ?? questions.length + 1;
        const question = extractQuestionFromBlock(block, qNum, metadata);
        if (question) questions.push(question);
      });
    } else {
      const singleQuestion = extractSingleQuestion(normalizedText, metadata);
      if (singleQuestion) questions.push(singleQuestion);
    }
  }

  return questions;
};

const extractQuestionFromBlock = (block, questionNumber, metadata) => {
  let workBlock = truncateLocalQuestionBlock(block);
  const embeddedStart = workBlock.search(
    /(?<![A-E)\]])(?<=[\d.:)\]°])\s+\d{1,3}(?:\s*[.)]\s+|\s{1,8}(?=[A-ZÀ-Ú]))/
  );
  if (embeddedStart !== -1) {
    const tail = workBlock.slice(embeddedStart).replace(/^\s+/, '').trim();
    if (/^\d{1,3}/.test(tail)) workBlock = tail;
  }
  const cleanBlock = workBlock.replace(/^\d{1,3}(?:\s*[.)]\s*|\s+)/, '').trim();
  const enunciadoMatch = cleanBlock.match(/^([A-ZÀ-Ú][^.!?]*[?])/);
  let enunciado = enunciadoMatch ? enunciadoMatch[1].trim() : cleanBlock.substring(0, 200).trim();

  if (!enunciado.match(/[?]$/)) {
    const sentences = enunciado.split(/[.!?]/);
    if (sentences.length > 1) {
      enunciado = sentences.slice(0, 2).join('.') + '?';
    } else {
      enunciado = enunciado + '?';
    }
  }

  const alternatives = {};
  const altRegex = /([A-E])\s*[.)]\s*([^]+?)(?=(?:[A-E]\s*[.)])|$)/gi;
  let altMatch;
  while ((altMatch = altRegex.exec(workBlock)) !== null) {
    alternatives[altMatch[1].toUpperCase()] = altMatch[2].trim().substring(0, 500);
  }
  for (const k of Object.keys(alternatives)) {
    alternatives[k] = String(alternatives[k] || '')
      .split(/\s*GABARITO\b/i)[0]
      .trim()
      .substring(0, 500);
  }

  if (Object.keys(alternatives).length < 4) {
    const simpleAltRegex = /([A-E])\s*([^.!?\n]{10,200})/gi;
    const found = [];
    let simpleMatch;
    while ((simpleMatch = simpleAltRegex.exec(workBlock)) !== null) {
      if (!found.includes(simpleMatch[1])) {
        alternatives[simpleMatch[1].toUpperCase()] = simpleMatch[2].trim();
        found.push(simpleMatch[1]);
      }
    }
  }

  const answerPatterns = [
    /resposta\s*(correta|certa|certo)?\s*:?\s*([A-E])\b/i,
    /gabarito\s*(?:final)?\s*:?\s*([A-E])\b/i,
    /resposta\s*:?\s*([A-E])\b/i,
    /alternativa\s*(?:correta)?\s*:?\s*([A-E])\b/i,
    /resp\.?\s*:?\s*([A-E])\b/i
  ];

  let respostaRaw = null;
  for (const pattern of answerPatterns) {
    const m = pattern.exec(block);
    if (m) {
      respostaRaw = m[m.length - 1];
      break;
    }
  }
  if (!respostaRaw && Number.isInteger(questionNumber) && questionNumber > 0) {
    const compact = block.match(
      new RegExp(`(?:^|[\\s;.,|])${questionNumber}\\s*[-:.)]?\\s*([A-E])\\b`, 'im')
    );
    if (compact) respostaRaw = compact[1];
  }
  const respostaCorreta = normalizeRespostaCorreta(respostaRaw || '', alternatives);

  const resolucaoMatch = workBlock.match(/Resolu(c)?(ão|ção)[\s:]*([^]+?)(?=Quest[aã]o|$)/is);
  const resolucao = resolucaoMatch ? resolucaoMatch[3].trim() : '';

  if (Object.keys(alternatives).length < 4) {
    return null;
  }

  const enunciadoTrim = (enunciado || '').trim();
  if (enunciadoTrim.length < 5) {
    return null;
  }

  const disciplina = inferDisciplinaFromBlock(block, metadata.disciplina || '');

  return {
    id: `q_${Date.now()}_${questionNumber}`,
    numero_questao: questionNumber,
    disciplina,
    assunto: metadata.assunto || '',
    subassunto: metadata.subassunto || '',
    banca: metadata.banca || '',
    ano: metadata.ano || null,
    nivel: metadata.nivel || '',
    enunciado: enunciadoTrim.substring(0, 2000),
    alternativas: alternatives,
    resposta_correta: respostaCorreta || 'A',
    resolucao: resolucao.substring(0, 2000),
    imagens: []
  };
};

const extractSingleQuestion = (text, metadata) => {
  const sentences = text.split(/(?<=[.!?])\s+/);
  let enunciado = '';
  const alternatives = {};

  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i].trim();
    if (sentence.length > 30 && !enunciado) {
      enunciado = sentence.endsWith('?') ? sentence : sentence + '?';
    }
    if (enunciado && sentence.length > 10 && sentence.length < 300) {
      const firstChar = sentence[0];
      if (/[A-E]/.test(firstChar) && !sentence.startsWith('alternativa')) {
        alternatives[firstChar] = sentence;
      }
    }
  }

  if (Object.keys(alternatives).length < 4 || !enunciado) {
    return null;
  }

  const disciplina = inferDisciplinaFromBlock(text, metadata.disciplina || '');
  const gab = text.match(/gabarito\s*:?\s*([A-E])\b/i);
  const resposta_correta = normalizeRespostaCorreta(gab?.[1] || '', alternatives);

  return {
    id: `q_${Date.now()}`,
    numero_questao: 1,
    disciplina,
    assunto: metadata.assunto || '',
    subassunto: metadata.subassunto || '',
    banca: metadata.banca || '',
    ano: metadata.ano || null,
    nivel: metadata.nivel || '',
    enunciado: enunciado || text.substring(0, 200),
    alternativas: alternatives,
    resposta_correta,
    resolucao: '',
    imagens: []
  };
};

const validateQuestion = (question) => {
  const errors = [];
  const warnings = [];

  if (!question.enunciado || question.enunciado.trim().length < 5) {
    errors.push('Enunciado não pode estar vazio ou ser muito curto');
  }

  const alternatives = question.alternativas || {};
  const altKeys = Object.keys(alternatives).filter(k => /^[A-E]$/.test(k));

  if (altKeys.length < 4) {
    errors.push(`Mínimo de 4 alternativas necessárias (atualmente: ${altKeys.length})`);
  }

  if (altKeys.length > 5) {
    errors.push(`Máximo de 5 alternativas permitido (atualmente: ${altKeys.length})`);
  }

  const validAnswers = ['A', 'B', 'C', 'D', 'E'];
  if (!validAnswers.includes(question.resposta_correta)) {
    errors.push('Resposta correta deve ser uma das alternativas: A, B, C, D ou E');
  }

  const answerKey = question.resposta_correta?.toUpperCase();
  if (answerKey && !alternatives[answerKey]) {
    errors.push(`Alternativa ${answerKey} está marcada como correta mas não existe nas alternativas`);
  }

  if (question.enunciado && question.enunciado.length > 5000) {
    warnings.push('Enunciado muito longo (>5000 caracteres)');
  }

  for (const [key, value] of Object.entries(alternatives)) {
    const trimmed = value != null ? String(value).trim() : '';
    if (!trimmed) {
      warnings.push(`Alternativa ${key} parece estar vazia ou muito curta`);
    } else if (trimmed.length < 3 && !shortAlternativeContentIsPlausible(trimmed)) {
      warnings.push(`Alternativa ${key} parece estar vazia ou muito curta`);
    }
    if (value && String(value).length > 1000) {
      warnings.push(`Alternativa ${key} muito longa (>1000 caracteres)`);
    }
  }

  const hasLowConfidence = question.confidence && question.confidence < 0.7;
  if (hasLowConfidence) {
    warnings.push('Baixa confiança na extração');
  }

  return { valid: errors.length === 0, errors, warnings };
};

const countValidParsed = (questions) =>
  questions.reduce((n, q) => n + (validateQuestion(q).valid ? 1 : 0), 0);

function parseQuestionsLocalFallback(cleanedText, extractedText, metadata) {
  let local = parseQuestions(cleanedText || '', metadata);
  if (local.length === 0 && String(extractedText || '').trim()) {
    local = parseQuestions(extractedText, metadata);
  }
  return local;
}

/**
 * Com skipGemini=false: tenta Gemini; se falhar totalmente ou não houver questões válidas, usa parser local (regex).
 * Com skipGemini=true: apenas parser local.
 */
async function resolveParsedQuestions(extractedText, metadata, { skipGemini } = {}) {
  const key = getGeminiApiKey();
  const cleanedText = preprocessExtractedText(extractedText || '');
  const trimmed = cleanedText.trim();

  const runLocalParser = () => {
    const localQs = parseQuestionsLocalFallback(cleanedText, extractedText, metadata);
    const hardened = localQs.map(q =>
      hardenQuestionFields(q, metadata, { preferInfer: true })
    );
    const validas = countValidParsed(hardened);
    console.log('[Process] Parser local (regex) concluido', {
      totalQuestoes: hardened.length,
      validas
    });
    return {
      questions: hardened,
      audit: {
        mode: 'local-regex',
        extractedAfterDedupe: hardened.length,
        validas
      }
    };
  };

  if (skipGemini) {
    console.log('[Process] skipGemini=true; usando apenas parser local (regex)');
    return runLocalParser();
  }

  if (!key) {
    console.warn('[Process] GEMINI_API_KEY ausente; usando parser local (regex)');
    return runLocalParser();
  }

  if (trimmed.length === 0) {
    console.warn('[Process] Texto limpo vazio; usando parser local no texto bruto se existir');
    return runLocalParser();
  }

  try {
    console.log('[Process] Tentando extracao com Gemini', {
      cleanedChars: cleanedText.length,
      metadata
    });
    const geminiResult = await parseQuestionsWithGeminiDetailed(cleanedText, metadata);
    const geminiQs = geminiResult.questions;
    const validas = countValidParsed(geminiQs);
    console.log('[Process] Resposta Gemini recebida', {
      totalQuestoes: geminiQs.length,
      validas,
      audit: geminiResult.audit
    });

    if (geminiQs.length > 0 && validas > 0) {
      const hardenedGem = geminiQs.map(q =>
        hardenQuestionFields(q, metadata, { preferInfer: false })
      );
      const validasH = countValidParsed(hardenedGem);
      return {
        questions: hardenedGem,
        audit: {
          ...geminiResult.audit,
          validas: validasH
        }
      };
    }

    console.warn('[Process] Gemini sem resultado utilizavel; fallback parser local (regex)', {
      totalQuestoes: geminiQs.length,
      validas
    });
  } catch (err) {
    console.warn('[Process] Gemini falhou; fallback parser local (regex)', {
      message: err?.message,
      name: err?.name,
      status: err?.status,
      statusText: err?.statusText
    });
  }

  return runLocalParser();
}

async function extractTextFromFile(file) {
  let extractedText = '';
  const images = [];

  if (file.mimeType === 'application/pdf') {
    patchFsReadFileForPdfjsFileUrls();
    const pdfData = fs.readFileSync(file.path);
    const pdfDoc = await getDocument({
      data: new Uint8Array(pdfData),
      standardFontDataUrl: pdfjsAssetBaseUrl('standard_fonts'),
      cMapUrl: pdfjsAssetBaseUrl('cmaps'),
      wasmUrl: pdfjsAssetBaseUrl('wasm')
    }).promise;
    let text = '';
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      const page = await pdfDoc.getPage(i);
      const content = await page.getTextContent();
      const lines = pageTextContentToStructuredLines(content);
      text += `\n=== PAGE ${i} ===\n${lines.join('\n')}\n`;
    }
    extractedText = text;
    console.log('\n--- Texto bruto (primeiros 200 chars) ---\n', String(extractedText || '').substring(0, 200));

    const cleanedFromPdfJs = preprocessExtractedText(extractedText);
    console.log('[PDF Extract] chars extraidos', {
      rawChars: String(extractedText || '').trim().length,
      cleanedChars: cleanedFromPdfJs.trim().length
    });

    if (cleanedFromPdfJs.trim().length < 50) {
      console.warn('[PDF Extract] Texto insuficiente apos limpeza; acionando OCR fallback obrigatorio');
      const ocr = await runOcrOnFilePath(file.path, `PDF ${file.id}`);
      extractedText = ocr.text;
      images.push(...(ocr.words || []).map(w => ({ text: w.text, confidence: w.confidence })));
      console.log('\n--- Texto OCR (primeiros 200 chars) ---\n', String(extractedText || '').substring(0, 200));
    }
  } else if (file.mimeType.startsWith('image/')) {
    const result = await Tesseract.recognize(file.path, 'por', {
      logger: m => {
        if (m.status === 'recognizing text') console.log(`OCR: ${Math.round(m.progress * 100)}%`);
      }
    });
    extractedText = result.data.text;
    images.push(...(result.data.words?.map(w => ({ text: w.text, confidence: w.confidence })) || []));
  }

  return { extractedText, images };
}

async function persistExtractionRun({
  file,
  fileId,
  metadata,
  skipGemini,
  extractedText,
  startTime,
  confidenceForAll,
  isReprocess,
  useVision
}) {
  let parsedQuestions = [];
  let extractionAudit = null;

  if (useVision) {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY não configurada para extração via Vision');
    }

    console.log(`[Process] Usando extração Vision para ${file.originalName || file.path}`);

    let visionResult;
    if (file.mimeType === 'application/pdf') {
      visionResult = await extractQuestionsFromPdfVision(file.path, metadata, apiKey, fileId);
    } else if (file.mimeType.startsWith('image/')) {
      visionResult = await extractQuestionsFromImageVision(file.path, metadata, apiKey);
    } else {
      throw new Error(`Tipo de arquivo não suportado para Vision: ${file.mimeType}`);
    }

    parsedQuestions = (visionResult.questions || []).map((q, index) => ({
      id: `q_vision_${Date.now()}_${index}`,
      questao_idx: q.questao_idx || null,
      numero_questao: q.numero_questao || index + 1,
      disciplina: q.disciplina || metadata.disciplina || '',
      assunto: metadata.assunto || '',
      subassunto: metadata.subassunto || '',
      banca: metadata.banca || '',
      ano: metadata.ano || null,
      nivel: metadata.nivel || '',
      enunciado: (q.enunciado || '').substring(0, 4000),
      alternativas: normalizeAlternativesVision(q.alternatives || q.alternativas || {}),
      resposta_correta: normalizeAnswerLetterVision(q.resposta_correta || q.answer),
      resolucao: (q.resolucao || q.resolution || '').substring(0, 2000),
      imagens: [],
      imagemUrl: q.imagemUrl || null,
      pagina: q.pagina || null
    })).filter(q => q.enunciado && Object.keys(q.alternativas || {}).length >= 4);

    extractionAudit = {
      ...(visionResult.audit || {}),
      mode: 'gemini-vision'
    };

    console.log(`[Process] Vision extraiu ${parsedQuestions.length} questões`);
  } else {
    const parseResult = await resolveParsedQuestions(extractedText, metadata, { skipGemini });
    parsedQuestions = parseResult.questions || [];
    extractionAudit = parseResult.audit || null;
  }

  let allQuestions = getQuestions();
  if (isReprocess) {
    const removed = allQuestions.filter(q => q.fileId === file.id).length;
    allQuestions = allQuestions.filter(q => q.fileId !== file.id);
    const m = getMetrics();
    m.totalQuestions = Math.max(0, (m.totalQuestions || 0) - removed);
    m.lastUpdated = new Date().toISOString();
    saveMetrics(m);
  }

  const newQuestions = parsedQuestions.map(q => ({
    id: uuidv4(),
    fileId: file.id,
    ...q,
    confidence: confidenceForAll,
    status: 'pending',
    createdAt: new Date().toISOString()
  }));

  const validatedQuestions = newQuestions.map(q => ({
    ...q,
    validation: validateQuestion(q)
  }));

  saveQuestions([...allQuestions, ...validatedQuestions]);

  const processedAt = new Date().toISOString();
  await runWithFilesJsonLock(({ getFiles, saveFiles }) => {
    const files = getFiles();
    const fileIndex = files.findIndex(f => f.id === fileId);
    if (fileIndex === -1) return;
    const next = files.map((f, i) =>
      i === fileIndex
        ? {
            ...f,
            status: 'processed',
            processedAt,
            questionsCount: validatedQuestions.length,
            metadata: metadata || f.metadata,
            error: undefined
          }
        : f
    );
    saveFiles(next);
  });

  const metrics = getMetrics();
  metrics.totalQuestions = (metrics.totalQuestions || 0) + validatedQuestions.length;
  if (!isReprocess) {
    metrics.processedFiles = (metrics.processedFiles || 0) + 1;
  }
  metrics.lastUpdated = new Date().toISOString();
  saveMetrics(metrics);

  const processingTime = Date.now() - startTime;
  const validasCount = validatedQuestions.filter(q => q.validation?.valid).length;

  return {
    success: true,
    questions: validatedQuestions,
    processingTime,
    extractionAudit,
    stats: {
      extracted: validatedQuestions.length,
      totalQuestoes: validatedQuestions.length,
      validas: validasCount,
      time: processingTime,
      coverage: extractionAudit?.coverage ?? null,
      mode: extractionAudit?.mode || 'unknown',
      partial:
        (extractionAudit?.failedChunks || 0) > 0 ||
        (typeof extractionAudit?.coverage === 'number' && extractionAudit.coverage < 0.95)
    }
  };
}

function normalizeAlternativesVision(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return null;
  for (const k of ['A', 'B', 'C', 'D', 'E']) {
    const v = raw[k] ?? raw[k.toLowerCase()];
    if (v && typeof v === 'string') {
      out[k] = v.substring(0, 2000);
    }
  }
  const keys = Object.keys(out).filter(k => /^[A-E]$/.test(k));
  return keys.length >= 4 ? out : null;
}

function normalizeAnswerLetterVision(value) {
  if (!value) return 'A';
  const text = String(value).toUpperCase();
  const match = text.match(/\b([A-E])\b/);
  return match ? match[1] : 'A';
}

/** Remove questões antigas do arquivo e roda de novo PDF/OCR + Gemini (útil após 429 ou fallback regex). */
router.post('/:fileId/reprocess', async (req, res) => {
  const startTime = Date.now();
  const { fileId } = req.params;
  const skipGemini = req.body?.skipGemini === true;

  const lockResult = await runWithFilesJsonLock(({ getFiles, saveFiles }) => {
    const files = getFiles();
    const fileIndex = files.findIndex(f => f.id === fileId);
    if (fileIndex === -1) return { notFound: true };
    const f = files[fileIndex];
    if (!['processed', 'error'].includes(f.status)) {
      return { badStatus: f.status };
    }
    const mergedMeta = {
      disciplina: req.body?.metadata?.disciplina ?? f.metadata?.disciplina ?? '',
      assunto: req.body?.metadata?.assunto ?? f.metadata?.assunto ?? '',
      subassunto: req.body?.metadata?.subassunto ?? f.metadata?.subassunto ?? '',
      banca: req.body?.metadata?.banca ?? f.metadata?.banca ?? '',
      ano: req.body?.metadata?.ano ?? f.metadata?.ano ?? '',
      nivel: req.body?.metadata?.nivel ?? f.metadata?.nivel ?? ''
    };
    const next = files.map((row, i) =>
      i === fileIndex ? { ...row, status: 'processing', metadata: mergedMeta } : row
    );
    saveFiles(next);
    return { file: next[fileIndex], notFound: false };
  });

  if (lockResult.notFound) {
    console.warn('[Process Reprocess] Arquivo nao encontrado', { fileId });
    return res.status(404).json({ error: 'File not found' });
  }
  if (lockResult.badStatus !== undefined) {
    return res.status(400).json({
      error: `Reprocessar só é permitido para arquivos já processados ou com erro (status atual: ${lockResult.badStatus}).`
    });
  }

  const file = lockResult.file;
  
  // PRIORIDADE: Gemini Vision por padrão se API key estiver configurada
  const geminiKey = getGeminiApiKey();
  const forceVision = req.body?.useVision === true;
  const forceTesseract = req.body?.useTesseract === true;
  
  // Usa Vision por padrão se tiver API key, a menos que force Tesseract
  const useVision = forceTesseract ? false : (forceVision || !!geminiKey);
  
  console.log('[Process Reprocess] Inicio', { 
    fileId, 
    skipGemini, 
    useVision, 
    forceTesseract,
    geminiConfigured: !!geminiKey,
    geminiApiKeyMasked: getMaskedGeminiKey() 
  });

  try {
    let extractedText = '';
    if (!useVision) {
      const textResult = await extractTextFromFile(file);
      extractedText = textResult.extractedText;
    }
    const payload = await persistExtractionRun({
      file,
      fileId,
      metadata: file.metadata || {},
      skipGemini,
      extractedText,
      startTime,
      confidenceForAll: 0.95,
      isReprocess: true,
      useVision
    });
    res.json({ ...payload, reprocessed: true, fileId: file.id });
  } catch (error) {
    console.error('[Process Reprocess] Erro', { fileId, message: error?.message });
    await runWithFilesJsonLock(({ getFiles, saveFiles }) => {
      const files = getFiles();
      const fileIndex = files.findIndex(f => f.id === fileId);
      if (fileIndex === -1) return;
      const next = files.map((f, i) =>
        i === fileIndex ? { ...f, status: 'error', error: error.message } : f
      );
      saveFiles(next);
    });
    const metrics = getMetrics();
    metrics.failedFiles = (metrics.failedFiles || 0) + 1;
    metrics.lastUpdated = new Date().toISOString();
    saveMetrics(metrics);
    res.status(500).json({ error: error.message });
  }
});

router.post('/:fileId', async (req, res) => {
  const startTime = Date.now();
  const { fileId } = req.params;
  const { metadata } = req.body;

  const file = await runWithFilesJsonLock(({ getFiles, saveFiles }) => {
    const files = getFiles();
    const fileIndex = files.findIndex(f => f.id === fileId);
    if (fileIndex === -1) return null;
    const next = files.map((f, i) =>
      i === fileIndex ? { ...f, status: 'processing', metadata } : f
    );
    saveFiles(next);
    return { ...next[fileIndex] };
  });

  if (!file) {
    console.warn('[Process Route] Arquivo nao encontrado em files.json', { fileId });
    return res.status(404).json({ error: 'File not found' });
  }

  // PRIORIDADE: Gemini Vision por padrão se API key estiver configurada
  const geminiKey = getGeminiApiKey();
  const forceVision = req.body?.useVision === true;
  const forceTesseract = req.body?.useTesseract === true;
  
  // Usa Vision por padrão se tiver API key, a menos que force Tesseract
  const useVision = forceTesseract ? false : (forceVision || !!geminiKey);
  
  console.log('[Process Route] Inicio processamento', {
    fileId,
    skipGemini: req.body?.skipGemini === true,
    useVision,
    forceTesseract,
    geminiConfigured: !!geminiKey,
    geminiApiKeyMasked: getMaskedGeminiKey()
  });

  try {
    let extractedText = '';
    if (!useVision) {
      const textResult = await extractTextFromFile(file);
      extractedText = textResult.extractedText;
    }
    const payload = await persistExtractionRun({
      file,
      fileId,
      metadata,
      skipGemini: req.body?.skipGemini === true,
      extractedText,
      startTime,
      confidenceForAll: useVision ? 0.95 : (extractedText ? 0.9 : 0.7),
      isReprocess: false,
      useVision
    });
    res.json(payload);
  } catch (error) {
    console.error('================ PROCESS ROUTE ERROR (500) ================');
    console.error('[Process Route] Falha fatal na extração', {
      fileId,
      message: error?.message,
      name: error?.name,
      stack: error?.stack
    });
    console.error('===========================================================');
    await runWithFilesJsonLock(({ getFiles, saveFiles }) => {
      const files = getFiles();
      const fileIndex = files.findIndex(f => f.id === fileId);
      if (fileIndex === -1) return;
      const next = files.map((f, i) =>
        i === fileIndex ? { ...f, status: 'error', error: error.message } : f
      );
      saveFiles(next);
    });

    const metrics = getMetrics();
    metrics.failedFiles = (metrics.failedFiles || 0) + 1;
    metrics.lastUpdated = new Date().toISOString();
    saveMetrics(metrics);

    res.status(500).json({ error: error.message });
  }
});

router.get('/:fileId/progress', (req, res) => {
  const { fileId } = req.params;
  const progressFile = path.join(__dirname, `../../data/progress_${fileId}.json`);

  if (fs.existsSync(progressFile)) {
    const progress = JSON.parse(fs.readFileSync(progressFile, 'utf8'));
    res.json(progress);
  } else {
    res.json({ fileId, status: 'not_found' });
  }
});

router.post('/:fileId/ocr', async (req, res) => {
  const startTime = Date.now();
  const { fileId } = req.params;

  const file = await runWithFilesJsonLock(({ getFiles, saveFiles }) => {
    const files = getFiles();
    const fileIndex = files.findIndex(f => f.id === fileId);
    if (fileIndex === -1) return null;
    const next = files.map((f, i) => (i === fileIndex ? { ...f, status: 'processing' } : f));
    saveFiles(next);
    return { ...next[fileIndex] };
  });

  if (!file) {
    console.warn('[Process OCR Route] Arquivo nao encontrado em files.json', { fileId });
    return res.status(404).json({ error: 'File not found' });
  }

  console.log('[Process OCR Route] Inicio OCR', {
    fileId,
    geminiApiKeyMasked: getMaskedGeminiKey()
  });

  try {
    const result = await Tesseract.recognize(file.path, 'por', {
      logger: m => console.log(`OCR Progress: ${Math.round(m.progress * 100)}%`)
    });

    const extractedText = result.data.text;
    const ocrConf =
      typeof result.data.confidence === 'number' ? result.data.confidence / 100 : 0.75;
    const payload = await persistExtractionRun({
      file,
      fileId,
      metadata: file.metadata || {},
      skipGemini: req.body?.skipGemini === true,
      extractedText,
      startTime,
      confidenceForAll: ocrConf,
      isReprocess: false
    });
    res.json(payload);
  } catch (error) {
    console.error('================ PROCESS OCR ROUTE ERROR (500) ================');
    console.error('[Process OCR Route] Falha fatal na extração', {
      fileId,
      message: error?.message,
      name: error?.name,
      stack: error?.stack
    });
    console.error('===============================================================');
    await runWithFilesJsonLock(({ getFiles, saveFiles }) => {
      const files = getFiles();
      const fileIndex = files.findIndex(f => f.id === fileId);
      if (fileIndex === -1) return;
      const next = files.map((f, i) =>
        i === fileIndex ? { ...f, status: 'error', error: error.message } : f
      );
      saveFiles(next);
    });
    res.status(500).json({ error: error.message });
  }
});

export default router;
