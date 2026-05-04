# Changelog - QuestãoFlow

## [2.0.0] - 2026-05-04

### 🚀 Mudanças Principais

#### Processamento PDF Direto ao Gemini
- **BREAKING CHANGE**: Sistema agora envia páginas PDF diretamente ao Gemini ao invés de converter para PNG
- Elimina problema de imagens em branco geradas pelo canvas
- Melhor qualidade de extração (texto vetorial preservado)
- Renderização PNG apenas quando Gemini detecta imagens/gráficos na questão

#### Sistema de Notificações Toast
- Adicionado componente Toast para notificações visuais
- ToastProvider com contexto global
- Tipos: success, warning, error, info
- Animações suaves e auto-dismiss configurável
- Posicionamento fixo no canto superior direito

### ✨ Novas Funcionalidades

#### Extração de Páginas PDF
- Implementada função `extractPdfPage()` usando `pdf-lib`
- Extrai páginas individuais como PDFs separados
- Arquivos temporários salvos em `uploads/temp_pdfs/`
- Limpeza automática após processamento

#### Detecção Inteligente de Imagens
- Gemini analisa PDF e detecta elementos visuais
- Retorna coordenadas percentuais da imagem
- Sistema salva PNG apenas se `tem_imagem: true`
- Recorte automático de regiões específicas

#### Rotação de Chaves Gemini
- Sistema de fallback automático entre múltiplas chaves
- Detecção de rate limit (429) com bloqueio progressivo
- Round-robin entre chaves disponíveis
- Logs detalhados de uso de cada chave

### 🔧 Melhorias

#### Performance
- Redução de uso de memória (não renderiza todas as páginas)
- Processamento sequencial com delay de 15s entre páginas
- Upload otimizado: inline para PDFs <20MB, File API para maiores

#### Logs
- Logs mais detalhados com emojis (✓, ✗, →, ⚠️)
- Indicação clara de qual chave está sendo usada
- Tempo de bloqueio exibido quando rate limit atingido
- Progresso salvo em JSON após cada página

#### Estrutura de Arquivos
```
uploads/
├── temp_pdfs/              # PDFs temporários (limpos automaticamente)
│   └── arquivo_page_X.pdf
└── images/                 # Imagens (apenas se tem_imagem=true)
    ├── arquivo_page_X.png  # Página completa
    └── arquivo_page_X_qY_crop.png  # Recorte da questão
```

### 🐛 Correções

- Corrigido problema de canvas gerando imagens em branco
- Corrigido erro de conversão PNG em sistemas Windows
- Corrigido bloqueio de chaves não sendo respeitado
- Corrigido fallback de modelos Gemini

### 📚 Documentação

- Adicionado `docs/PROCESSAMENTO_PDF_DIRETO.md`
- Documentação completa do novo fluxo de processamento
- Exemplos de logs e troubleshooting
- Guia de configuração de múltiplas chaves

### 🔄 Dependências

- Adicionada: `pdf-lib` - extração de páginas PDF
- Mantida: `sharp` - manipulação de imagens
- Mantida: `pdfjs-dist` - leitura de metadados PDF
- Removida dependência: `poppler` (pdftoppm)

### ⚠️ Breaking Changes

1. **Conversão PNG removida como padrão**
   - Antes: Todas as páginas eram convertidas para PNG
   - Agora: Apenas páginas com imagens detectadas são convertidas

2. **Estrutura de arquivos alterada**
   - Novo diretório: `uploads/temp_pdfs/`
   - Imagens agora em: `uploads/images/`

3. **Modelo Gemini padrão**
   - Modelo principal: `gemini-2.5-flash`
   - Fallback: `gemini-1.5-pro`

### 🔐 Segurança

- Chaves Gemini armazenadas em SQLite com criptografia
- Máscaras de chaves em logs (mostra apenas 4 primeiros e 4 últimos caracteres)
- Limpeza automática de arquivos temporários

### 📊 Limites e Rate Limiting

- **Free Tier**: 20 requisições/dia por chave no gemini-2.5-flash
- **Bloqueio progressivo**: 2min, 4min, 6min... até 30min
- **Desbloqueio automático**: Quando tempo de bloqueio expira
- **Múltiplas chaves**: Sistema rotaciona automaticamente

### 🛠️ Scripts Utilitários

- `unblock-keys.js` - Desbloqueia manualmente todas as chaves
- Uso: `node unblock-keys.js`

### 📝 Notas de Upgrade

Para atualizar de versões anteriores:

1. Instale nova dependência:
   ```bash
   npm install pdf-lib
   ```

2. Crie diretórios necessários:
   ```bash
   mkdir -p uploads/temp_pdfs
   mkdir -p uploads/images
   ```

3. Reinicie o servidor:
   ```bash
   npm run dev
   ```

4. Adicione múltiplas chaves Gemini em `/gemini-keys` para melhor performance

### 🎯 Próximos Passos

- [ ] Sistema de notificações toast completo na interface
- [ ] Dashboard com estatísticas de uso de chaves
- [ ] Exportação de questões em múltiplos formatos
- [ ] Suporte a outros modelos de IA (Claude, GPT-4)
- [ ] Processamento em lote de múltiplos PDFs

---

## [1.0.0] - 2026-04-29

### Versão Inicial
- Sistema básico de extração de questões
- Suporte a OCR com Tesseract
- Integração inicial com Gemini Vision
- Interface web com React
- Armazenamento em JSON
