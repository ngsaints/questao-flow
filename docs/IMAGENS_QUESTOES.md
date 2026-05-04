# Sistema de Imagens nas Questões

## 📸 Como Funciona

O **QuestãoFlow** detecta automaticamente quando uma questão contém elementos visuais importantes (gráficos, tabelas, diagramas, figuras) e salva a imagem da página para referência.

---

## 🔍 Detecção Automática

### Gemini Vision Identifica

Quando o Gemini Vision processa uma página do PDF, ele analisa se a questão possui:

- 📊 **Gráficos** (barras, linhas, pizza, etc.)
- 📈 **Tabelas** com dados
- 🗺️ **Mapas** ou diagramas
- 🖼️ **Figuras** ou ilustrações
- 🧮 **Equações complexas** com símbolos especiais

Se detectar, marca: `tem_imagem: true`

### Exemplo de Resposta do Gemini

```json
{
  "questions": [
    {
      "questao_idx": 1,
      "numero_questao": 1,
      "disciplina": "Geografia",
      "enunciado": "Observe o mapa abaixo e identifique a região destacada...",
      "tem_imagem": true,  // ← Gemini detectou que tem imagem importante
      "alternativas": {
        "A": "Região Norte",
        "B": "Região Sul",
        "C": "Região Centro-Oeste",
        "D": "Região Nordeste",
        "E": "Região Sudeste"
      },
      "resposta_correta": "D"
    }
  ]
}
```

---

## 💾 Armazenamento de Imagens

### Estrutura de Diretórios

```
uploads/
├── images/                           # Páginas convertidas em PNG
│   ├── prova-matematica_page_1.1.png
│   ├── prova-matematica_page_2.2.png
│   ├── prova-matematica_page_3.3.png
│   └── ...
└── 4b736192-2769-41d3-9d47-3abc6ffcca23.pdf  # PDF original
```

### Conversão de Páginas

Quando uma página tem texto insuficiente (< 50 caracteres), o sistema:

1. **Converte a página para PNG** usando `pdftoppm`
2. **Salva em** `uploads/images/`
3. **Envia a imagem** para o Gemini Vision
4. **Associa a URL** à questão

```javascript
// Comando usado
pdftoppm -png -f ${pageNum} -l ${pageNum} -r 150 "${filePath}" "${outputPath}"
```

**Parâmetros:**
- `-png`: Formato PNG
- `-f ${pageNum}`: Página inicial
- `-l ${pageNum}`: Página final (mesma)
- `-r 150`: Resolução 150 DPI (otimizado para texto)

---

## 📊 Estrutura de Dados

### Campos no JSON

```json
{
  "id": "q_vision_1234567890_1",
  "fileId": "abc-123",
  "numero_questao": 5,
  "disciplina": "Física",
  "enunciado": "Analise o gráfico de velocidade x tempo...",
  "alternativas": { "A": "...", "B": "...", "C": "...", "D": "...", "E": "..." },
  "resposta_correta": "B",
  "resolucao": "",
  
  // Campos relacionados a imagens
  "imagemUrl": "/uploads/images/prova-fisica_page_3.3.png",  // URL da imagem
  "pagina": 3,                                                 // Número da página no PDF
  "tem_imagem": true                                           // Flag (não salvo, inferido)
}
```

### Lógica de Associação

```javascript
const imageUrl = useImage 
  ? `/uploads/images/${baseName}_page_${pageNum}.${pageNum}.png` 
  : null;

const pageQuestions = questions.map((q, i) => ({
  ...q,
  imagemUrl: q.tem_imagem ? imageUrl : null,  // Só associa se Gemini marcou
  pagina: pageNum
}));
```

---

## 🎨 Exibição no Frontend

### Indicador Visual no Card

Questões com imagem mostram um badge **"IMG"** amarelo:

```
┌─────────────────────────────────────────────┐
│ 1  Analise o gráfico de velocidade... [IMG]│
│    Física | Cinemática                      │
│                                         95% ▼│
└─────────────────────────────────────────────┘
```

### Visualização Expandida

Ao expandir a questão:

```
┌─────────────────────────────────────────────┐
│ Enunciado:                                  │
│ Analise o gráfico de velocidade x tempo... │
│                                             │
│ ⚠️ Esta questão contém imagem/gráfico/tabela│
│ ┌─────────────────────────────────────────┐ │
│ │                                         │ │
│ │         [IMAGEM DO GRÁFICO]             │ │
│ │                                         │ │
│ └─────────────────────────────────────────┘ │
│ Página 3 do PDF original                    │
│                                             │
│ Alternativas:                               │
│ A) ...                                      │
│ B) ... ✓                                    │
│ C) ...                                      │
└─────────────────────────────────────────────┘
```

### Funcionalidades

- ✅ **Clique para ampliar** - Abre imagem em nova aba
- ✅ **Fallback** - Mostra "Imagem não disponível" se erro
- ✅ **Número da página** - Indica página do PDF original
- ✅ **Responsivo** - Imagem se ajusta ao container

---

## 🔧 Configuração

### Dependências Necessárias

**Backend (Node.js):**
```bash
npm install @google/generative-ai
```

**Sistema (Linux/Mac):**
```bash
# Ubuntu/Debian
sudo apt-get install poppler-utils

# macOS
brew install poppler

# Windows
# Baixar de: https://github.com/oschwartz10612/poppler-windows/releases
```

### Verificar Instalação

```bash
pdftoppm -v
# Deve mostrar: pdftoppm version X.X.X
```

---

## 📈 Estatísticas

### Quando Usar Imagens

| Tipo de Questão | Precisa Imagem? | Exemplo |
|-----------------|-----------------|---------|
| Texto puro | ❌ Não | "Qual a capital do Brasil?" |
| Com gráfico | ✅ Sim | "Analise o gráfico de temperatura..." |
| Com tabela | ✅ Sim | "Observe a tabela de vendas..." |
| Com mapa | ✅ Sim | "Identifique a região no mapa..." |
| Com diagrama | ✅ Sim | "No circuito elétrico abaixo..." |
| Equação simples | ❌ Não | "Resolva: 2x + 3 = 7" |
| Equação complexa | ✅ Sim | "Calcule: ∫₀^π sin(x)dx" |

### Tamanho das Imagens

- **Resolução**: 150 DPI (otimizado para texto)
- **Formato**: PNG (sem perda)
- **Tamanho médio**: 200-500 KB por página
- **Compressão**: Nível 9 (máximo)

---

## 🚀 Fluxo Completo

```
1. PDF enviado
   ↓
2. Processamento página por página
   ↓
3. Para cada página:
   ├─ Extrai texto com pdfjs
   ├─ Se texto < 50 chars → Converte para PNG
   ├─ Envia para Gemini Vision (texto OU imagem)
   ├─ Gemini analisa e marca "tem_imagem: true" se necessário
   ├─ Salva questões com imagemUrl
   └─ Próxima página
   ↓
4. Frontend exibe:
   ├─ Badge "IMG" no card
   ├─ Imagem na visualização expandida
   └─ Link para página original
```

---

## 🐛 Troubleshooting

### Imagem não aparece

**Problema:** Questão tem `imagemUrl` mas imagem não carrega

**Soluções:**
1. Verificar se arquivo existe em `uploads/images/`
2. Verificar permissões da pasta
3. Verificar se servidor está servindo `/uploads` corretamente
4. Verificar console do navegador para erros 404

### pdftoppm não encontrado

**Problema:** `Error: Command failed: pdftoppm`

**Solução:**
```bash
# Instalar poppler-utils
sudo apt-get install poppler-utils  # Linux
brew install poppler                # macOS
```

### Imagens muito grandes

**Problema:** Páginas PNG ocupam muito espaço

**Solução:**
```javascript
// Reduzir resolução (em geminiVisionParse.js)
const cmd = `pdftoppm -png -f ${pageNum} -l ${pageNum} -r 100 "${filePath}" "${outputPath}"`;
//                                                          ↑ 100 DPI ao invés de 150
```

### Gemini não detecta imagem

**Problema:** Questão tem gráfico mas `tem_imagem: false`

**Solução:**
- Melhorar o prompt do Gemini
- Aumentar resolução da imagem (150 → 200 DPI)
- Verificar qualidade do PDF original

---

## 📝 Exemplo Completo

### Questão com Imagem

```json
{
  "id": "q_vision_1777404749193_5",
  "fileId": "5ef14a31-262e-4367-b212-e68b2d73cf11",
  "numero_questao": 5,
  "disciplina": "Matemática",
  "assunto": "Geometria",
  "enunciado": "Observe o triângulo ABC representado no plano cartesiano. Qual é a área deste triângulo?",
  "alternativas": {
    "A": "12 unidades²",
    "B": "15 unidades²",
    "C": "18 unidades²",
    "D": "20 unidades²",
    "E": "24 unidades²"
  },
  "resposta_correta": "C",
  "resolucao": "Área = (base × altura) / 2 = (6 × 6) / 2 = 18",
  "imagemUrl": "/uploads/images/prova-matematica_page_5.5.png",
  "pagina": 5,
  "confidence": 0.95,
  "status": "pending",
  "createdAt": "2026-05-03T15:30:45.123Z"
}
```

### Visualização no Frontend

![Exemplo de questão com imagem](https://via.placeholder.com/800x400/1a1a2e/e94560?text=Quest%C3%A3o+com+Gr%C3%A1fico)

---

## 🎯 Boas Práticas

1. ✅ **Sempre verificar** se `imagemUrl` existe antes de exibir
2. ✅ **Adicionar fallback** para imagens que não carregam
3. ✅ **Comprimir imagens** se o espaço for limitado
4. ✅ **Fazer backup** da pasta `uploads/images/`
5. ✅ **Limpar imagens antigas** periodicamente (opcional)

---

## 🔮 Melhorias Futuras

- [ ] Compressão automática de imagens (WebP)
- [ ] Thumbnail para preview rápido
- [ ] Zoom in/out na imagem
- [ ] Anotações na imagem (desenhar, marcar)
- [ ] OCR adicional nas imagens (extrair texto de gráficos)
- [ ] Detecção de tipo de imagem (gráfico, tabela, mapa, etc.)

---

**Sistema de imagens implementado e funcionando! 🎉**
