# Integração Gemini API

## Visão Geral

O **Gemini Vision** é utilizado como **método principal de OCR e parsing**, processando diretamente PDFs e imagens para extrair questões estruturadas. O Tesseract.js serve apenas como fallback quando o Gemini não está configurado ou falha.

## Fluxo Completo (ATUALIZADO)

### Fluxo Principal (Gemini Vision - PRIORIDADE)
```
Upload → Gemini Vision API → Questões JSON estruturadas
```

### Fluxo Fallback (Tesseract - apenas se Gemini falhar)
```
Upload → OCR/Extração (Tesseract/pdfjs) → Texto bruto → Gemini Text API → Questões JSON
```

## Onde o Gemini Entra

1. **OCR + Parsing integrado (Vision)** - Processa imagens e PDFs diretamente, extraindo questões completas
2. **Questões com imagens** - Identifica e marca questões que contêm gráficos, tabelas ou figuras importantes
3. **Processamento página por página** - Extrai questões de cada página individualmente para melhor precisão
4. **Parsing inteligente** - Entende contexto, formatação e estrutura das questões
5. **Validação semântica** - Verifica se alternativas fazem sentido
6. **Enriquecimento** - Adiciona tags, nível de dificuldade, etc.

## Divisão de Responsabilidades (ATUALIZADA)

| Etapa | Tecnologia | Função | Prioridade |
|-------|------------|--------|------------|
| OCR + Parsing | **Gemini Vision API** | Extrai e estrutura questões diretamente de PDFs/imagens | **1ª (Principal)** |
| OCR Fallback | Tesseract.js / pdfjs-dist | Extrai texto quando Gemini não está disponível | 2ª (Backup) |
| Parsing Fallback | Gemini Text API ou Regex | Interpreta texto bruto quando Vision falha | 3ª (Último recurso) |

## Exemplo de Uso da API

### Processamento Padrão (Gemini Vision - Recomendado)
```javascript
// Gemini Vision é usado automaticamente se GEMINI_API_KEY estiver configurada
POST /api/process/:fileId
{
  "metadata": {
    "disciplina": "Matemática",
    "assunto": "Álgebra",
    "banca": "ENEM",
    "ano": 2024
  }
}
```

### Forçar Tesseract (OCR tradicional)
```javascript
// Usa Tesseract mesmo com Gemini configurado
POST /api/process/:fileId
{
  "metadata": { ... },
  "useTesseract": true
}
```

### Forçar Gemini Vision
```javascript
// Garante uso do Vision (retorna erro se não configurado)
POST /api/process/:fileId
{
  "metadata": { ... },
  "useVision": true
}
```

## Exemplo de Prompt Gemini Vision

O sistema envia cada página do PDF como imagem para o Gemini com o seguinte prompt:

```
Você é um extrator de dados hiper-preciso de provas de concurso. Analise esta imagem de uma página de prova e extraia TODAS as questões encontradas.

PÁGINA 1 de 10
Disciplina principal: Matemática
Ano: 2024
Banca: ENEM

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
      "disciplina": "Matemática",
      "enunciado": "Texto do enunciado",
      "tem_imagem": true,
      "alternativas": {"A": "...", "B": "...", "C": "...", "D": "...", "E": "..."},
      "resposta_correta": "A",
      "resolucao": ""
    }
  ]
}
```

## Configuração

### Variável de Ambiente

```env
GEMINI_API_KEY=sua_chave_aqui
```

### Exemplo de Chamada

```javascript
import { GoogleGenerativeAI } from '@google/generative-ai';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

async function parseQuestions(text) {
  const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

  const result = await model.generateContent({
    contents: [{
      role: 'user',
      parts: [{
        text: `Analise o texto e extraia todas as questões de múltipla escolha.\n\nTexto:\n${text}\n\nRetorne APENAS JSON válido...`
      }]
    }],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1
    }
  });

  return JSON.parse(result.response.text());
}
```

## Estratégia Híbrida (Fallback)

```
1. Primeiro tenta regex/heurísticas (rápido, offline)
2. Se confiança baixa ou falhar → chama Gemini
3. Gemini refina e estrutura
```

## Considerações

- **Custo**: Chamadas API têm custo por token
- **Velocidade**: Regex é instantâneo, Gemini leva ~1-3s
- **Confiança**: Usar score para decidir se precisa de Gemini
- **Fallback**: Sempre ter parsing regex como backup

---

# Transformação para Electron

## Visão Geral

O QuestãoFlow pode ser transformado em **aplicativo desktop** usando Electron, permitindo execução local sem necessidade de servidor backend separado.

## Arquitetura Proposta

```
┌─────────────────────────────────────────────┐
│              Electron App                    │
├─────────────────────────────────────────────┤
│  Renderer Process (React)                   │
│  ├── UI (React + Tailwind)                  │
│  ├── Estado (Zustand)                       │
│  └── Comunicação IPC                        │
├─────────────────────────────────────────────┤
│  Main Process (Node.js)                     │
│  ├── OCR (Tesseract.js)                     │
│  ├── PDF (pdfjs-dist)                       │
│  ├── File System                            │
│  ├── Gemini API (opcional)                  │
│  └── IPC Handlers                           │
└─────────────────────────────────────────────┘
```

## Stack Atual → Electron

| Componente | Atual | Electron |
|------------|-------|----------|
| Frontend | React + Vite (localhost:5173) | React (embedded) |
| Backend | Express (localhost:3001) | Main Process |
| OCR | Tesseract.js (browser) | Tesseract.js (Node) |
| PDF | pdfjs-dist (browser) | pdfjs-dist (Node) |
| Storage | JSON files | JSON files (app data) |

## Dependências Adicionais

```bash
npm install electron electron-builder concurrently wait-on
npm install --save-dev electron
```

## Estrutura de Pastas

```
questaoflow/
├── electron/
│   ├── main.js           # Main process
│   ├── preload.js        # Preload script (IPC)
│   └── ipc/              # IPC handlers
│       ├── files.js
│       ├── ocr.js
│       └── process.js
├── src/                  # React frontend (existente)
├── public/                # Assets estáticos
├── package.json
└── electron-builder.yml
```

## Configuração Main Process

```javascript
// electron/main.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadURL('http://localhost:5173');
}

app.whenReady().then(createWindow);
```

## Configuração Build

```yaml
# electron-builder.yml
appId: com.questaoflow.app
productName: QuestãoFlow
directories:
  output: dist-electron
files:
  - dist/**/*
  - node_modules/**/*
  - electron/**/*
```

## Vantagens do Electron

1. **Offline** - Funciona sem conexão internet (exceto Gemini)
2. **Instalável** - .exe instalável para Windows
3. **File System** - Acesso direto ao sistema de arquivos
4. **Performance** - OCR mais rápido em Node.js
5. **Distribuição** - Fácil distribuição via installer

## Desvantagens

1. **Tamanho** - App grande (~150MB+)
2. **Updates** - Necessita sistema de auto-update
3. **Segurança** - Mais superfície de ataque
4. **Recursos** - Consome mais RAM que web app

## Comandos

```bash
# Desenvolvimento
npm run electron:dev

# Build produção
npm run electron:build
```

## Migração Passo a Passo

1. Criar pasta `electron/` com `main.js` e `preload.js`
2. Configurar IPC handlers para OCR e file system
3. Mover lógica do backend (Express) para main process
4. Ajustar frontend para usar IPC em vez de fetch
5. Configurar electron-builder para build
6. Testar desenvolvimento com `npm run electron:dev`
7. Build final com `npm run electron:build`

## Recursos Desktop (Extras)

- Acesso direto a arquivos locais
- Menu nativo do sistema
- Notificações desktop
- Drag & drop de arquivos
- Atalhos de teclado globais
- Bandeja do sistema (minimize to tray)
