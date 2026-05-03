/**
 * Normalização de gabarito e disciplina para parser local e salvaguarda pós-Gemini.
 */

const DISCIPLINA_RULES = [
  { re: /\bL[IÍ]NGUA\s+PORTUGUESA\b/i, nome: 'Língua Portuguesa' },
  { re: /\bPORTUGU[EÊ]S\b/i, nome: 'Português' },
  { re: /\bMATEM[AÁ]TICA\b/i, nome: 'Matemática' },
  { re: /\bF[IÍ]SICA\b/i, nome: 'Física' },
  { re: /\bQU[IÍ]MICA\b/i, nome: 'Química' },
  { re: /\bBIOLOGIA\b/i, nome: 'Biologia' },
  { re: /\bINGL[EÊ]S\b/i, nome: 'Inglês' },
  { re: /\bHIST[OÓ]RIA\b/i, nome: 'História' },
  { re: /\bGEOGRAFIA\b/i, nome: 'Geografia' },
  { re: /\bFILOSOFIA\b/i, nome: 'Filosofia' },
  { re: /\bSOCIOLOGIA\b/i, nome: 'Sociologia' },
  { re: /\bCI[EÊ]NCIAS\b/i, nome: 'Ciências' }
];

/**
 * Extrai letra A–E de strings como "GABARITO: D", "Resposta correta: B", "D".
 */
export function normalizeRespostaCorreta(raw, alternativas = {}) {
  const orig = String(raw ?? '').trim();
  if (!orig) {
    const keys = Object.keys(alternativas).filter(k => /^[A-E]$/i.test(k));
    return keys.length ? keys[0].toUpperCase() : 'A';
  }
  const s = orig.toUpperCase();
  if (/^[A-E]$/.test(s)) return s;

  const patterns = [
    /GABARITO\s*(?:FINAL)?\s*:?\s*([A-E])\b/i,
    /RESPOSTA\s*(?:CORRETA|CERTA)?\s*:?\s*([A-E])\b/i,
    /GABARITO\s*:?\s*([A-E])\b/i,
    /ALT(?:ERNATIVA)?\s*(?:CORRETA)?\s*:?\s*([A-E])\b/i,
    /RESP\.?\s*:?\s*([A-E])\b/i,
    /\bOP[CÇ][AÃ]O\s*:?\s*([A-E])\b/i
  ];
  for (const re of patterns) {
    const m = orig.match(re);
    if (m && m[1]) return m[1].toUpperCase();
  }

  const loose = s.match(/([A-E])/g);
  if (loose && loose.length === 1) return loose[0];

  const keys = Object.keys(alternativas).filter(k => /^[A-E]$/i.test(k)).sort();
  return keys.length ? keys[0].toUpperCase() : 'A';
}

export function inferDisciplinaFromBlock(block, fallback = '') {
  const head = String(block || '').slice(0, 900);
  for (const { re, nome } of DISCIPLINA_RULES) {
    if (re.test(head)) return nome;
  }
  return String(fallback || '').trim();
}

/**
 * Inferência leve a partir do enunciado (ex.: questões já sem cabeçalho de seção).
 */
export function inferDisciplinaFromEnunciado(enunciado, fallback = '') {
  return inferDisciplinaFromBlock(enunciado, fallback);
}

/**
 * Ajusta campos antes da validação. `preferInfer` forte para parser local (ids q_*).
 */
export function hardenQuestionFields(q, metadata = {}, { preferInfer = false } = {}) {
  const alternativas = q.alternativas || {};
  const letter = normalizeRespostaCorreta(q.resposta_correta, alternativas);
  let disciplina = String(q.disciplina || '').trim();
  const metaDisc = String(metadata.disciplina || '').trim();

  if (preferInfer || !disciplina) {
    const fromEnun = inferDisciplinaFromEnunciado(q.enunciado || '', metaDisc);
    if (fromEnun) disciplina = fromEnun;
    else if (!disciplina && metaDisc) disciplina = metaDisc;
  } else if (metaDisc && disciplina === metaDisc) {
    const hinted = inferDisciplinaFromEnunciado(q.enunciado || '', '');
    if (hinted && hinted !== metaDisc) disciplina = hinted;
  }

  const numero =
    q.numero_questao != null && q.numero_questao !== ''
      ? Number(q.numero_questao)
      : q.numero != null
        ? Number(q.numero)
        : null;

  return {
    ...q,
    disciplina,
    resposta_correta: letter,
    ...(Number.isInteger(numero) && numero > 0 ? { numero_questao: numero } : {})
  };
}
