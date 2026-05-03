# Endurecimento da extração (implementado)

Este documento descreve alterações feitas para tornar o fluxo **PDF/imagem → texto → questões JSON** mais previsível: gabarito no formato esperado, disciplina menos dependente de um único metadado, auditoria visível e **reprocessamento** sem novo upload.

## Visão geral

| Área | Ficheiros principais |
|------|----------------------|
| Normalização pós-parse | `server/utils/questionNormalize.js` |
| Extração, persistência e API | `server/routes/process.js` |
| UI (auditoria + reprocessar) | `client/src/pages/Process.jsx` |
| UI (resultados por ficheiro + export) | `client/src/pages/Results.jsx` |

Fluxo lógico (inalterado em alto nível): **pdfjs-dist** (PDF) ou **Tesseract** (imagem / PDF com pouco texto) → texto → **Gemini** (se houver `GEMINI_API_KEY` e `skipGemini` falso) → senão **parser local (regex)**.

---

## Backend

### `server/utils/geminiParse.js` (`preprocessExtractedText`)

- Linhas que são **apenas** um número de 1–3 dígitos só são removidas como “lixo de página” quando esse mesmo número aparece **≥ 3 vezes** no documento, para não apagar o `1` isolado do número da questão.

### `server/utils/questionNormalize.js` (novo)

- **`normalizeRespostaCorreta(raw, alternativas)`** — Converte entradas como `GABARITO: D`, `Resposta correta: B`, etc. para uma única letra **`A`–`E`**, compatível com `server/utils/validator.js` e com a validação embutida em `process.js`.
- **`inferDisciplinaFromBlock(texto, fallback)`** — Procura rótulos comuns de provas (ex.: MATEMÁTICA, FÍSICA, LÍNGUA PORTUGUESA, INGLÊS) nos primeiros caracteres do bloco para **não** forçar só a disciplina escolhida no formulário quando o texto contradiz.
- **`hardenQuestionFields(q, metadata, { preferInfer })`** — Aplica normalização de gabarito; ajusta disciplina com regras mais agressivas no **parser local** (`preferInfer: true`) e mais conservadoras após **Gemini** (`preferInfer: false`).

### `server/routes/process.js`

**Segmentação numerada (PDF “limpo”)**

- O texto vindo do pdfjs pode **fundir** o fim da data com a 1ª questão (`…2026 1 Qual…`). O split passou a reconhecer esse padrão **sem** cortar coeficientes tipo `3x` (maiúscula só após o número da questão).
- Não cortar após `E) 5` antes de `GABARITO`: lookbehind evita tratar o número da alternativa como início de nova questão.
- Blocos locais são **truncados** em `GABARITO` e em `=== PAGE N ===`; o texto da alternativa E é limpo se ainda contiver `GABARITO`.
- Gabarito compacto (`1-C 2-B …`) no fim do PDF alimenta `resposta_correta` quando não há gabarito por linha no bloco.

**Correção do parser local (regex)**

- Antes: uso de `String.match()` com padrões globais devolvia a correspondência **inteira** (ex.: `"GABARITO: D"`) em vez da letra, quebrando a validação.
- Agora: padrões sem flag problemática + **`RegExp.exec()`** + **`normalizeRespostaCorreta`**.
- Objetos gerados localmente passam a incluir **`numero_questao`** quando aplicável.
- **`inferDisciplinaFromBlock`** no `extractQuestionFromBlock` / `extractSingleQuestion` para disciplina por bloco.

**Unificação da persistência**

- **`extractTextFromFile(file)`** — PDF (com marcadores `=== PAGE N ===`) ou imagem → texto (e OCR de fallback no PDF quando o texto limpo é muito curto).
- **`persistExtractionRun({...})`** — Chama `resolveParsedQuestions`, grava `questions.json`, atualiza `files.json` e `metrics.json`. Usado por:
  - `POST /api/process/:fileId`
  - `POST /api/process/:fileId/ocr`
  - `POST /api/process/:fileId/reprocess`

**`resolveParsedQuestions` (Gemini + fallback)**

- Após lista do **Gemini** com questões válidas: cada item passa por **`hardenQuestionFields(..., { preferInfer: false })`**.
- No **parser local**: lista passa por **`hardenQuestionFields(..., { preferInfer: true })`**.

### Nova rota: `POST /api/process/:fileId/reprocess`

- **Corpo (JSON):** `metadata` (opcional, campos parciais), `skipGemini` (opcional, default `false`).
- **Condição:** o ficheiro em `data/files.json` deve estar com status **`processed`** ou **`error`**.
- **Comportamento:** remove todas as questões com esse `fileId`, recalcula `metrics.totalQuestions`, volta a extrair texto do mesmo ficheiro em disco e gera um novo lote de questões. **`processedFiles`** não é incrementado de novo (evita contagem dupla de “arquivos processados”).
- **Metadados:** faz merge entre `metadata` enviado no body e o `metadata` já guardado no registo do ficheiro (campos em falta no body preservam os antigos).

### Resposta HTTP (processamento normal, OCR e reprocess)

Campos úteis para diagnóstico:

- **`extractionAudit`** — Quando a origem é Gemini, inclui modo, chunks, cobertura estimada, etc. (detalhe em `server/utils/geminiParse.js`).
- **`stats`** — Inclui `validas`, `totalQuestoes`, `mode`, `coverage`, `partial` (heurística: chunks falhados ou cobertura abaixo de 95%).
- **`reprocessed: true`** — Apenas na rota **`/reprocess`**.

---

## Frontend

### `client/src/pages/Process.jsx`

- Lista adicional de ficheiros **já processados ou com erro** para **reprocessar** com metadados editáveis.
- Após processar ou reprocessar: painel **Auditoria** com modo, razão válidas/total, cobertura (quando existir), avisos de extração parcial ou uso de **`local-regex`**.
- Botão para **reprocessar o último arquivo** usando **snapshot dos metadados** do último envio (evita perder disciplina/assunto após o formulário ser limpo).
- Select de disciplinas alargado (ex.: **Língua Portuguesa**, **Inglês**, **Filosofia**, **Sociologia**).

### `client/src/pages/Results.jsx`

- **Agrupamento por arquivo:** as questões vêm de `GET /api/questions`; a página também faz `GET /api/upload` para obter `originalName`, `uploadedAt` e estado. As questões são agrupadas por `question.fileId` e cada grupo mostra o nome do ficheiro de origem.
- **Ordem dos grupos:** ficheiros mais recentes (`uploadedAt`) primeiro.
- **Secções expansíveis:** cabeçalho de cada ficheiro pode recolher/expandir a lista de cartões; o estado é guardado em `localStorage` (`results.fileAccordionState`).
- **Export JSON por arquivo:** botão por secção chama `POST /api/questions/export` com `{ ids }` apenas das questões daquele `fileId`. O nome do download sanitiza o nome original + timestamp.
- **Exportar todas:** botão no topo exporta todos os `id` devolvidos pela listagem atual.
- **Numeração:** dentro de cada ficheiro, os números dos cartões são 1…N **por grupo**, não globais.

---

## Variáveis de ambiente

Sem novas variáveis. Continua a aplicar-se `GEMINI_API_KEY` e opcionalmente `GEMINI_MODEL` (ver `docs/GEMINI_INTEGRATION.md` e `docs/CONFIG.md`).

---

## Ficheiros tocados (referência rápida)

| Ficheiro | Alteração |
|----------|-----------|
| `server/utils/questionNormalize.js` | Criado |
| `server/routes/process.js` | Refatoração + rota `reprocess` + harden + fix regex |
| `client/src/pages/Process.jsx` | Auditoria, reprocess, disciplinas |
| `client/src/pages/Results.jsx` | Grupos por `fileId`, export parcial/total, acordeão persistido |

---

## Leitura relacionada

- [GEMINI_INTEGRATION.md](./GEMINI_INTEGRATION.md) — Papel do Gemini e prompts.
- [OCR_PARSING.md](./OCR_PARSING.md) — OCR e parsing legado, se aplicável.
- [CONFIG.md](./CONFIG.md) — Porta, chaves e configuração.
