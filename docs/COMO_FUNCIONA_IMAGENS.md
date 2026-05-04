# 🖼️ Como Funciona o Sistema de Imagens

## 📌 **Realidade do Sistema**

O QuestãoFlow **NÃO extrai imagens individuais** de cada questão. Em vez disso, ele:

1. ✅ **Detecta** quando uma questão contém imagem (via Gemini Vision)
2. ✅ **Salva a página inteira** como PNG
3. ✅ **Associa** a página à questão que tem imagem
4. ✅ **Descreve** o tipo e posição da imagem

---

## 🔍 **Fluxo Completo**

### **Passo 1: Processamento da Página**

```
PDF Página 3:
├─ Questão 5: "Calcule a área..." (sem imagem)
├─ Questão 6: "Analise o gráfico..." (COM GRÁFICO) ← tem_imagem: true
└─ Questão 7: "Qual a capital..." (sem imagem)
```

### **Passo 2: Gemini Vision Analisa**

```json
{
  "questions": [
    {
      "numero_questao": 5,
      "enunciado": "Calcule a área...",
      "tem_imagem": false
    },
    {
      "numero_questao": 6,
      "enunciado": "Analise o gráfico...",
      "tem_imagem": true,
      "descricao_imagem": "gráfico de barras mostrando vendas mensais",
      "posicao_imagem": "acima do enunciado"
    },
    {
      "numero_questao": 7,
      "enunciado": "Qual a capital...",
      "tem_imagem": false
    }
  ]
}
```

### **Passo 3: Sistema Salva a Página**

```bash
# Detectou tem_imagem: true na questão 6
# Converte página 3 inteira para PNG

uploads/images/prova-matematica_page_3.3.png
```

### **Passo 4: Associação**

```json
{
  "numero_questao": 6,
  "enunciado": "Analise o gráfico...",
  "imagemUrl": "/uploads/images/prova-matematica_page_3.3.png",
  "descricao_imagem": "gráfico de barras mostrando vendas mensais",
  "posicao_imagem": "acima do enunciado",
  "pagina": 3
}
```

---

## 🎯 **O Que o Usuário Vê**

### **No Card da Questão:**
```
┌─────────────────────────────────────────────┐
│ 6  Analise o gráfico de vendas...     [IMG]│
│    Matemática | Estatística                 │
└─────────────────────────────────────────────┘
```

### **Ao Expandir:**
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
│ │    [IMAGEM DA PÁGINA 3 INTEIRA]         │ │
│ │                                         │ │
│ │  (Mostra questões 5, 6 e 7)             │ │
│ │                                         │ │
│ └─────────────────────────────────────────┘ │
│ Página 3 do PDF original                    │
│                                             │
│ Alternativas:                               │
│ A) 1000 unidades                            │
│ B) 1500 unidades ✓                          │
└─────────────────────────────────────────────┘
```

---

## ⚠️ **Limitações**

### **1. Página Inteira, Não Imagem Isolada**

❌ **NÃO faz:**
- Recortar apenas o gráfico
- Extrair só a tabela
- Isolar a figura

✅ **FAZ:**
- Salva a página completa
- Indica onde a imagem está
- Descreve o tipo de imagem

### **2. Múltiplas Questões com Imagem na Mesma Página**

```
Página 5:
├─ Questão 10: "Observe o mapa..." (COM MAPA)
└─ Questão 11: "Analise a tabela..." (COM TABELA)

Resultado:
- Ambas apontam para: página_5.png
- Cada uma tem sua descrição
- Cada uma indica sua posição
```

### **3. Dependência do Gemini**

O sistema depende do Gemini Vision para:
- ✅ Detectar que há imagem
- ✅ Descrever o tipo de imagem
- ✅ Indicar a posição

Se o Gemini não detectar, a imagem não será salva.

---

## 💡 **Por Que Funciona Assim?**

### **Vantagens:**

1. ✅ **Simples e Confiável**
   - Não precisa de OCR complexo
   - Não precisa detectar bordas
   - Não precisa segmentar imagens

2. ✅ **Contexto Completo**
   - Usuário vê a página inteira
   - Pode ver questões vizinhas
   - Mantém layout original

3. ✅ **Rápido**
   - Uma conversão por página
   - Não precisa processar cada imagem
   - Menos requisições ao Gemini

### **Desvantagens:**

1. ❌ **Imagem Não Isolada**
   - Mostra página inteira
   - Pode confundir com outras questões
   - Arquivo maior

2. ❌ **Múltiplas Questões**
   - Mesma imagem para várias questões
   - Usuário precisa localizar visualmente

---

## 🚀 **Melhorias Futuras Possíveis**

### **Opção 1: Recorte Manual**
- Usuário clica e seleciona área da imagem
- Sistema salva recorte específico
- Associa à questão

### **Opção 2: Detecção Automática de Regiões**
- Usar biblioteca de visão computacional
- Detectar bordas de imagens/gráficos
- Recortar automaticamente
- **Complexidade:** Alta

### **Opção 3: Coordenadas do Gemini**
- Pedir ao Gemini coordenadas (x, y, width, height)
- Recortar baseado nas coordenadas
- **Problema:** Gemini nem sempre retorna coordenadas precisas

### **Opção 4: Manter Como Está**
- Sistema funcional e simples
- Usuário consegue visualizar
- Descrição ajuda a localizar
- **Recomendado para MVP** ✅

---

## 📊 **Dados Salvos**

### **Estrutura JSON:**

```json
{
  "id": "q_123",
  "numero_questao": 6,
  "enunciado": "Analise o gráfico de vendas...",
  "alternativas": {...},
  "resposta_correta": "B",
  
  // Campos de imagem
  "imagemUrl": "/uploads/images/prova_page_3.3.png",
  "descricao_imagem": "gráfico de barras mostrando vendas mensais",
  "posicao_imagem": "acima do enunciado",
  "pagina": 3
}
```

### **Campos:**

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `imagemUrl` | string | URL da página PNG |
| `descricao_imagem` | string | Tipo/descrição da imagem |
| `posicao_imagem` | string | Onde está na página |
| `pagina` | number | Número da página no PDF |

---

## 🎓 **Exemplo Real**

### **PDF de Matemática - Página 7:**

```
┌─────────────────────────────────────────────┐
│ 15. Calcule o perímetro do triângulo...    │
│                                             │
│ 16. Observe o gráfico abaixo:               │
│                                             │
│     [GRÁFICO: Função f(x) = x²]             │
│                                             │
│     Qual o valor de f(3)?                   │
│     A) 6    B) 9    C) 12    D) 15          │
│                                             │
│ 17. Qual a capital da França?               │
└─────────────────────────────────────────────┘
```

### **Gemini Detecta:**

```json
{
  "numero_questao": 16,
  "tem_imagem": true,
  "descricao_imagem": "gráfico da função quadrática f(x) = x²",
  "posicao_imagem": "entre o enunciado e as alternativas"
}
```

### **Sistema Salva:**

```bash
uploads/images/prova-matematica_page_7.7.png
```

### **Usuário Vê:**

```
Questão 16 [IMG]
⚠️ Esta questão contém: gráfico da função quadrática f(x) = x²
📍 Posição: entre o enunciado e as alternativas

[IMAGEM DA PÁGINA 7 COMPLETA]
(Mostra questões 15, 16 e 17)

Página 7 do PDF original
```

---

## ✅ **Conclusão**

O sistema **funciona bem** para o propósito:

1. ✅ Detecta questões com imagens
2. ✅ Salva contexto visual completo
3. ✅ Descreve o tipo de imagem
4. ✅ Indica onde procurar
5. ✅ Simples e confiável

**Não é perfeito**, mas é **funcional e prático** para um MVP.

Para melhorias futuras, considere:
- Recorte manual pelo usuário
- Detecção automática de regiões (complexo)
- Manter como está (recomendado)

---

**Sistema documentado e funcionando! 📚**
