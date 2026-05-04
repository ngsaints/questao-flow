# 🚀 Como Usar o QuestãoFlow

## 📝 Passo a Passo Completo

### 1️⃣ Instalar Dependências

```bash
# Backend
npm install

# Frontend
cd client
npm install
cd ..
```

### 2️⃣ Iniciar os Servidores

```bash
# Terminal 1 - Backend (porta 3001)
npm run dev

# Terminal 2 - Frontend (porta 5173)
cd client
npm run dev
```

### 3️⃣ Configurar Chave Gemini

#### Obter a Chave
1. Acesse: https://aistudio.google.com/app/apikey
2. Faça login com sua conta Google
3. Clique em "Create API Key"
4. Copie a chave (formato: `AIzaSy...`)

#### Adicionar no Sistema
1. Abra: http://localhost:5173/gemini-keys
2. Clique em **"Adicionar Chave"**
3. Preencha:
   - **Nome:** "Minha Chave Principal"
   - **API Key:** Cole a chave copiada
4. Clique em **"Adicionar"**

✅ **Pronto!** A chave está salva no banco SQLite

### 4️⃣ Processar um PDF

1. Acesse: http://localhost:5173/upload
2. Clique em **"Escolher Arquivo"**
3. Selecione um PDF com questões
4. Preencha os metadados (opcional):
   - Prova
   - Ano
   - Instituição
   - Área
5. Clique em **"Upload"**
6. Aguarde o processamento (você verá o progresso em tempo real)

### 5️⃣ Ver Resultados

1. Após o processamento, clique em **"Ver Resultados"**
2. Você verá:
   - ✅ Questões extraídas
   - 📊 Número da questão
   - 📚 Disciplina
   - 📝 Enunciado
   - 🔤 Alternativas (A, B, C, D, E)
   - ✔️ Resposta correta
   - 🖼️ Imagens (se houver)

## 🔑 Gerenciamento de Chaves

### Por que múltiplas chaves?

O Google Gemini tem limites de requisições por minuto. Com múltiplas chaves:
- ✅ Evita rate limits
- ✅ Processa mais rápido
- ✅ Rotação automática
- ✅ Bloqueio inteligente

### Como adicionar mais chaves

1. Crie mais chaves no Google AI Studio
2. Adicione cada uma em: http://localhost:5173/gemini-keys
3. O sistema rotaciona automaticamente

### Monitoramento

Na página `/gemini-keys` você vê:
- 📊 **Total de requisições** por chave
- ✅ **Taxa de sucesso**
- ⚠️ **Rate limits** atingidos
- ❌ **Erros consecutivos**
- 🔒 **Status de bloqueio**
- 🕐 **Última utilização**

## 📂 Estrutura de Dados

### Banco SQLite
- **Localização:** `data/questao-flow.db`
- **Tabela:** `gemini_keys`
- **Gerenciamento:** Apenas via interface web

### Arquivos JSON
- `data/files.json` - Registro de PDFs enviados
- `data/questions.json` - Questões extraídas
- `data/progress_*.json` - Progresso de processamento

### Uploads
- `uploads/*.pdf` - PDFs enviados
- `uploads/images/*.png` - Páginas convertidas em imagem

## 🎯 Funcionalidades

### ✅ Extração Inteligente
- OCR via Gemini Vision (prioridade)
- Processamento página por página
- Detecção automática de imagens
- Fallback para Tesseract (se necessário)

### ✅ Progresso em Tempo Real
- Atualização a cada 2 segundos
- Mostra página atual
- Percentual de conclusão
- Questões extraídas
- Tempo decorrido

### ✅ Rotação de Chaves
- Round-robin automático
- Bloqueio temporário em rate limit
- Desbloqueio automático
- Estatísticas detalhadas

### ✅ Interface Moderna
- React 19 + Vite
- Design responsivo
- Feedback visual
- Navegação intuitiva

## 🐛 Problemas Comuns

### "Nenhuma chave configurada"
**Causa:** Não há chaves no banco  
**Solução:** Adicione uma chave em `/gemini-keys`

### "API key not valid"
**Causa:** Chave inválida ou expirada  
**Solução:** Verifique a chave no Google AI Studio

### "Todas as chaves bloqueadas"
**Causa:** Rate limit em todas as chaves  
**Solução:** 
- Aguarde o desbloqueio (2-30 minutos)
- Adicione mais chaves

### "Arquivo não encontrado"
**Causa:** Caminho do PDF incorreto  
**Solução:** Faça novo upload do arquivo

### Processamento travado
**Causa:** Erro na API ou timeout  
**Solução:** 
- Verifique os logs do backend
- Tente reprocessar
- Adicione mais chaves

## 📊 Logs

### Backend
```bash
# Ver logs em tempo real
tail -f logs/combined.log

# Ver apenas erros
tail -f logs/error.log
```

### Console do Navegador
- Abra DevTools (F12)
- Aba "Console"
- Veja requisições e respostas

## 🔧 Configurações Avançadas

### Variáveis de Ambiente (.env)
```env
PORT=3001
NODE_ENV=development
```

### Modelos Gemini
O sistema tenta automaticamente:
1. `gemini-2.5-flash` (padrão)
2. `gemini-2.0-flash` (fallback)

### Timeout de Bloqueio
- Rate limit: 2min → 4min → 6min (máx 30min)
- Erros consecutivos: 5 minutos

## 📚 Documentação Adicional

- [SPEC.md](SPEC.md) - Especificação completa
- [SQLITE_MIGRATION.md](docs/SQLITE_MIGRATION.md) - Migração SQLite
- [GEMINI_KEY_ROTATION.md](docs/GEMINI_KEY_ROTATION.md) - Sistema de rotação
- [IMAGENS_QUESTOES.md](docs/IMAGENS_QUESTOES.md) - Detecção de imagens

## 🆘 Suporte

Se encontrar problemas:
1. Verifique os logs
2. Consulte a documentação
3. Abra uma issue no GitHub
4. Verifique se as chaves estão válidas

## 🎉 Pronto!

Agora você pode:
- ✅ Processar PDFs com questões
- ✅ Extrair automaticamente via Gemini Vision
- ✅ Gerenciar múltiplas chaves API
- ✅ Ver progresso em tempo real
- ✅ Visualizar resultados com imagens
