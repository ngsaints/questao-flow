# QuestãoFlow

Sistema de extração automatizada de questões a partir de arquivos PDF e imagens, convertendo-os em JSON estruturado para integração com banco de dados.

## 🚀 Versão 2.0 - Processamento PDF Direto

**Novidade:** Sistema agora envia páginas PDF diretamente ao Gemini, eliminando problemas de conversão e melhorando a qualidade da extração!

## Stack

- **Backend:** Node.js + Express
- **Frontend:** React 19 + Vite
- **OCR:** Tesseract.js
- **PDF:** pdfjs-dist + pdf-lib
- **IA:** Google Gemini Vision (processamento nativo de PDF)
- **Banco:** SQLite (chaves API) + JSON (questões)
- **Imagens:** Sharp (manipulação e recorte)
- **Estado:** Zustand + React Query

## ✨ Funcionalidades

### Extração de Questões
- ✅ Upload de PDF (texto e escaneado) e imagens
- ✅ **Processamento PDF direto ao Gemini** (sem conversão PNG)
- ✅ OCR com Tesseract.js (português) como fallback
- ✅ Extração de texto de PDFs nativos
- ✅ **Detecção automática de imagens/gráficos** nas questões
- ✅ **Recorte automático** de regiões com imagens
- ✅ Parsing com regex local e Google Gemini

### Sistema de Chaves Gemini
- ✅ **Múltiplas chaves API** com rotação automática
- ✅ **Gerenciamento via interface web** (`/gemini-keys`)
- ✅ **Detecção de rate limit** (429) com bloqueio progressivo
- ✅ **Estatísticas de uso** por chave
- ✅ Armazenamento seguro em SQLite

### Processamento Inteligente
- ✅ Processamento **página por página** (sequencial)
- ✅ **Progresso em tempo real** com feedback visual
- ✅ **Delay automático** entre páginas (respeita Free Tier)
- ✅ **Fallback automático** entre chaves quando rate limit
- ✅ Reprocessamento sem novo upload

### Interface e Validação
- ✅ Normalização de gabarito e disciplina por bloco
- ✅ Painel de **auditoria** após processar
- ✅ Validação automática de questões
- ✅ Editor inline nas questões
- ✅ **Resultados agrupados por arquivo**
- ✅ **Export JSON** por arquivo ou todas
- ✅ Dashboard com métricas

## 📦 Instalação

```bash
# Clonar repositório
git clone https://github.com/ngsaints/questaoflow.git
cd questaoflow

# Instalar dependências
npm install
cd client && npm install
cd ..
```

## 🚀 Executar

```bash
# Terminal 1 - Backend (porta 3001)
npm run dev

# Terminal 2 - Frontend (porta 5173)
cd client && npm run dev
```

Acesse: **http://localhost:5173**

## 🔑 Configuração de Chaves Gemini

### Via Interface Web (Recomendado)
1. Acesse http://localhost:5173/gemini-keys
2. Clique em "Adicionar Nova Chave"
3. Cole sua chave Gemini e dê um nome
4. Clique em "Adicionar"

### Obter Chave Gemini
1. Acesse https://aistudio.google.com/apikey
2. Crie uma nova chave API
3. Copie e adicione na interface

### Múltiplas Chaves (Recomendado)
- Cada chave tem limite de **20 requisições/dia** no Free Tier
- Adicione múltiplas chaves para processar mais páginas
- Sistema rotaciona automaticamente entre chaves disponíveis

## ⚙️ Variáveis de Ambiente (Opcional)

```env
PORT=3001
```

**Nota:** Não é mais necessário configurar `GEMINI_API_KEY` no `.env`. Use a interface web!

## 📡 API Endpoints

### Upload e Arquivos
| Método | Endpoint | Descrição |
|--------|----------|-----------|
| POST | `/api/upload` | Upload de arquivos (multipart, até 10) |
| GET | `/api/upload` | Listar arquivos registrados |
| DELETE | `/api/upload/:id` | Remover arquivo |

### Processamento
| Método | Endpoint | Descrição |
|--------|----------|-----------|
| POST | `/api/process/:fileId` | Processar arquivo com Gemini Vision |
| POST | `/api/process/:fileId/ocr` | Forçar OCR (Tesseract) |
| POST | `/api/process/:fileId/reprocess` | Reprocessar arquivo |
| GET | `/api/process/:fileId/progress` | Obter progresso em tempo real |

### Questões
| Método | Endpoint | Descrição |
|--------|----------|-----------|
| GET | `/api/questions` | Listar questões |
| PUT | `/api/questions/:id` | Editar questão |
| DELETE | `/api/questions/:id` | Deletar questão |
| POST | `/api/questions/export` | Exportar JSON/CSV |

### Chaves Gemini
| Método | Endpoint | Descrição |
|--------|----------|-----------|
| GET | `/api/gemini-keys` | Listar chaves e estatísticas |
| POST | `/api/gemini-keys` | Adicionar nova chave |
| DELETE | `/api/gemini-keys/:id` | Remover chave |
| PUT | `/api/gemini-keys/:id/toggle` | Habilitar/desabilitar chave |
| POST | `/api/gemini-keys/reset-stats` | Resetar estatísticas |

### Outros
| Método | Endpoint | Descrição |
|--------|----------|-----------|
| GET | `/api/metrics` | Métricas do sistema |
| GET | `/api/health` | Health check |

## 📁 Estrutura

```
questao-flow/
├── server/                    # Backend
│   ├── routes/                # API routes
│   │   ├── process.js         # Processamento de PDFs
│   │   ├── gemini-keys.js     # Gerenciamento de chaves
│   │   └── ...
│   └── utils/                 # Utilitários
│       ├── geminiVisionParse.js   # Processamento PDF → Gemini
│       ├── geminiKeyManager.js    # Rotação de chaves
│       ├── database.js            # SQLite
│       └── ...
├── client/                    # Frontend React
│   ├── src/
│   │   ├── components/        # Componentes reutilizáveis
│   │   │   ├── Toast.jsx      # Sistema de notificações
│   │   │   └── ...
│   │   └── pages/             # Páginas
│   │       ├── GeminiKeys.jsx # Gerenciamento de chaves
│   │       ├── Process.jsx    # Processamento com progresso
│   │       ├── Results.jsx    # Visualização de questões
│   │       └── ...
├── data/                      # Armazenamento
│   ├── questao-flow.db        # SQLite (chaves API)
│   ├── questions.json         # Questões extraídas
│   ├── files.json             # Registro de arquivos
│   └── progress_*.json        # Progresso de processamento
├── uploads/                   # Arquivos
│   ├── temp_pdfs/             # PDFs temporários (limpos automaticamente)
│   └── images/                # Imagens extraídas
├── docs/                      # Documentação
│   ├── PROCESSAMENTO_PDF_DIRETO.md
│   ├── GEMINI_KEY_ROTATION.md
│   └── ...
└── CHANGELOG.md               # Histórico de mudanças
```

## 📄 Formato JSON de Questão

```json
{
  "id": "uuid",
  "fileId": "uuid",
  "numero_questao": 1,
  "disciplina": "Física",
  "assunto": "Cinemática",
  "enunciado": "Analise o gráfico de velocidade x tempo...",
  "alternativas": {
    "A": "10 m/s²",
    "B": "15 m/s²",
    "C": "20 m/s²",
    "D": "25 m/s²",
    "E": "30 m/s²"
  },
  "resposta_correta": "C",
  "resolucao": "A aceleração é calculada...",
  "tem_imagem": true,
  "descricao_imagem": "gráfico de velocidade x tempo",
  "posicao_imagem": "acima do enunciado",
  "coordenadas_imagem": {
    "x": 20,
    "y": 30,
    "width": 60,
    "height": 25
  },
  "imagemUrl": "/uploads/images/arquivo_page_1_q1_crop.png",
  "imagemUrl_completa": "/uploads/images/arquivo_page_1.png",
  "pagina": 1,
  "validation": {
    "valid": true,
    "errors": [],
    "warnings": []
  },
  "confidence": 0.95
}
```

## 🔄 Fluxo de Processamento

```
Upload → Metadata → Processamento → Revisão → Export
   ↓         ↓           ↓            ↓         ↓
  PDF      Disciplina   PDF→Gemini   Editar   JSON
           Assunto      Página/Página Validar
           Banca        ↓
                       Detecta Imagens
                       ↓
                       Salva PNG (se necessário)
                       ↓
                       Recorta Regiões
```

### Detalhes do Processamento

1. **Extração de Página**: PDF dividido em páginas individuais
2. **Upload ao Gemini**: Página enviada como PDF nativo
3. **Análise IA**: Gemini detecta questões e imagens
4. **Salvamento Condicional**: PNG salvo apenas se houver imagens
5. **Recorte Automático**: Regiões específicas recortadas
6. **Progresso**: Atualização em tempo real
7. **Rotação de Chaves**: Troca automática se rate limit

## 🛠️ Scripts Utilitários

### Desbloquear Chaves Manualmente
```bash
node unblock-keys.js
```

Útil quando todas as chaves estão bloqueadas e você quer forçar o desbloqueio.

## ⚠️ Limites e Rate Limiting

### Free Tier do Gemini
- **gemini-2.5-flash**: 20 requisições/dia por chave
- **gemini-1.5-pro**: 50 requisições/dia por chave (fallback)

### Sistema de Bloqueio
- **1º rate limit**: Bloqueio de 2 minutos
- **2º rate limit**: Bloqueio de 4 minutos
- **3º rate limit**: Bloqueio de 6 minutos
- **Máximo**: 30 minutos

### Recomendações
- ✅ Adicione **múltiplas chaves** para processar mais páginas
- ✅ Aguarde **15 segundos** entre páginas (automático)
- ✅ Use **gemini-2.5-flash** para melhor performance
- ✅ Monitore uso em `/gemini-keys`

## 📚 Documentação

- [Processamento PDF Direto](docs/PROCESSAMENTO_PDF_DIRETO.md)
- [Rotação de Chaves Gemini](docs/GEMINI_KEY_ROTATION.md)
- [Detecção de Imagens](docs/IMAGENS_QUESTOES.md)
- [Recorte Automático](docs/RECORTE_AUTOMATICO_IMAGENS.md)
- [Integração Gemini](docs/GEMINI_INTEGRATION.md)
- [Configuração](docs/CONFIG.md)

## 🐛 Troubleshooting

### "Nenhuma chave disponível"
- Adicione chaves em `/gemini-keys`
- Verifique se chaves estão habilitadas
- Aguarde desbloqueio se atingiu rate limit

### "Quota exceeded"
- Você atingiu o limite diário (20 req/dia)
- Adicione mais chaves ou aguarde 24h
- Considere upgrade para plano pago

### Imagens não aparecem
- Verifique se Gemini retornou `tem_imagem: true`
- Verifique logs para erros de renderização
- Imagens só são salvas se detectadas pelo Gemini

## 🔮 Roadmap

- [ ] Sistema de notificações toast completo
- [ ] Dashboard com gráficos de uso de chaves
- [ ] Suporte a Claude e GPT-4 Vision
- [ ] Processamento em lote de múltiplos PDFs
- [ ] Exportação em mais formatos (Anki, Moodle XML)
- [ ] Aplicativo desktop com Electron

## 📝 Changelog

Ver [CHANGELOG.md](CHANGELOG.md) para histórico completo de mudanças.

## 📄 Licença

MIT

---

**Desenvolvido com ❤️ para facilitar a criação de bancos de questões**
