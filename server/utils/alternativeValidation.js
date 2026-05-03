/**
 * Conteúdos curtos (< 3 caracteres) que ainda são plausíveis em provas (ex.: números em Matemática).
 */
export function shortAlternativeContentIsPlausible(text) {
  const t = String(text ?? '').trim();
  if (t.length === 0) return false;
  if (t.length >= 3) return true;
  if (/^-?\d+([.,]\d+)?$/.test(t)) return true;
  if (/^[VvFfSsNn]$/.test(t)) return true;
  return false;
}
