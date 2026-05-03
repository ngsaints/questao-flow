import { GoogleGenerativeAI } from '@google/generative-ai';
import { shortAlternativeContentIsPlausible } from './alternativeValidation.js';

const MAX_INPUT_CHARS = 120_000;

function normalizeNewLines(text) {
  return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Remove blocos repetidos de PDF personalizado (marca d'água por página).
 * pdfjs costuma juntar cada página em uma linha longa, então a deduplicação
 * por linha exata em removeRepeatedHeaderFooterLines não alcança estes casos.
 */
function stripPersonalizedPdfWatermarks(text) {
  let s = String(text || '');
  // Ex.: "PROVAS DA EFOMM 2009 – 2010 93 Este PDF foi gerado para: Nome, de CPF: ..., com o email: x@y.br"
  const reEfommBlock =
    /PROVAS DA EFOMM\s+\d{4}\s*[\u2013\u2014-]\s*\d{4}\s+\d{1,3}\s+Este PDF foi gerado para:\s*[^,]+,\s*de\s*CPF:\s*[\d.\s-]+\s*,\s*com\s*o\s*email:\s*\S+\s*/gi;
  s = s.replace(reEfommBlock, ' ');
  // Outros PDFs com a mesma frase de rastreio (sem cabeçalho EFOMM)
  const reGenericFooter =
    /\bEste PDF foi gerado para:\s*[^,]+,\s*de\s*CPF:\s*[\d.\s-]+\s*,\s*com\s*o\s*email:\s*\S+\s*/gi;
  s = s.replace(reGenericFooter, ' ');
  return s.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function normalizeSpacingInsideLine(line) {
  return line
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function looksLikeHeaderOrFooter(line) {
  if (!line) return false;
  if (/^p[aá]gina\s*\d+/i.test(line)) return true;
  if (/^(concurso p[úu]blico|edital|c[aâ]mara municipal)/i.test(line)) return true;
  if (/cargo[:\s]/i.test(line) && line.length < 120) return true;
  return false;
}

function removeRepeatedHeaderFooterLines(lines) {
  const freq = new Map();
  const digitOnlyFreq = new Map();
  for (const raw of lines) {
    const line = normalizeSpacingInsideLine(raw);
    if (!line) continue;
    freq.set(line, (freq.get(line) || 0) + 1);
    if (/^\d{1,3}$/.test(line)) {
      digitOnlyFreq.set(line, (digitOnlyFreq.get(line) || 0) + 1);
    }
  }

  return lines.filter(raw => {
    const line = normalizeSpacingInsideLine(raw);
    if (!line) return false;
    if (/^\d{1,3}$/.test(line) && (digitOnlyFreq.get(line) || 0) >= 3) {
      return false;
    }
    if (looksLikeHeaderOrFooter(line)) return false;

    const repeated = (freq.get(line) || 0) >= 3;
    const maybeHeaderStyle =
      line.length <= 140 &&
      /[A-ZÀ-Ú]{3,}/.test(line) &&
      !/[?.!]/.test(line);

    if (repeated && maybeHeaderStyle) return false;
    return true;
  });
}

function mergeBrokenLines(lines) {
  const merged = [];

  for (const raw of lines) {
    const line = normalizeSpacingInsideLine(raw);
    if (!line) continue;

    const prev = merged[merged.length - 1];
    if (!prev) {
      merged.push(line);
      continue;
    }

    const prevEndsHard =
      /[.!?:;)]$/.test(prev) ||
      /^===\s*PAGE\s+\d+\s*===/i.test(line) ||
      /^[A-E][.)]\s/.test(line) ||
      /^QUEST[ÃA]O\s*\d+/i.test(line) ||
      /^\d{1,3}[.)]\s/.test(line);

    if (prevEndsHard) {
      merged.push(line);
    } else {
      merged[merged.length - 1] = `${prev} ${line}`;
    }
  }

  return merged;
}

export function preprocessExtractedText(rawText) {
  const normalized = normalizeNewLines(rawText);
  const normalizedTrimmed = normalized.trim();
  const stripped = stripPersonalizedPdfWatermarks(normalized);
  const minKept = Math.max(80, Math.floor(normalizedTrimmed.length * 0.02));
  const baseForLines = stripped.length >= minKept ? stripped : normalizedTrimmed;
  const lines = baseForLines.split('\n');
  const filtered = removeRepeatedHeaderFooterLines(lines);
  const merged = mergeBrokenLines(filtered);
  let cleaned = merged.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  // Proteção contra limpeza agressiva: nunca devolve vazio se havia texto bruto.
  if (!cleaned && normalizedTrimmed) {
    cleaned = normalizedTrimmed;
  }

  if (cleaned.length <= MAX_INPUT_CHARS) return cleaned;
  return `${cleaned.slice(0, MAX_INPUT_CHARS)}\n\n[... texto truncado (${cleaned.length} caracteres no total) ...]`;
}

function normalizeDisciplineKey(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function parseGabaritoNumberLetterPairs(chunk) {
  const map = new Map();
  const re = /(\d{1,3})\s*[-:.)]?\s*(A|B|C|D|E|ANULADA)/gi;
  let match;
  while ((match = re.exec(chunk)) !== null) {
    const n = Number(match[1]);
    const letter = String(match[2]).toUpperCase();
    if (Number.isInteger(n) && n > 0 && n <= 500) map.set(n, letter);
  }
  return map;
}

/** Primeiras linhas do bloco após a palavra GABARITO — tenta achar nome da disciplina. */
function extractDisciplineFromGabaritoSegment(segment) {
  const head = segment.slice(0, 500);
  const lines = head.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  let rest = lines[0].replace(/^\s*GABARITO(?:\s+FINAL)?\s*/i, '').trim();
  if (!rest && lines.length > 1) rest = lines[1].trim();
  rest = rest.replace(/^(?:da|de|do|dos|das)\s+(?:prova\s+)?(?:de\s+)?/i, '').trim();
  const cut = rest.search(/\(?\d{1,3}\)?\s*[-:.)]\s*[A-E]\b/i);
  const name = (cut === -1 ? rest : rest.slice(0, cut)).replace(/[:\-–—.\s]+$/g, '').trim();
  if (name.length < 3 || name.length > 90) return '';
  if (/^\d/.test(name)) return '';
  if (/^FINAL$/i.test(name)) return '';
  return name;
}

function resolveGabaritoMapForDiscipline(byDiscipline, discKey) {
  if (!byDiscipline?.size || !discKey) return null;
  const k0 = normalizeDisciplineKey(discKey);
  if (byDiscipline.has(k0)) return byDiscipline.get(k0);
  for (const [k, m] of byDiscipline) {
    if (k.includes(k0) || k0.includes(k)) return m;
  }
  return null;
}

/**
 * Extrai gabarito: (1) mapa global após "GABARITO FINAL" se existir;
 * (2) mapas por disciplina a partir de cada ocorrência de "GABARITO" com rótulo (ex.: MATEMÁTICA, INGLÊS).
 */
function extractAnswerKeyData(text) {
  const normalized = normalizeNewLines(text);
  const byDiscipline = new Map();
  let fallbackMap = new Map();

  const upper = normalized.toUpperCase();
  const finalIdx = upper.indexOf('GABARITO FINAL');
  if (finalIdx !== -1) {
    fallbackMap = parseGabaritoNumberLetterPairs(normalized.slice(finalIdx));
  }

  const markerRe = /\bGABARITO\b/gi;
  const indices = [];
  let mx;
  while ((mx = markerRe.exec(normalized)) !== null) indices.push(mx.index);

  for (let i = 0; i < indices.length; i += 1) {
    const start = indices[i];
    const end = i + 1 < indices.length ? indices[i + 1] : normalized.length;
    const segment = normalized.slice(start, end);
    const disc = extractDisciplineFromGabaritoSegment(segment);
    const map = parseGabaritoNumberLetterPairs(segment);
    if (!map.size) continue;
    const dk = normalizeDisciplineKey(disc);
    if (!dk) continue;
    const prev = byDiscipline.get(dk) || new Map();
    for (const [n, L] of map) prev.set(n, L);
    byDiscipline.set(dk, prev);
  }

  return { fallbackMap, byDiscipline };
}

function findFirstJsonArray(text) {
  const start = text.indexOf('[');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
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
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

function parseGeminiJsonSafely(rawResponse) {
  const raw = String(rawResponse || '').trim();
  if (!raw) throw new Error('Resposta vazia do Gemini');

  try {
    return JSON.parse(raw);
  } catch {
    // continue
  }

  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence?.[1]) {
    try {
      return JSON.parse(fence[1].trim());
    } catch {
      // continue
    }
  }

  const arrText = findFirstJsonArray(raw);
  if (arrText) {
    try {
      return JSON.parse(arrText);
    } catch {
      // continue
    }
  }

  throw new Error('Resposta do Gemini não pôde ser parseada como JSON');
}

function normalizeAlternativeText(value) {
  if (value == null) return '';
  return String(value)
    .replace(/\s*\(\s*$/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim()
    .substring(0, 2000);
}

function normalizeAlternatives(raw) {
  const out = {};
  if (Array.isArray(raw) && raw.length >= 4) {
    const labels = ['A', 'B', 'C', 'D', 'E'];
    const pseudo = {};
    for (let i = 0; i < labels.length && i < raw.length; i += 1) {
      if (raw[i] != null && raw[i] !== '') pseudo[labels[i]] = raw[i];
    }
    raw = pseudo;
  }
  if (!raw || typeof raw !== 'object') return null;
  for (const k of ['A', 'B', 'C', 'D', 'E']) {
    const v = raw[k] ?? raw[k.toLowerCase()];
    const text = normalizeAlternativeText(v);
    if (text.length > 0) out[k] = text;
  }
  const keys = Object.keys(out).filter(k => /^[A-E]$/.test(k));
  return keys.length >= 4 ? out : null;
}

function extractQuestionNumber(rawQuestion, fallbackIndex) {
  const explicit = Number(
    rawQuestion?.numero ?? rawQuestion?.numero_questao ?? rawQuestion?.question_number
  );
  if (Number.isInteger(explicit) && explicit > 0) return explicit;
  const idBased = Number(rawQuestion?.id);
  if (Number.isInteger(idBased) && idBased > 0) return idBased;

  const en = String(rawQuestion?.enunciado || rawQuestion?.text || '');
  const m = en.match(/(?:QUEST[ÃA]O\s*|^)\s*(\d{1,3})\b/i);
  if (m) return Number(m[1]);
  return fallbackIndex + 1;
}

function normalizeAnswerLetter(value, alternatives, fallbackLetter = 'A') {
  if (value == null || String(value).trim().toLowerCase() === 'null') {
    if (alternatives[fallbackLetter]) return fallbackLetter;
    const keys = Object.keys(alternatives || {})
      .filter(k => /^[A-E]$/.test(k))
      .sort();
    return keys[0] || 'A';
  }
  const text = String(value || '').toUpperCase();
  const direct = text.match(/\b([A-E])\b/);
  let letter = direct ? direct[1] : null;
  if (!letter && alternatives[fallbackLetter]) letter = fallbackLetter;
  if (!letter || !alternatives[letter]) {
    letter = Object.keys(alternatives).sort()[0] || 'A';
  }
  return letter;
}

function isQuestionStructurallyUsable(q) {
  const en = String(q.enunciado || '').trim();
  if (en.length < 8) return false;
  const keys = Object.keys(q.alternativas || {}).filter(k => /^[A-E]$/.test(k));
  if (keys.length < 4) return false;
  return keys.every(k => {
    const t = String(q.alternativas[k] || '').trim();
    return t.length >= 2 || shortAlternativeContentIsPlausible(t);
  });
}

export function buildGeminiPromptFromDoc(cleanedText) {
  return `Você é um extrator de dados hiper-preciso. A sua tarefa é ler o texto de uma prova e converter TODAS as questões para um array JSON.

REGRAS CRÍTICAS DE EXTRAÇÃO (Obrigatório):
1. O documento contém múltiplas questões. VOCÊ NÃO PODE PULAR NENHUMA. Extraia da primeira à última.
2. Os padrões de início de questão variam imenso: podem ser "1.", "3)", "Q5.", "Questão 4", etc. Fique atento a qualquer número seguido de texto!
3. Os padrões de alternativas também variam: podem ser maiúsculas (A, B, C, D, E) ou minúsculas (a, b, c, d, e).
4. Preserve o texto das questões e alternativas exatamente como foi extraído. NÃO TENTE reescrever, formatar ou traduzir fórmulas matemáticas para LaTeX. Copie como está.
5. A Questão 1 geralmente encontra-se grudada no cabeçalho (Data, Nome, Turma). Ignore os dados do cabeçalho, mas NUNCA IGNORE o texto da Questão 1.
6. Identifique a tabela ou secção de "GABARITO" no final do texto (ou no contexto global fornecido) e preencha a chave "resposta_correta" de cada questão. Se não houver gabarito, crie uma "resolucao" didática.
7. Retorne APENAS um JSON válido (sem markdown, sem texto antes ou depois do JSON).
8. O campo "alternativas" tem de ser SEMPRE um objeto JSON com as chaves exatamente "A", "B", "C", "D", "E" e valores em string. NUNCA use um array para alternativas.
9. Se a prova tiver várias disciplinas em secções distintas, inclua em cada questão "disciplina" (string) e "numero_questao" (número inteiro) como no PDF.

O JSON DEVE SEGUIR ESTRITAMENTE ESTE ESQUEMA DE CHAVES E TIPOS:
{
  "questions": [
    {
      "id": "1",
      "numero_questao": 1,
      "disciplina": "Opcional; nome da secção no PDF se houver várias matérias",
      "enunciado": "Texto completo da questão aqui...",
      "alternativas": {
        "A": "Texto da alternativa A",
        "B": "Texto da alternativa B",
        "C": "Texto da alternativa C",
        "D": "Texto da alternativa D",
        "E": "Texto da alternativa E"
      },
      "resposta_correta": "A",
      "resolucao": "Explicação didática ou string vazia"
    }
  ]
}

Use "resposta_correta" com uma única letra maiúscula A–E quando souber o gabarito; use null (JSON null, sem aspas) apenas quando não houver como inferir.

TEXTO DA PROVA:
${cleanedText}
`;
}

const GEMINI_JSON_GENERATION_CONFIG = {
  responseMimeType: 'application/json',
  temperature: 0.1
};
const GEMINI_CHUNK_SIZE = 15_000;
const MIN_BLOCK_TEXT_CHARS = 300;

const DISCIPLINE_HEADING_PATTERNS = [
  /^(MATEM[ÁA]TICA)$/i,
  /^(F[ÍI]SICA)$/i,
  /^(QU[ÍI]MICA)$/i,
  /^(BIOLOGIA)$/i,
  /^(PORTUGU[ÊE]S|L[ÍI]NGUA PORTUGUESA)$/i,
  /^(INGL[ÊE]S)$/i,
  /^(HIST[ÓO]RIA)$/i,
  /^(GEOGRAFIA)$/i
];

/** 404 da API quando o nome do modelo não existe para v1beta / generateContent. */
function isGeminiModelNotFound404(err) {
  if (!err) return false;
  if (err.status === 404) return true;
  const msg = String(err.message || '');
  return /404/.test(msg) && /not found|is not found/i.test(msg);
}

function parseRetryDelayMsFromGeminiError(err) {
  const msg = String(err?.message || '');
  const quoted = msg.match(/"retryDelay"\s*:\s*"([^"]+)"/);
  if (quoted) {
    const raw = quoted[1].trim();
    const n = parseFloat(raw.replace(/s$/i, ''));
    if (Number.isFinite(n)) return Math.ceil(/ms$/i.test(raw) ? n : n * 1000);
  }
  const loose = msg.match(/Please retry in ([\d.]+)\s*s/i);
  if (loose) {
    const n = parseFloat(loose[1]);
    if (Number.isFinite(n)) return Math.ceil(n * 1000);
  }
  return null;
}

/**
 * Tenta generateContent em cadeia. 404 (modelo inexistente), 429 e 503 tentam o próximo
 * modelo — cotas do free tier são por modelo, então flash-lite pode responder quando flash estourou.
 */
async function generateContentWithModelFallback(genAI, prompt) {
  const modelNames = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  const errors = [];

  for (let i = 0; i < modelNames.length; i += 1) {
    const modelName = modelNames[i];
    const model = genAI.getGenerativeModel({ model: modelName });
    try {
      console.log(`[Gemini] Tentando modelo: ${modelName}`);
      const result = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: GEMINI_JSON_GENERATION_CONFIG
      });
      console.log(`[Gemini] Sucesso com modelo: ${modelName}`);
      return result;
    } catch (err) {
      console.error(`[Gemini] Falha com modelo ${modelName}`, {
        message: err?.message,
        status: err?.status,
        statusText: err?.statusText
      });
      errors.push({ model: modelName, message: err?.message, status: err?.status });

      const status = Number(err?.status);
      const is404 = isGeminiModelNotFound404(err);
      const isRateOrOverload = status === 429 || status === 503;
      const hasNext = i < modelNames.length - 1;
      if (hasNext && (is404 || isRateOrOverload)) {
        console.warn(
          `[Gemini] ${status || 'erro'} em ${modelName}; tentando próximo modelo${isRateOrOverload ? ' (cota/sobrecarga)' : ' (404)'}...`
        );
        continue;
      }
      console.error('[Gemini] Erro bruto na chamada model.generateContent (sem mais fallbacks de modelo)', {
        message: err?.message,
        name: err?.name,
        stack: err?.stack,
        status: err?.status,
        statusText: err?.statusText,
        code: err?.code,
        details: err?.details,
        response: err?.response,
        attemptedModels: errors
      });
      throw err;
    }
  }
}

function splitTextIntoChunks(text, chunkSize = GEMINI_CHUNK_SIZE) {
  const source = String(text || '').trim();
  if (!source) return [];

  const chunks = [];
  let cursor = 0;

  while (cursor < source.length) {
    if (source.length - cursor <= chunkSize) {
      chunks.push(source.slice(cursor).trim());
      break;
    }

    const idealEnd = cursor + chunkSize;
    const windowStart = Math.max(cursor, idealEnd - 3000);
    const candidate = source.lastIndexOf('\n\n', idealEnd);
    const splitAt = candidate >= windowStart ? candidate : idealEnd;

    chunks.push(source.slice(cursor, splitAt).trim());
    cursor = splitAt;
    while (source[cursor] === '\n') cursor += 1;
  }

  return chunks.filter(Boolean);
}

function isRetryableChunkError(err) {
  const status = Number(err?.status);
  if (status === 429 || status === 503) return true;
  const msg = String(err?.message || '');
  return /(429|503)/.test(msg) && /(unavailable|rate|quota|temporar|busy)/i.test(msg);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function detectDisciplineHeading(line) {
  const normalized = String(line || '').trim();
  if (!normalized || normalized.length > 60) return null;
  for (const pattern of DISCIPLINE_HEADING_PATTERNS) {
    const cleaned = normalized.replace(/\s+\d{1,3}$/, '').trim();
    const m = cleaned.match(pattern);
    if (m) return m[1];
  }
  return null;
}

function detectYearLabel(text) {
  const m = String(text || '').match(/PROVAS DA EFOMM\s+(\d{4}\s*[–—-]\s*\d{4})/i);
  return m ? m[1].replace(/\s+/g, '') : null;
}

function buildDocumentBlocks(cleanedText, metadata = {}) {
  const normalized = normalizeNewLines(cleanedText);
  const pageParts = normalized.split(/\n\s*===\s*PAGE\s+\d+\s*===\s*\n/i).filter(Boolean);
  if (pageParts.length > 1) {
    const pageBlocks = [];
    let lastDisc = metadata.disciplina || '';
    let lastYear = '';
    for (const pageTextRaw of pageParts) {
      const pageText = pageTextRaw.trim();
      if (!pageText) continue;
      const pageLines = pageText.split('\n').map(s => s.trim()).filter(Boolean);
      const discLine = pageLines.find(l => detectDisciplineHeading(l));
      const disc = discLine ? detectDisciplineHeading(discLine) : lastDisc;
      const yr = detectYearLabel(pageText) || lastYear;
      if (disc) lastDisc = disc;
      if (yr) lastYear = yr;
      pageBlocks.push({
        disciplina: disc || metadata.disciplina || '',
        yearLabel: yr || '',
        text: pageText
      });
    }
    if (pageBlocks.length > 0) return pageBlocks;
  }

  const lines = normalized.split('\n');
  const blocks = [];
  let current = {
    disciplina: metadata.disciplina || '',
    yearLabel: '',
    lines: []
  };

  const flush = () => {
    const text = current.lines.join('\n').trim();
    if (text.length >= MIN_BLOCK_TEXT_CHARS) {
      blocks.push({
        disciplina: current.disciplina || metadata.disciplina || '',
        yearLabel: current.yearLabel || '',
        text
      });
    }
  };

  for (const rawLine of lines) {
    const line = String(rawLine || '').trim();
    if (!line) {
      current.lines.push('');
      continue;
    }

    const year = detectYearLabel(line);
    if (year) current.yearLabel = year;

    const disc = detectDisciplineHeading(line);
    if (disc) {
      flush();
      current = {
        disciplina: disc,
        yearLabel: current.yearLabel || '',
        lines: []
      };
      continue;
    }

    current.lines.push(line);
  }

  flush();
  if (blocks.length === 0) {
    return [{
      disciplina: metadata.disciplina || '',
      yearLabel: detectYearLabel(cleanedText) || '',
      text: cleanedText
    }];
  }
  return blocks;
}

function collectUniqueQuestionMarkers(text) {
  const normalized = normalizeNewLines(text);
  return new Set(
    [
    ...normalized.matchAll(/(?:^|\n)\s*(?:QUEST[ÃA]O\s*)?(\d{1,3})\s*[).:-]/gim)
  ]
    .map(m => Number(m[1]))
      .filter(n => Number.isInteger(n) && n > 0 && n <= 500)
  );
}

function extractFirstYearFromLabel(yearLabel) {
  const m = String(yearLabel || '').match(/(\d{4})\s*[–—-]\s*(\d{4})/);
  if (!m) return null;
  const year = Number(m[1]);
  return Number.isFinite(year) ? year : null;
}

function dedupeQuestions(questions) {
  const byKey = new Map();
  let removed = 0;

  for (const q of questions) {
    const disc = normalizeDisciplineKey(q?.disciplina || q?.__block_disciplina || '');
    const year = String(q?.__block_year || '');
    const numero = Number(q?.numero_questao) || 0;
    const en = String(q?.enunciado || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .toUpperCase()
      .slice(0, 180);
    const key = `${year}|${disc}|${numero}`;
    const prev = byKey.get(key);
    if (prev) {
      const prevScore = String(prev.enunciado || '').length + Object.keys(prev.alternativas || {}).length * 100;
      const nextScore = String(q.enunciado || '').length + Object.keys(q.alternativas || {}).length * 100;
      if (nextScore > prevScore) {
        byKey.set(key, q);
      }
      removed += 1;
      continue;
    }
    byKey.set(key, { ...q, __dedupe_sig: en });
  }

  return { questions: [...byKey.values()], removed };
}

export async function parseQuestionsWithGeminiDetailed(rawText, metadata = {}) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY não configurada');

  const cleanedText = preprocessExtractedText(rawText);
  const genAI = new GoogleGenerativeAI(apiKey);
  const answerKeyData = extractAnswerKeyData(cleanedText);
  const blocks = buildDocumentBlocks(cleanedText, metadata);
  const chunksByBlock = blocks.map(block => ({
    ...block,
    chunks: splitTextIntoChunks(block.text, GEMINI_CHUNK_SIZE)
  }));
  const totalChunks = chunksByBlock.reduce((n, b) => n + b.chunks.length, 0);
  if (totalChunks === 0) {
    throw new Error('Texto limpo vazio para envio ao Gemini');
  }

  console.log('[Gemini] Iniciando processamento em blocos/chunks', {
    totalBlocks: blocks.length,
    totalChunks,
    chunkSize: GEMINI_CHUNK_SIZE,
    totalChars: cleanedText.length
  });

  /** Trecho final do documento (onde costuma estar o gabarito) — repete em cada chunk para contexto global. */
  const gabaritoContext = cleanedText.slice(-4000);

  const partialQuestionsRaw = [];
  const chunkErrors = [];
  const failedChunkQueue = [];
  let chunkCursor = 0;

  for (const [blockIndex, block] of chunksByBlock.entries()) {
    for (const [index, chunk] of block.chunks.entries()) {
      chunkCursor += 1;
      const chunkNumber = chunkCursor;
      try {
        let parsedQuestoes = null;
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          try {
            const blockHeader = [
              `BLOCO DISCIPLINA: ${block.disciplina || '[não identificado]'}`,
              block.yearLabel ? `BLOCO ANO: ${block.yearLabel}` : ''
            ].filter(Boolean).join('\n');
            const promptBody = `${blockHeader}\n\n${chunk}\n\n--- POSSÍVEL GABARITO DO DOCUMENTO ---\n${gabaritoContext}`;
            console.log(`[Gemini][Block ${blockIndex + 1}/${blocks.length}][Chunk ${index + 1}/${block.chunks.length}] Enviando chunk`, {
              globalChunk: `${chunkNumber}/${totalChunks}`,
              charsChunk: chunk.length,
              charsGabaritoContext: gabaritoContext.length,
              charsPromptTotal: promptBody.length,
              disciplinaBloco: block.disciplina || '',
              tentativa: attempt
            });
            const prompt = buildGeminiPromptFromDoc(promptBody);
            const result = await generateContentWithModelFallback(genAI, prompt);
            const rawGeminiText = result?.response?.text?.() || '';

            let parsed;
            try {
              parsed = parseGeminiJsonSafely(rawGeminiText);
            } catch (err) {
              console.error(`================ GEMINI RAW RESPONSE (JSON PARSE ERROR CHUNK ${chunkNumber}) ================`);
              console.error(rawGeminiText);
              console.error('===============================================================================================');
              throw new Error(`Falha ao interpretar JSON do Gemini no chunk ${chunkNumber}: ${err.message}`);
            }

            parsedQuestoes = Array.isArray(parsed)
              ? parsed
              : Array.isArray(parsed?.questions)
                ? parsed.questions
                : Array.isArray(parsed?.questoes)
                  ? parsed.questoes
                  : [];
            break;
          } catch (attemptErr) {
            const canRetry = attempt === 1 && isRetryableChunkError(attemptErr);
            if (canRetry) {
              const parsed = parseRetryDelayMsFromGeminiError(attemptErr);
              const waitMs = Math.min(120_000, Math.max(5000, parsed || 8000));
              console.warn(
                `[Gemini][Chunk ${chunkNumber}/${totalChunks}] Erro ${attemptErr?.status || 'desconhecido'}; retry em ${Math.round(waitMs / 1000)}s`
              );
              await sleep(waitMs);
              continue;
            }
            throw attemptErr;
          }
        }

        parsedQuestoes = parsedQuestoes || [];
        console.log(`[Gemini][Chunk ${chunkNumber}/${totalChunks}] Parse concluido`, {
          totalQuestoesChunk: parsedQuestoes.length,
          disciplinaBloco: block.disciplina || ''
        });
        const withBlockMeta = parsedQuestoes.map(q => ({
          ...q,
          __block_disciplina: block.disciplina || '',
          __block_year: block.yearLabel || ''
        }));
        partialQuestionsRaw.push(...withBlockMeta);
      } catch (err) {
        const chunkErr = {
          chunk: chunkNumber,
          block: blockIndex + 1,
          disciplina: block.disciplina || '',
          message: err?.message || 'Erro desconhecido no chunk'
        };
        chunkErrors.push(chunkErr);
        failedChunkQueue.push({
          ...chunkErr,
          chunkText: chunk,
          blockDisciplina: block.disciplina || '',
          blockYear: block.yearLabel || ''
        });
        console.error(`[Gemini][Chunk ${chunkNumber}/${totalChunks}] Falhou, continuando com próximos chunks`, chunkErr);
      }

      if (chunkNumber < totalChunks) {
        console.log('[Gemini] Delay de seguranca entre chunks (15s) para reduzir 429/cota...');
        await sleep(15000);
      }
    }
  }

  if (failedChunkQueue.length > 0) {
    console.warn('[Gemini] Reprocessamento de chunks falhos (segunda passada)', {
      total: failedChunkQueue.length
    });

    for (const failed of failedChunkQueue) {
      const waitMs = 25_000;
      await sleep(waitMs);
      try {
        const blockHeader = [
          `BLOCO DISCIPLINA: ${failed.blockDisciplina || '[não identificado]'}`,
          failed.blockYear ? `BLOCO ANO: ${failed.blockYear}` : ''
        ].filter(Boolean).join('\n');
        const promptBody = `${blockHeader}\n\n${failed.chunkText}\n\n--- POSSÍVEL GABARITO DO DOCUMENTO ---\n${gabaritoContext}`;
        const prompt = buildGeminiPromptFromDoc(promptBody);
        const result = await generateContentWithModelFallback(genAI, prompt);
        const rawGeminiText = result?.response?.text?.() || '';
        const parsed = parseGeminiJsonSafely(rawGeminiText);
        const parsedQuestoes = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.questions)
            ? parsed.questions
            : Array.isArray(parsed?.questoes)
              ? parsed.questoes
              : [];
        partialQuestionsRaw.push(...parsedQuestoes.map((q) => ({
          ...q,
          __block_disciplina: failed.blockDisciplina,
          __block_year: failed.blockYear
        })));
        const idx = chunkErrors.findIndex(e => e.chunk === failed.chunk);
        if (idx >= 0) chunkErrors.splice(idx, 1);
      } catch (retryErr) {
        console.warn(`[Gemini] Segunda passada ainda falhou para chunk #${failed.chunk}`, {
          message: retryErr?.message || 'erro desconhecido'
        });
      }
    }
  }

  if (partialQuestionsRaw.length === 0) {
    throw new Error(
      `Falha ao processar todos os chunks no Gemini. Total chunks: ${totalChunks}. Erros: ${chunkErrors.map(e => `#${e.chunk}: ${e.message}`).join(' | ')}`
    );
  }

  if (chunkErrors.length > 0) {
    console.warn('[Gemini] Processamento parcial: alguns chunks falharam', {
      totalChunks,
      failedChunks: chunkErrors.length,
      errors: chunkErrors
    });
  }

  const ano = metadata.ano != null && metadata.ano !== '' ? Number(metadata.ano) : null;

  const mapped = partialQuestionsRaw
    .map((q, index) => {
      const alternativas = normalizeAlternatives(
        q?.alternativas || q?.alternatives || q?.options
      );
      if (!alternativas) return null;

      const numero = extractQuestionNumber(q, index);
      const discResolved = String(
        q?.disciplina || q?.discipline || q?.materia || q?.__block_disciplina || metadata.disciplina || ''
      ).trim();
      const perMap = resolveGabaritoMapForDiscipline(answerKeyData.byDiscipline, discResolved);
      const gabarito = perMap?.get(numero) ?? answerKeyData.fallbackMap.get(numero);
      const fallbackLetter = gabarito && gabarito !== 'ANULADA' ? gabarito : 'A';
      const respostaBase =
        gabarito && gabarito !== 'ANULADA'
          ? gabarito
          : q?.resposta_correta ?? q?.answer;
      const resposta = normalizeAnswerLetter(respostaBase, alternativas, fallbackLetter);

      const enunciado = String(q?.enunciado || q?.text || q?.question_text || '')
        .trim()
        .replace(/\n{3,}/g, '\n\n');
      if (enunciado.length < 8) return null;

      const resolucaoRaw = q?.resolucao;
      const resolucao =
        resolucaoRaw == null || String(resolucaoRaw).toLowerCase() === 'null'
          ? ''
          : String(resolucaoRaw).trim().substring(0, 2000);

      return {
        id: `q_gemini_${Date.now()}_${index}`,
        disciplina: discResolved || metadata.disciplina || '',
        assunto: metadata.assunto || '',
        subassunto: metadata.subassunto || '',
        banca: metadata.banca || '',
        ano: Number.isFinite(ano) ? ano : null,
        nivel: metadata.nivel || '',
        enunciado: enunciado.substring(0, 4000),
        alternativas,
        resposta_correta: resposta,
        resolucao,
        imagens: [],
        numero_questao: numero,
        __block_year: q?.__block_year || '',
        __block_disciplina: q?.__block_disciplina || ''
      };
    })
    .filter(Boolean)
    .filter(isQuestionStructurallyUsable);

  const deduped = dedupeQuestions(mapped);
  const expectedByBlock = blocks.map((b, idx) => ({
    idx,
    disciplina: b.disciplina || '',
    yearLabel: b.yearLabel || '',
    expectedSet: collectUniqueQuestionMarkers(b.text)
  }));
  const expectedMarkers = expectedByBlock.reduce((n, x) => n + x.expectedSet.size, 0);

  const extractedByBlockKey = new Map();
  for (const q of deduped.questions) {
    const key = `${q.__block_year || ''}|${normalizeDisciplineKey(q.__block_disciplina || q.disciplina || '')}`;
    const set = extractedByBlockKey.get(key) || new Set();
    const n = Number(q.numero_questao);
    if (Number.isInteger(n) && n > 0 && n <= 500) set.add(n);
    extractedByBlockKey.set(key, set);
  }
  let extractedUniqueForCoverage = 0;
  for (const b of expectedByBlock) {
    const key = `${b.yearLabel || ''}|${normalizeDisciplineKey(b.disciplina || '')}`;
    const got = extractedByBlockKey.get(key) || new Set();
    if (b.expectedSet.size === 0) continue;
    for (const n of b.expectedSet) {
      if (got.has(n)) extractedUniqueForCoverage += 1;
    }
  }

  const perDiscipline = deduped.questions.reduce((acc, q) => {
    const key = q.disciplina || '[sem disciplina]';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});

  const finalQuestions = deduped.questions.map(({ __block_year, __block_disciplina, __dedupe_sig, ...q }) => q);

  const audit = {
    mode: 'gemini',
    totalBlocks: blocks.length,
    totalChunks,
    failedChunks: chunkErrors.length,
    expectedQuestionMarkers: expectedMarkers,
    extractedBeforeDedupe: mapped.length,
    extractedAfterDedupe: finalQuestions.length,
    dedupeRemoved: deduped.removed,
    coverage: expectedMarkers > 0
      ? Number((extractedUniqueForCoverage / expectedMarkers).toFixed(4))
      : null,
    extractedUniqueForCoverage,
    perDiscipline,
    chunkErrors
  };

  return { questions: finalQuestions, audit };
}

export async function parseQuestionsWithGemini(rawText, metadata = {}) {
  const { questions } = await parseQuestionsWithGeminiDetailed(rawText, metadata);
  return questions;
}
