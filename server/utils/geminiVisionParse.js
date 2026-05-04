import { GoogleGenerativeAI } from '@google/generative-ai';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import keyManager from './geminiKeyManager.js';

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

const MODEL_FALLBACK = ['gemini-2.5-flash', 'gemini-1.5-pro'];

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

/**
 * Renderiza uma página do PDF como imagem usando canvas
 * (usado apenas quando detectamos que há imagens/gráficos na questão)
 */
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

  // Usa canvas real do Node.js
  const { createCanvas } = await import('canvas');
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');

  await page.render({
    canvasContext: context,
    viewport
  }).promise;

  // Extrai os dados da imagem
  const imageData = context.getImageData(0, 0, width, height);
  
  return {
    data: imageData.data,
    width,
    height
  };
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

/**
 * Extrai uma página específica do PDF e salva como PDF separado
 * @param {string} filePath - Caminho do PDF original
 * @param {number} pageNum - Número da página (1-indexed)
 * @param {string} outputPath - Caminho base para salvar o PDF da página
 * @returns {Promise<string>} - Caminho do arquivo PDF criado
 */
async function extractPdfPage(filePath, pageNum, outputPath) {
  try {
    console.log(`[PDFExtract] Extraindo página ${pageNum} de ${filePath}...`);
    
    // Carrega o PDF original
    const pdfBytes = fs.readFileSync(filePath);
    const pdfDoc = await PDFDocument.load(pdfBytes);
    
    // Cria um novo documento PDF
    const newPdfDoc = await PDFDocument.create();
    
    // Copia a página específica (pageNum é 1-indexed, mas copyPages usa 0-indexed)
    const [copiedPage] = await newPdfDoc.copyPages(pdfDoc, [pageNum - 1]);
    newPdfDoc.addPage(copiedPage);
    
    // Salva o novo PDF
    const newPdfBytes = await newPdfDoc.save();
    const outputFile = `${outputPath}_page_${pageNum}.pdf`;
    fs.writeFileSync(outputFile, newPdfBytes);
    
    console.log(`[PDFExtract] ✓ Página ${pageNum} extraída: ${outputFile}`);
    return outputFile;
  } catch (err) {
    console.error(`[PDFExtract] ✗ Erro ao extrair página ${pageNum}:`, err.message);
    throw err;
  }
}

/**
 * Recorta uma região específica de uma imagem usando coordenadas percentuais
 * @param {string} imagePath - Caminho da imagem original
 * @param {object} coords - Coordenadas {x, y, width, height} em porcentagem (0-100)
 * @param {string} outputPath - Caminho para salvar o recorte
 * @returns {Promise<string>} - Caminho do arquivo recortado
 */
async function cropImageRegion(imagePath, coords, outputPath) {
  try {
    // Carrega a imagem para obter dimensões
    const image = sharp(imagePath);
    const metadata = await image.metadata();
    
    const imgWidth = metadata.width;
    const imgHeight = metadata.height;
    
    // Converte porcentagens para pixels
    const left = Math.round((coords.x / 100) * imgWidth);
    const top = Math.round((coords.y / 100) * imgHeight);
    const width = Math.round((coords.width / 100) * imgWidth);
    const height = Math.round((coords.height / 100) * imgHeight);
    
    // Garante que as coordenadas estão dentro dos limites
    const safeLeft = Math.max(0, Math.min(left, imgWidth - 1));
    const safeTop = Math.max(0, Math.min(top, imgHeight - 1));
    const safeWidth = Math.min(width, imgWidth - safeLeft);
    const safeHeight = Math.min(height, imgHeight - safeTop);
    
    // Recorta a região
    await sharp(imagePath)
      .extract({
        left: safeLeft,
        top: safeTop,
        width: safeWidth,
        height: safeHeight
      })
      .toFile(outputPath);
    
    console.log(`[ImageCrop] Recorte salvo: ${outputPath} (${safeWidth}x${safeHeight}px)`);
    return outputPath;
  } catch (err) {
    console.error(`[ImageCrop] Erro ao recortar: ${err.message}`);
    throw err;
  }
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
  console.log(`[GeminiVision] Chaves disponíveis: ${keyManager.getAvailableCount()}`);

  const allQuestions = [];
  const errors = [];
  let quotaExceeded = false;

  const baseName = path.basename(filePath, '.pdf');
  const imagesDir = path.join(__dirname, '../../uploads/images');
  if (!fs.existsSync(imagesDir)) {
    fs.mkdirSync(imagesDir, { recursive: true });
  }

  const tempPdfDir = path.join(__dirname, '../../uploads/temp_pdfs');
  if (!fs.existsSync(tempPdfDir)) {
    fs.mkdirSync(tempPdfDir, { recursive: true });
  }

  // Salva progresso inicial
  const progressFile = path.join(__dirname, `../../data/progress_${fileId}.json`);
  const saveProgress = (page, status, error = null) => {
    const progress = {
      fileId,
      fileName: path.basename(filePath),
      page,
      totalPages,
      status,
      questionsExtracted: allQuestions.length,
      availableKeys: keyManager.getAvailableCount(),
      error,
      updatedAt: new Date().toISOString()
    };
    try {
      fs.writeFileSync(progressFile, JSON.stringify(progress, null, 2));
    } catch (err) {
      console.error('[GeminiVision] Erro ao salvar progresso:', err.message);
    }
  };

  saveProgress(0, 'started');

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    if (quotaExceeded) {
      console.log(`[GeminiVision] Parando por quota exceeded. Página ${pageNum} não processada.`);
      for (let p = pageNum; p <= totalPages; p++) {
        errors.push({ page: p, error: 'Quota exceeded - parar antes de continuar' });
      }
      saveProgress(pageNum - 1, 'quota_exceeded', 'Limite de API atingido');
      break;
    }

    // Verifica se há chaves disponíveis
    if (keyManager.getAvailableCount() === 0) {
      console.error('[GeminiVision] Nenhuma chave disponível no momento');
      saveProgress(pageNum - 1, 'no_keys_available', 'Todas as chaves bloqueadas ou indisponíveis');
      quotaExceeded = true;
      break;
    }

    try {
      saveProgress(pageNum, 'processing');

      console.log(`[GeminiVision] Processando página ${pageNum}/${totalPages}...`);
      
      // Extrai a página como PDF separado
      const pagePdfPath = path.join(tempPdfDir, `${baseName}_page_${pageNum}`);
      const extractedPdfPath = await extractPdfPage(filePath, pageNum, pagePdfPath);

      // Prepara o prompt
      const prompt = buildVisionPromptPage(pageNum, totalPages, metadata);

      let result;
      let currentKeyObj = null;
      let keyId = null;
      
      // Tenta com rotação de chaves
      const maxKeyRetries = Math.min(keyManager.getAvailableCount(), 3);
      for (let keyRetry = 0; keyRetry < maxKeyRetries; keyRetry++) {
        try {
          // Obtém próxima chave disponível
          currentKeyObj = keyManager.getNextKey();
          if (!currentKeyObj) {
            throw new Error('Nenhuma chave disponível');
          }
          
          keyId = currentKeyObj.id;
          const genAI = new GoogleGenerativeAI(currentKeyObj.key);
          
          console.log(`[GeminiVision] Tentativa ${keyRetry + 1}/${maxKeyRetries} com chave: ${currentKeyObj.name}`);
          
          // Faz upload do PDF da página para o Gemini
          const pdfPart = await uploadFileToGemini(genAI, extractedPdfPath, 'application/pdf');
          
          const contents = [{
            parts: [
              pdfPart,
              { text: prompt }
            ]
          }];
          
          console.log(`[GeminiVision] Enviando página ${pageNum} como PDF ao Gemini...`);
          result = await generateWithModelFallback(genAI, contents, keyId);
          break; // Sucesso, sai do loop
          
        } catch (err) {
          const isRateLimit = err?.message?.includes('429') || err?.status === 429;
          
          if (isRateLimit) {
            console.warn(`[GeminiVision] Rate limit na chave ${currentKeyObj?.name}, tentando próxima...`);
            
            // Se é a última tentativa e ainda tem rate limit, para tudo
            if (keyRetry === maxKeyRetries - 1) {
              console.error(`[GeminiVision] Todas as chaves atingiram rate limit`);
              quotaExceeded = true;
              for (let p = pageNum; p <= totalPages; p++) {
                errors.push({ page: p, error: 'Quota exceeded' });
              }
              throw err;
            }
            
            // Aguarda um pouco antes de tentar próxima chave
            await sleep(1000);
            continue;
          }
          
          // Erro não relacionado a rate limit, propaga
          throw err;
        }
      }
      
      if (!result) {
        throw new Error('Falha ao obter resposta do Gemini após todas as tentativas');
      }

      const rawText = result?.response?.text?.() || '';

      let parsed;
      try {
        parsed = parseGeminiJsonSafely(rawText);
      } catch (err) {
        console.error(`[GeminiVision] Erro ao parsear página ${pageNum}:`, err.message);
        errors.push({ page: pageNum, error: err.message });
        saveProgress(pageNum, 'processing', `Erro ao parsear página ${pageNum}`);
        
        // Limpa arquivo temporário
        try {
          if (fs.existsSync(extractedPdfPath)) fs.unlinkSync(extractedPdfPath);
        } catch {}
        
        if (pageNum < totalPages) await sleep(15000);
        continue;
      }

      const questions = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.questions)
        ? parsed.questions
        : [];

      console.log(`[GeminiVision] Página ${pageNum}: ${questions.length} questões`);

      // Se alguma questão tem imagem, precisamos salvar a página como imagem também
      const hasQuestionWithImage = questions.some(q => q.tem_imagem);
      let pageImageUrl = null;

      if (hasQuestionWithImage) {
        console.log(`[GeminiVision] Questão com imagem detectada na página ${pageNum}, salvando página como imagem...`);
        try {
          // Renderiza a página como imagem para referência visual
          const imageData = await renderPdfPageToImageData(filePath, pageNum, 2.0);
          const pngBuffer = await sharp(Buffer.from(imageData.data), {
            raw: {
              width: imageData.width,
              height: imageData.height,
              channels: 4
            }
          }).png().toBuffer();
          
          const pageImagePath = path.join(imagesDir, `${baseName}_page_${pageNum}.png`);
          fs.writeFileSync(pageImagePath, pngBuffer);
          pageImageUrl = `/uploads/images/${baseName}_page_${pageNum}.png`;
          
          console.log(`[GeminiVision] ✓ Página ${pageNum} salva como imagem: ${pageImagePath}`);
        } catch (imgErr) {
          console.error(`[GeminiVision] ✗ Erro ao salvar página como imagem:`, imgErr.message);
        }
      }

      const pageQuestions = questions.map((q, i) => ({
        ...q,
        questao_idx: q.questao_idx || i + 1,
        numero_questao: q.numero_questao || q.questao_idx || i + 1,
        imagemUrl: q.tem_imagem ? pageImageUrl : null,
        descricao_imagem: q.descricao_imagem || null,
        posicao_imagem: q.posicao_imagem || null,
        coordenadas_imagem: q.coordenadas_imagem || null,
        pagina: pageNum
      }));

      // Recorta imagens individuais se houver coordenadas E a página foi salva como imagem
      if (pageImageUrl) {
        for (let i = 0; i < pageQuestions.length; i++) {
          const q = pageQuestions[i];
          if (q.tem_imagem && q.coordenadas_imagem) {
            try {
              // Caminho da página completa
              const fullPagePath = path.join(__dirname, '../../', pageImageUrl.replace(/^\//, ''));
              
              if (fs.existsSync(fullPagePath)) {
                // Caminho para o recorte
                const cropFileName = `${baseName}_page_${pageNum}_q${q.numero_questao}_crop.png`;
                const cropPath = path.join(imagesDir, cropFileName);
                
                // Recorta a região
                await cropImageRegion(fullPagePath, q.coordenadas_imagem, cropPath);
                
                // Atualiza a URL para o recorte
                q.imagemUrl = `/uploads/images/${cropFileName}`;
                q.imagemUrl_completa = pageImageUrl;
                
                console.log(`[GeminiVision] ✓ Recorte criado para questão ${q.numero_questao}: ${cropFileName}`);
              }
            } catch (cropErr) {
              console.error(`[GeminiVision] ✗ Erro ao recortar questão ${q.numero_questao}:`, cropErr.message);
              // Mantém a imagem da página completa em caso de erro
            }
          }
        }
      }

      allQuestions.push(...pageQuestions);
      
      // Salva progresso após cada página processada com sucesso
      saveProgress(pageNum, 'processing');

      if (onProgress) {
        onProgress(pageNum, totalPages, pageQuestions);
      }

      // Limpa arquivo PDF temporário
      try {
        if (fs.existsSync(extractedPdfPath)) {
          fs.unlinkSync(extractedPdfPath);
          console.log(`[GeminiVision] ✓ Arquivo temporário removido: ${extractedPdfPath}`);
        }
      } catch (cleanErr) {
        console.warn(`[GeminiVision] ⚠️  Não foi possível remover arquivo temporário: ${cleanErr.message}`);
      }

      // Aguarda 15 segundos entre páginas para respeitar Free Tier (5 req/min)
      if (pageNum < totalPages) {
        console.log(`[GeminiVision] Aguardando 15s antes da próxima página...`);
        await sleep(15000);
      }
    } catch (err) {
      console.error(`[GeminiVision] ✗ Erro na página ${pageNum}:`, err.message);
      errors.push({ page: pageNum, error: err.message });
      saveProgress(pageNum, 'processing', `Erro na página ${pageNum}: ${err.message}`);
      if (pageNum < totalPages) await sleep(2000);
    }
  }

  // Salva progresso final
  if (quotaExceeded) {
    saveProgress(totalPages, 'quota_exceeded', 'Limite de API atingido');
  } else {
    saveProgress(totalPages, 'completed');
  }

  // Limpa diretório temporário
  try {
    const tempFiles = fs.readdirSync(tempPdfDir);
    for (const file of tempFiles) {
      if (file.startsWith(baseName)) {
        fs.unlinkSync(path.join(tempPdfDir, file));
      }
    }
    console.log(`[GeminiVision] ✓ Arquivos temporários limpos`);
  } catch (cleanErr) {
    console.warn(`[GeminiVision] ⚠️  Erro ao limpar arquivos temporários: ${cleanErr.message}`);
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

7. **DETECÇÃO DE IMAGENS - MUITO IMPORTANTE:**
   - Se uma questão possui QUALQUER elemento visual (gráfico, tabela, diagrama, figura, mapa, foto, ilustração, desenho):
     * Marque "tem_imagem": true
     * Descreva em "descricao_imagem": tipo e conteúdo (ex: "gráfico de barras mostrando vendas", "triângulo retângulo ABC", "mapa político do Brasil")
     * Indique em "posicao_imagem": onde está (ex: "acima do enunciado", "entre alternativas B e C", "final da questão", "início da questão")
     * FORNEÇA "coordenadas_imagem" com posição aproximada em % da página:
       {
         "x": posição horizontal (0-100, 0=esquerda, 100=direita),
         "y": posição vertical (0-100, 0=topo, 100=base),
         "width": largura (0-100),
         "height": altura (0-100)
       }
   
   **EXEMPLOS DE ELEMENTOS VISUAIS QUE DEVEM SER MARCADOS:**
   - Gráficos (barras, linhas, pizza, dispersão)
   - Tabelas com dados
   - Mapas (geográficos, conceituais, mentais)
   - Diagramas (Venn, fluxo, árvore)
   - Figuras geométricas (triângulos, círculos, polígonos)
   - Fotos ou ilustrações
   - Esquemas ou desenhos técnicos
   - Fórmulas matemáticas complexas com símbolos especiais
   - Circuitos elétricos
   - Estruturas químicas

FORMATO JSON:
{
  "questions": [
    {
      "questao_idx": 1,
      "numero_questao": 1,
      "disciplina": "Disciplina",
      "enunciado": "Texto do enunciado",
      "tem_imagem": true,
      "descricao_imagem": "gráfico de velocidade x tempo mostrando movimento uniformemente variado",
      "posicao_imagem": "acima do enunciado, centralizado",
      "coordenadas_imagem": {"x": 20, "y": 30, "width": 60, "height": 25},
      "alternativas": {"A": "...", "B": "...", "C": "...", "D": "...", "E": "..."},
      "resposta_correta": "A",
      "resolucao": ""
    }
  ]
}

**ATENÇÃO:** Se NÃO houver imagem na questão, omita os campos tem_imagem, descricao_imagem, posicao_imagem e coordenadas_imagem.`;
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

async function generateWithModelFallback(genAI, contents, keyId = null) {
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
        
        // Registra sucesso no key manager
        if (keyId !== null) {
          keyManager.recordSuccess(keyId);
        }
        
        return result;
      } catch (err) {
        console.error(`[GeminiVision] Falha com ${modelName} attempt ${attempt}:`, err?.message);
        lastError = err;
        const status = Number(err?.status);

        // Rate limit (429) - registra e tenta próxima chave
        if (status === 429) {
          if (keyId !== null) {
            keyManager.recordFailure(keyId, true);
          }
          throw err; // Propaga para tentar próxima chave
        }

        // Outros erros temporários
        if ((status === 503 || status === 400) && attempt < 3) {
          const delay = err?.retryDelay || 10000;
          console.warn(`[GeminiVision] Erro temporário; aguardando ${delay}ms...`);
          await sleep(delay);
          continue;
        }

        // Modelo não existe
        if (err?.message?.includes('not found') || err?.message?.includes('does not exist')) {
          console.warn(`[GeminiVision] Modelo ${modelName} não existe; tentando próximo...`);
          break;
        }

        // Timeout
        if (attempt < 3 && err?.message?.includes('timeout')) {
          console.warn(`[GeminiVision] Timeout; retry...`);
          await sleep(5000);
          continue;
        }

        // Registra falha genérica
        if (keyId !== null && attempt === 3) {
          keyManager.recordFailure(keyId, false);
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

  const pageResult = await processPdfPageByPage(filePath, metadata, apiKey, fileId, onProgress);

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