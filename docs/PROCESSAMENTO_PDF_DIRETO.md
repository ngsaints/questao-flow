# Processamento de PDF Direto ao Gemini

## Mudança de Arquitetura

### Problema Anterior
- Sistema tentava converter páginas PDF para PNG usando canvas
- Canvas estava gerando imagens em branco
- Gemini recebia imagens vazias e não encontrava questões

### Solução Implementada
- **Envio direto de páginas PDF ao Gemini** ao invés de conversão para PNG
- Usa biblioteca `pdf-lib` para extrair páginas individuais
- Gemini processa PDF nativamente com melhor qualidade

## Fluxo de Processamento

### 1. Extração de Página
```javascript
// Extrai página específica como PDF separado
const pagePdfPath = await extractPdfPage(filePath, pageNum, outputPath);
```

- Usa `pdf-lib` para copiar apenas a página desejada
- Cria PDF temporário com uma única página
- Arquivo salvo em `uploads/temp_pdfs/`

### 2. Upload ao Gemini
```javascript
// Faz upload do PDF da página
const pdfPart = await uploadFileToGemini(genAI, extractedPdfPath, 'application/pdf');
```

- Gemini File API aceita PDFs até 20MB inline
- PDFs maiores usam upload via File API
- Gemini processa PDF nativamente

### 3. Detecção de Imagens
- Gemini analisa o PDF e detecta elementos visuais
- Retorna `tem_imagem: true` se houver gráficos/tabelas/diagramas
- Fornece coordenadas percentuais da imagem

### 4. Salvamento de Imagens (Condicional)
- **Apenas se** Gemini detectar `tem_imagem: true`
- Renderiza a página como PNG usando canvas real
- Salva em `uploads/images/` para referência visual
- Recorta região específica se coordenadas fornecidas

## Vantagens

### ✅ Qualidade
- Gemini processa PDF original sem perda de qualidade
- Texto vetorial preservado (não rasterizado)
- Melhor detecção de elementos visuais

### ✅ Performance
- Não precisa renderizar todas as páginas
- Apenas páginas com imagens são convertidas para PNG
- Reduz uso de memória e CPU

### ✅ Confiabilidade
- Elimina problema de canvas gerando imagens em branco
- Gemini tem suporte nativo para PDF
- Menos pontos de falha no pipeline

## Estrutura de Arquivos

```
uploads/
├── temp_pdfs/              # PDFs temporários (1 página cada)
│   ├── arquivo_page_1.pdf
│   ├── arquivo_page_2.pdf
│   └── ...
└── images/                 # Imagens salvas (apenas se tem_imagem=true)
    ├── arquivo_page_1.png  # Página completa
    ├── arquivo_page_1_q1_crop.png  # Recorte da questão 1
    └── ...
```

## Limpeza Automática

- PDFs temporários são deletados após processamento de cada página
- Diretório `temp_pdfs/` é limpo ao final do processamento
- Imagens em `images/` são mantidas para referência

## Rate Limiting

- **15 segundos** entre páginas (Free Tier: 5 req/min)
- Sistema de rotação de chaves automático
- Detecção de quota exceeded (429)
- Bloqueio progressivo de chaves com rate limit

## Exemplo de Resposta do Gemini

```json
{
  "questions": [
    {
      "numero_questao": 1,
      "disciplina": "Física",
      "enunciado": "Analise o gráfico de velocidade x tempo...",
      "tem_imagem": true,
      "descricao_imagem": "gráfico de velocidade x tempo mostrando movimento uniformemente variado",
      "posicao_imagem": "acima do enunciado, centralizado",
      "coordenadas_imagem": {
        "x": 20,
        "y": 30,
        "width": 60,
        "height": 25
      },
      "alternativas": {
        "A": "10 m/s²",
        "B": "15 m/s²",
        "C": "20 m/s²",
        "D": "25 m/s²",
        "E": "30 m/s²"
      },
      "resposta_correta": "C"
    }
  ]
}
```

## Logs de Processamento

```
[GeminiVision] Processando 8 páginas
[GeminiVision] Chaves disponíveis: 2
[PDFExtract] Extraindo página 1 de arquivo.pdf...
[PDFExtract] ✓ Página 1 extraída: temp_pdfs/arquivo_page_1.pdf
[GeminiVision] Enviando página 1 como PDF ao Gemini...
[GeminiVision] Página 1: 5 questões
[GeminiVision] Questão com imagem detectada na página 1, salvando página como imagem...
[GeminiVision] ✓ Página 1 salva como imagem
[GeminiVision] ✓ Recorte criado para questão 3
[GeminiVision] ✓ Arquivo temporário removido
[GeminiVision] Aguardando 15s antes da próxima página...
```

## Configuração

Nenhuma configuração adicional necessária. O sistema:
- Detecta automaticamente se há chaves Gemini configuradas
- Cria diretórios necessários automaticamente
- Gerencia limpeza de arquivos temporários

## Troubleshooting

### Erro: "Nenhuma chave disponível"
- Adicione chaves em http://localhost:5173/gemini-keys
- Verifique se chaves estão habilitadas
- Aguarde desbloqueio se atingiu rate limit

### Erro: "Quota exceeded"
- Sistema para automaticamente ao detectar 429
- Aguarde 15 minutos ou adicione mais chaves
- Chaves são bloqueadas progressivamente (2min, 4min, 6min...)

### Imagens não aparecem
- Verifique se Gemini retornou `tem_imagem: true`
- Verifique logs para erros de renderização
- Imagens só são salvas se detectadas pelo Gemini
