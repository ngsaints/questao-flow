# Melhorias Implementadas - QuestãoFlow

## 🚀 Gemini Vision como OCR Principal

### O que mudou?

**ANTES:**
- Tesseract.js era o método principal de OCR
- Gemini era usado apenas para parsing de texto já extraído
- Processo: PDF → Tesseract → Texto → Gemini → JSON

**AGORA:**
- **Gemini Vision é o método principal** (prioridade 1)
- Processa PDFs e imagens diretamente como multimodal
- Tesseract é apenas fallback quando Gemini não está configurado
- Processo: PDF → Gemini Vision → JSON estruturado

### Vantagens

✅ **Melhor precisão** - Gemini Vision entende contexto visual (gráficos, tabelas, equações)  
✅ **Menos etapas** - Extração e parsing em uma única chamada  
✅ **Identifica imagens** - Marca questões que contêm elementos visuais importantes  
✅ **Processamento página por página** - Não perde dados se houver erro  
✅ **Controle de quota** - Para automaticamente se atingir limite da API  

---

## 📊 Feedback Visual de Progresso em Tempo Real

### Componente ProcessingProgress

Novo componente React que mostra:

- **Barra de progresso** visual (0-100%)
- **Página atual** sendo processada (ex: "Página 3 de 10")
- **Questões extraídas** em tempo real
- **Tempo decorrido** desde o início
- **Status** (Processando, Concluído, Erro, Quota Exceeded)
- **Mensagens de erro** específicas por página

### Como funciona?

1. **Backend salva progresso** em `data/progress_{fileId}.json` após cada página
2. **Frontend faz polling** a cada 2 segundos via `/api/process/:fileId/progress`
3. **Atualização automática** da interface sem refresh
4. **Para automaticamente** quando completa ou dá erro

### Exemplo de arquivo de progresso

```json
{
  "fileId": "abc-123",
  "fileName": "prova-matematica.pdf",
  "page": 7,
  "totalPages": 10,
  "status": "processing",
  "questionsExtracted": 23,
  "error": null,
  "updatedAt": "2026-05-03T15:30:45.123Z"
}
```

---

## 🔄 Processamento Assíncrono Página por Página

### Estratégia de Processamento

```
Para cada página do PDF:
  1. Extrai texto com pdfjs
  2. Se texto < 50 chars → converte página para imagem PNG
  3. Envia para Gemini Vision (texto OU imagem)
  4. Parseia resposta JSON
  5. SALVA PROGRESSO no arquivo
  6. Aguarda 2 segundos (rate limiting)
  7. Próxima página
```

### Proteções Implementadas

- **Rate Limiting**: 2 segundos entre páginas
- **Detecção de Quota**: Para imediatamente se receber erro 429
- **Salvamento incremental**: Não perde questões já extraídas
- **Retry com fallback**: Tenta múltiplos modelos Gemini
- **Conversão para imagem**: Usa `pdftoppm` quando texto é insuficiente

---

## 🎯 Configuração Automática

### Prioridade de Processamento

```javascript
// Lógica de decisão automática
const geminiKey = getGeminiApiKey()
const useVision = forceTesseract ? false : (forceVision || !!geminiKey)
```

**Se `GEMINI_API_KEY` está configurada:**
- ✅ Usa Gemini Vision automaticamente
- ⚡ Melhor qualidade de extração

**Se `GEMINI_API_KEY` NÃO está configurada:**
- 🔄 Fallback para Tesseract + Regex
- 📝 Funciona offline

### Opções de Processamento

```javascript
// Forçar Gemini Vision (erro se não configurado)
POST /api/process/:fileId
{ "useVision": true }

// Forçar Tesseract (mesmo com Gemini configurado)
POST /api/process/:fileId
{ "useTesseract": true }

// Desabilitar Gemini completamente (só regex local)
POST /api/process/:fileId
{ "skipGemini": true }
```

---

## 📁 Estrutura de Arquivos

### Novos Arquivos

```
client/src/components/
  └── ProcessingProgress.jsx    # Componente de progresso visual

data/
  └── progress_{fileId}.json    # Progresso de cada processamento

uploads/images/
  └── {filename}_page_{N}.png   # Páginas convertidas para imagem
```

### Arquivos Modificados

- `server/routes/process.js` - Prioriza Gemini Vision
- `server/utils/geminiVisionParse.js` - Salvamento de progresso
- `client/src/pages/Process.jsx` - Integração com componente de progresso
- `docs/GEMINI_INTEGRATION.md` - Documentação atualizada

---

## 🔧 Como Usar

### 1. Configurar API Key

```bash
# No arquivo .env ou data/config.json
GEMINI_API_KEY=sua_chave_aqui
```

### 2. Processar Arquivo

1. Faça upload do PDF na página `/upload`
2. Vá para `/process`
3. Selecione o arquivo
4. Preencha metadados (disciplina, assunto, etc.)
5. Clique em **"Processar"**
6. Acompanhe o progresso em tempo real! 🎉

### 3. Reprocessar (se necessário)

Se houver erro de quota ou quiser melhorar a extração:

1. Na página `/process`, role até "Reprocessar arquivo já extraído"
2. Selecione o arquivo
3. Ajuste metadados se necessário
4. Clique em **"Reprocessar extração"**

---

## 🎨 Interface Visual

### Barra de Progresso

```
┌─────────────────────────────────────────┐
│ 🔄 Processando páginas...               │
│ prova-matematica.pdf                    │
├─────────────────────────────────────────┤
│ ████████████████░░░░░░░░░░░░░░░░░░░░░░ │
│ Página 7 de 10                      70% │
├─────────────────────────────────────────┤
│ 📄 23 questões extraídas    ⏱️ 0:45    │
└─────────────────────────────────────────┘
```

### Estados Possíveis

- ⏳ **Iniciando** - Preparando processamento
- 🔄 **Processando** - Extraindo questões página por página
- ✅ **Concluído** - Todas as páginas processadas
- ⚠️ **Quota Exceeded** - Limite de API atingido (pode reprocessar depois)
- ❌ **Erro** - Falha no processamento

---

## 📈 Métricas e Auditoria

Após o processamento, você vê:

- **Modo usado**: `gemini-vision`, `gemini-text`, ou `local-regex`
- **Questões válidas**: X de Y questões passaram na validação
- **Cobertura estimada**: % do documento processado
- **Páginas com erro**: Lista de páginas que falharam
- **Tempo total**: Duração do processamento

---

## 🚨 Tratamento de Erros

### Quota Exceeded (429)

**O que acontece:**
- Sistema para imediatamente
- Salva todas as questões já extraídas
- Marca páginas restantes como "não processadas"

**Como resolver:**
1. Aguarde alguns minutos (quota da API Gemini reseta)
2. Use o botão **"Reprocessar"**
3. Sistema continua de onde parou

### Erro de Parsing

**O que acontece:**
- Página específica falha
- Sistema continua para próxima página
- Questões das outras páginas são salvas

**Como resolver:**
- Verifique a qualidade do PDF
- Tente reprocessar
- Se persistir, use `useTesseract: true`

---

## 🔮 Próximos Passos

- [ ] Processamento paralelo de múltiplas páginas
- [ ] Cache de páginas já processadas
- [ ] Suporte a outros modelos de IA (Claude, GPT-4 Vision)
- [ ] Export de progresso para CSV
- [ ] Notificações push quando processamento completar

---

## 📝 Notas Técnicas

### Performance

- **Tempo médio**: ~3-5 segundos por página
- **Rate limit**: 2 segundos entre requisições
- **Tamanho máximo**: 50MB por PDF
- **Resolução de imagem**: 150 DPI (otimizado para texto)

### Custos Gemini

- **Modelo usado**: `gemini-2.5-flash` (fallback: `gemini-2.0-flash`)
- **Custo estimado**: ~$0.001 por página
- **Quota gratuita**: 15 requisições/minuto

### Compatibilidade

- ✅ Chrome/Edge (recomendado)
- ✅ Firefox
- ✅ Safari
- ⚠️ IE11 (não suportado)

---

**Desenvolvido com ❤️ para facilitar a extração de questões de provas**
