# ✂️ Recorte Automático de Imagens

## 🎯 **Nova Funcionalidade Implementada**

O sistema agora **isola automaticamente** as imagens de cada questão usando:

1. ✅ **Gemini Vision** fornece coordenadas da imagem
2. ✅ **Sharp** recorta a região específica
3. ✅ **Salva dois arquivos**: recorte + página completa
4. ✅ **Frontend** mostra o recorte com link para página completa

---

## 🔄 **Fluxo Completo**

### **1. Gemini Vision Detecta e Localiza**

```json
{
  "numero_questao": 6,
  "enunciado": "Analise o gráfico de vendas...",
  "tem_imagem": true,
  "descricao_imagem": "gráfico de barras mostrando vendas mensais",
  "posicao_imagem": "acima do enunciado",
  "coordenadas_imagem": {
    "x": 20,      // 20% da esquerda
    "y": 30,      // 30% do topo
    "width": 60,  // 60% de largura
    "height": 25  // 25% de altura
  }
}
```

### **2. Sistema Salva Página Completa**

```bash
uploads/images/prova-matematica_page_3.3.png
```

### **3. Sistema Recorta a Região**

```javascript
// Converte % para pixels
const imgWidth = 1240px;  // Largura da página
const imgHeight = 1754px; // Altura da página

const left = (20 / 100) * 1240 = 248px
const top = (30 / 100) * 1754 = 526px
const width = (60 / 100) * 1240 = 744px
const height = (25 / 100) * 1754 = 438px

// Recorta usando Sharp
sharp(pagina_completa.png)
  .extract({ left: 248, top: 526, width: 744, height: 438 })
  .toFile(recorte.png)
```

### **4. Arquivos Salvos**

```bash
uploads/images/
├── prova-matematica_page_3.3.png           # Página completa
└── prova-matematica_page_3_q6_crop.png     # Recorte da questão 6
```

### **5. Dados da Questão**

```json
{
  "numero_questao": 6,
  "imagemUrl": "/uploads/images/prova-matematica_page_3_q6_crop.png",
  "imagemUrl_completa": "/uploads/images/prova-matematica_page_3.3.png",
  "descricao_imagem": "gráfico de barras mostrando vendas mensais",
  "posicao_imagem": "acima do enunciado",
  "coordenadas_imagem": {"x": 20, "y": 30, "width": 60, "height": 25},
  "pagina": 3
}
```

---

## 🎨 **Visualização no Frontend**

### **Card da Questão:**
```
┌─────────────────────────────────────────────┐
│ 6  Analise o gráfico de vendas...     [IMG]│
│    Matemática | Estatística                 │
└─────────────────────────────────────────────┘
```

### **Questão Expandida:**
```
┌─────────────────────────────────────────────┐
│ Enunciado:                                  │
│ Analise o gráfico de vendas mensais...     │
│                                             │
│ ⚠️ Esta questão contém: gráfico de barras  │
│    mostrando vendas mensais                 │
│ 📍 Posição: acima do enunciado              │
│                                             │
│ ┌─────────────────────────────────────────┐ │
│ │                                         │ │
│ │    [APENAS O GRÁFICO RECORTADO]         │ │
│ │                                         │ │
│ └─────────────────────────────────────────┘ │
│ 🔗 Ver página completa                      │
│ Página 3 do PDF original                    │
│                                             │
│ Alternativas:                               │
│ A) 1000 unidades                            │
│ B) 1500 unidades ✓                          │
└─────────────────────────────────────────────┘
```

---

## 🔧 **Tecnologias Usadas**

### **Sharp (Node.js)**

Biblioteca de processamento de imagens de alta performance:

```javascript
import sharp from 'sharp';

// Recorta região específica
await sharp('input.png')
  .extract({
    left: 248,   // pixels da esquerda
    top: 526,    // pixels do topo
    width: 744,  // largura em pixels
    height: 438  // altura em pixels
  })
  .toFile('output.png');
```

**Vantagens:**
- ✅ Rápido (usa libvips)
- ✅ Suporta PNG, JPEG, WebP
- ✅ Não precisa de dependências externas
- ✅ Funciona em Windows, Linux, macOS

---

## 📊 **Coordenadas Percentuais**

### **Por Que Usar %?**

PDFs podem ter diferentes resoluções quando convertidos para PNG:
- 150 DPI → 1240x1754px
- 300 DPI → 2480x3508px

Usando **porcentagens**, as coordenadas funcionam em qualquer resolução.

### **Sistema de Coordenadas:**

```
(0,0) ─────────────────────── (100,0)
  │                              │
  │     (x, y)                   │
  │       ┌──────────┐           │
  │       │  width   │           │
  │       │  height  │           │
  │       └──────────┘           │
  │                              │
(0,100) ───────────────────── (100,100)
```

### **Exemplos:**

| Posição | x | y | width | height |
|---------|---|---|-------|--------|
| Topo esquerdo | 0 | 0 | 40 | 30 |
| Centro | 25 | 35 | 50 | 30 |
| Topo direito | 60 | 0 | 40 | 30 |
| Base esquerdo | 0 | 70 | 40 | 30 |
| Página inteira | 0 | 0 | 100 | 100 |

---

## 🛡️ **Tratamento de Erros**

### **1. Coordenadas Fora dos Limites**

```javascript
// Garante que coordenadas estão dentro da imagem
const safeLeft = Math.max(0, Math.min(left, imgWidth - 1));
const safeTop = Math.max(0, Math.min(top, imgHeight - 1));
const safeWidth = Math.min(width, imgWidth - safeLeft);
const safeHeight = Math.min(height, imgHeight - safeTop);
```

### **2. Gemini Não Fornece Coordenadas**

```javascript
if (q.tem_imagem && q.coordenadas_imagem) {
  // Recorta
} else if (q.tem_imagem) {
  // Usa página completa
}
```

### **3. Erro ao Recortar**

```javascript
try {
  await cropImageRegion(fullPagePath, coords, cropPath);
} catch (cropErr) {
  console.error('Erro ao recortar:', cropErr.message);
  // Mantém página completa como fallback
}
```

---

## 📈 **Comparação: Antes vs Depois**

### **Antes (Página Completa):**

```
Arquivo: prova_page_3.png (500 KB)
Conteúdo: Questões 5, 6 e 7
Problema: Usuário precisa localizar visualmente
```

### **Depois (Recorte Automático):**

```
Arquivo 1: prova_page_3_q6_crop.png (80 KB)
Conteúdo: Apenas o gráfico da questão 6
Vantagem: Foco direto na imagem relevante

Arquivo 2: prova_page_3.png (500 KB)
Conteúdo: Página completa (backup)
Vantagem: Contexto completo disponível
```

---

## 🎯 **Casos de Uso**

### **Caso 1: Questão com Gráfico**

```
Gemini detecta:
- tem_imagem: true
- descricao: "gráfico de linhas"
- coordenadas: {x: 10, y: 20, width: 80, height: 40}

Sistema:
1. Salva página completa
2. Recorta região do gráfico
3. Mostra recorte no frontend
4. Link para página completa disponível
```

### **Caso 2: Questão com Tabela**

```
Gemini detecta:
- tem_imagem: true
- descricao: "tabela de dados"
- coordenadas: {x: 5, y: 30, width: 90, height: 50}

Sistema:
1. Salva página completa
2. Recorta região da tabela
3. Mostra recorte no frontend
```

### **Caso 3: Múltiplas Imagens na Mesma Página**

```
Página 5:
- Questão 10: mapa (x:10, y:10, w:40, h:30)
- Questão 11: gráfico (x:10, y:50, w:40, h:30)

Sistema cria:
- prova_page_5.png (página completa)
- prova_page_5_q10_crop.png (só o mapa)
- prova_page_5_q11_crop.png (só o gráfico)
```

---

## 🔍 **Logs do Sistema**

```bash
[GeminiVision] Página 3: 3 questões
[GeminiVision] Questão com imagem detectada na página 3, salvando imagem...
[GeminiVision] Imagem salva retroativamente: uploads/images/prova_page_3.3.png
[ImageCrop] Recorte salvo: uploads/images/prova_page_3_q6_crop.png (744x438px)
[GeminiVision] Recorte criado para questão 6: prova_page_3_q6_crop.png
```

---

## ⚙️ **Configuração**

### **Dependências:**

```bash
npm install sharp
```

### **Resolução da Conversão:**

```javascript
// Em geminiVisionParse.js
const cmd = `pdftoppm -png -f ${pageNum} -l ${pageNum} -r 150 "${filePath}" "${outputPath}"`;
//                                                          ↑ 150 DPI (padrão)
```

**Opções:**
- 150 DPI: Boa qualidade, arquivos menores (recomendado)
- 300 DPI: Alta qualidade, arquivos maiores
- 72 DPI: Baixa qualidade, arquivos muito pequenos

---

## 🚀 **Melhorias Futuras**

### **1. Ajuste Manual de Coordenadas**
- Interface para usuário ajustar recorte
- Drag & drop para redimensionar
- Salvar coordenadas ajustadas

### **2. Detecção Automática de Bordas**
- Usar OpenCV para detectar imagens
- Não depender do Gemini para coordenadas
- Mais preciso

### **3. Múltiplas Imagens por Questão**
- Questão com 2+ imagens
- Array de coordenadas
- Múltiplos recortes

### **4. Compressão Inteligente**
- WebP para recortes (menor tamanho)
- PNG para página completa (qualidade)
- Economia de espaço

---

## 📝 **Exemplo Completo**

### **PDF Original:**
```
Página 7 - Matemática
┌─────────────────────────────────────────────┐
│ 15. Calcule o perímetro...                  │
│                                             │
│ 16. Observe o gráfico:                      │
│     ┌─────────────────┐                     │
│     │  [GRÁFICO]      │                     │
│     │  f(x) = x²      │                     │
│     └─────────────────┘                     │
│     Qual f(3)?                              │
│     A) 6  B) 9  C) 12  D) 15                │
│                                             │
│ 17. Qual a capital...                       │
└─────────────────────────────────────────────┘
```

### **Gemini Responde:**
```json
{
  "numero_questao": 16,
  "tem_imagem": true,
  "descricao_imagem": "gráfico da função f(x) = x²",
  "posicao_imagem": "entre enunciado e alternativas",
  "coordenadas_imagem": {"x": 15, "y": 35, "width": 40, "height": 20}
}
```

### **Sistema Cria:**
```bash
uploads/images/
├── prova_page_7.7.png              # 500 KB - Página completa
└── prova_page_7_q16_crop.png       # 60 KB - Só o gráfico
```

### **Usuário Vê:**
- **Recorte limpo** do gráfico
- **Link** para ver página completa
- **Descrição** do que é a imagem
- **Posição** onde estava no PDF

---

## ✅ **Conclusão**

O sistema agora **isola automaticamente** as imagens das questões:

1. ✅ **Gemini Vision** fornece coordenadas precisas
2. ✅ **Sharp** recorta a região específica
3. ✅ **Dois arquivos** salvos (recorte + completa)
4. ✅ **Frontend** mostra recorte com contexto
5. ✅ **Fallback** para página completa se erro

**Resultado:** Experiência muito melhor para o usuário! 🎉
