# QuestãoFlow

Sistema de extração automatizada de questões a partir de arquivos PDF e imagens, convertendo-os em JSON estruturado para integração com banco de dados.

## Stack

- **Backend:** Node.js + Express
- **Frontend:** React 19 + Vite
- **OCR:** Tesseract.js
- **PDF:** pdfjs-dist
- **Estado:** Zustand + JSON files

## Funcionalidades

- Upload de PDF (texto e escaneado) e imagens
- OCR com Tesseract.js (português)
- Extração de texto de PDFs nativos
- Parsing com regex local e, opcionalmente, **Google Gemini** (`GEMINI_API_KEY`)
- Normalização de gabarito e disciplina por bloco (ver documentação em `docs/`)
- **Reprocessamento** do mesmo ficheiro em disco sem novo upload (`POST .../reprocess`)
- Painel de **auditoria** após processar (modo, cobertura, avisos)
- Validação automática
- Editor inline nas questões
- **Resultados** agrupados por ficheiro de origem, com **export JSON por arquivo** e opção de exportar todas
- Dashboard com métricas

## Instalação

```bash
# Clonar repositório
git clone https://github.com/ngsaints/questaoflow.git
cd questaoflow

# Instalar dependências
npm install
cd client && npm install
```

## Executar

```bash
# Terminal 1 - Backend (porta 3001)
npm run dev

# Terminal 2 - Frontend (porta 5173)
cd client && npm run dev
```

## Variáveis de Ambiente

```env
PORT=3001
GEMINI_API_KEY=sua_chave_aqui  # Opcional — parsing com Gemini (ver docs/GEMINI_INTEGRATION.md)
GEMINI_MODEL=gemini-2.0-flash  # Opcional — modelo (ex.: gemini-1.5-flash se o anterior falhar)
```

Documentação da **normalização de gabarito**, **reprocessamento** e **auditoria de extração**: [docs/EXTRACTION_HARDENING.md](docs/EXTRACTION_HARDENING.md).

## API Endpoints

| Método | Endpoint | Descrição |
|--------|----------|-----------|
| POST | `/api/upload` | Upload de arquivos (multipart, até 10) |
| GET | `/api/upload` | Listar ficheiros registados (`data/files.json`) |
| DELETE | `/api/upload/:id` | Remover ficheiro do registo e apagar ficheiro em disco |
| POST | `/api/process/:fileId` | Processar arquivo (metadados no corpo) |
| POST | `/api/process/:fileId/ocr` | Forçar fluxo com OCR (PDF escaneado) |
| POST | `/api/process/:fileId/reprocess` | Reextrair e substituir questões do mesmo arquivo |
| GET | `/api/questions` | Listar questões (query opcional) |
| PUT | `/api/questions/:id` | Editar questão |
| DELETE | `/api/questions/:id` | Deletar questão |
| POST | `/api/questions/export` | Exportar JSON ou CSV (`body`: `{ ids?: string[], format?: 'json' \| 'csv' }` — sem `ids`, exporta todas as questões) |
| GET | `/api/metrics` | Métricas |
| GET | `/api/health` | Health check |

Índice da documentação técnica: [docs/CONFIG.md](docs/CONFIG.md), [docs/EXTRACTION_HARDENING.md](docs/EXTRACTION_HARDENING.md), [docs/GEMINI_INTEGRATION.md](docs/GEMINI_INTEGRATION.md).

## Estrutura

```
├── server/              # Backend
│   ├── routes/          # API routes
│   └── utils/           # Parser e validator
├── client/              # Frontend React
│   ├── src/
│   │   ├── components/ # Layout
│   │   └── pages/       # Dashboard, Upload, Process, Results, History
│   └── ...
├── data/                # JSON storage
├── uploads/              # Arquivos carregados
└── docs/                 # Documentação
```

## Formato JSON de Questão

```json
{
  "id": "uuid",
  "fileId": "uuid",
  "disciplina": "Matemática",
  "assunto": "Álgebra",
  "enunciado": "Qual o valor de x?",
  "alternativas": {
    "A": "10",
    "B": "20",
    "C": "30",
    "D": "40",
    "E": "50"
  },
  "resposta_correta": "C",
  "resolucao": "x = 30 porque...",
  "validation": {
    "valid": true,
    "errors": [],
    "warnings": []
  },
  "confidence": 0.95
}
```

## Fluxo

```
Upload → Metadata → Processamento → Revisão → Export
   ↓         ↓           ↓            ↓
  PDF/IMG   Disciplina   OCR+Parse   Editar    JSON
            Assunto      Validar     Validar
```

## Electron (Futuro)

O projeto pode ser transformado em aplicativo desktop com Electron para execução offline.

Ver [docs/GEMINI_INTEGRATION.md](docs/GEMINI_INTEGRATION.md) para detalhes.

## Licença

MIT
