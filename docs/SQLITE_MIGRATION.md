# Migração para SQLite - API Keys

## 📋 Resumo

As chaves API do Gemini agora são armazenadas em **SQLite** ao invés de arquivos JSON, proporcionando:

- ✅ Melhor integridade de dados
- ✅ Consultas mais eficientes
- ✅ Controle transacional
- ✅ Estatísticas em tempo real
- ✅ Gerenciamento exclusivo via interface web

## 🗄️ Estrutura do Banco

**Arquivo:** `data/questao-flow.db`

**Tabela:** `gemini_keys`

```sql
CREATE TABLE gemini_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  enabled INTEGER DEFAULT 1,
  added_at TEXT DEFAULT (datetime('now')),
  total_requests INTEGER DEFAULT 0,
  successful_requests INTEGER DEFAULT 0,
  failed_requests INTEGER DEFAULT 0,
  rate_limit_hits INTEGER DEFAULT 0,
  last_used TEXT,
  last_rate_limit_at TEXT,
  is_blocked INTEGER DEFAULT 0,
  block_until INTEGER,
  consecutive_errors INTEGER DEFAULT 0
)
```

## 🔧 Como Usar

### 1. Adicionar Chaves via Interface Web

1. Acesse: http://localhost:5173/gemini-keys
2. Clique em "Adicionar Chave"
3. Preencha:
   - **Nome:** Ex: "Chave Principal", "Backup 1"
   - **API Key:** Sua chave do Google AI Studio
4. Clique em "Adicionar"

### 2. Gerenciar Chaves

Na interface você pode:
- ✅ **Habilitar/Desabilitar** chaves
- ❌ **Remover** chaves
- 📊 **Ver estatísticas** em tempo real
- 🔄 **Resetar estatísticas**

### 3. Monitoramento

O sistema exibe:
- Total de requisições
- Taxa de sucesso
- Rate limits atingidos
- Erros consecutivos
- Status de bloqueio
- Última utilização

## 🔄 Sistema de Rotação

O `GeminiKeyManager` agora:

1. **Carrega chaves do SQLite** na inicialização
2. **Rotaciona automaticamente** entre chaves disponíveis (round-robin)
3. **Bloqueia chaves** temporariamente em caso de:
   - Rate limit (429): 2min → 4min → 6min (máx 30min)
   - 3 erros consecutivos: 5 minutos
4. **Desbloqueia automaticamente** após timeout
5. **Registra estatísticas** de cada requisição

## 📁 Arquivos Modificados

### Novos Arquivos
- `server/utils/database.js` - Inicialização do SQLite
- `docs/SQLITE_MIGRATION.md` - Esta documentação

### Arquivos Atualizados
- `server/utils/geminiKeyManager.js` - Reescrito para usar SQLite
- `server/routes/gemini-keys.js` - Atualizado para usar `id` ao invés de `index`
- `server/utils/geminiVisionParse.js` - Atualizado para usar `keyId`
- `client/src/pages/GeminiKeys.jsx` - Atualizado para usar `id`

### Arquivos Deprecados
- `data/config.json` - Não é mais usado para API keys
- `data/gemini-keys.json` - Substituído pelo SQLite

## ⚠️ Importante

- **Não edite** `data/config.json` para adicionar chaves
- **Use apenas** a interface web em `/gemini-keys`
- O banco SQLite é criado automaticamente na primeira execução
- Adicione `data/questao-flow.db` ao `.gitignore` (já configurado)

## 🔐 Segurança

- Chaves são armazenadas em texto plano no SQLite (local)
- **Nunca** commite o arquivo `questao-flow.db` no Git
- Use `.gitignore` para proteger o banco de dados
- Considere criptografia em produção

## 🚀 Próximos Passos

1. Obtenha uma chave válida em: https://aistudio.google.com/app/apikey
2. Adicione via interface web: http://localhost:5173/gemini-keys
3. Teste processando um PDF
4. Adicione mais chaves para evitar rate limits

## 📊 Exemplo de Uso

```javascript
// O sistema agora usa IDs do banco ao invés de índices
const key = keyManager.getNextKey();
// key = { id: 1, key: "AIza...", name: "Chave Principal", ... }

// Registra sucesso
keyManager.recordSuccess(key.id);

// Registra falha (rate limit)
keyManager.recordFailure(key.id, true);

// Obtém estatísticas
const stats = keyManager.getStats();
// stats = [{ id: 1, name: "...", totalRequests: 10, ... }]
```

## 🐛 Troubleshooting

### Erro: "Nenhuma chave configurada"
**Solução:** Adicione pelo menos uma chave via interface web

### Erro: "Todas as chaves bloqueadas"
**Solução:** Aguarde o desbloqueio automático ou adicione mais chaves

### Erro: "API key not valid"
**Solução:** Verifique se a chave está correta no Google AI Studio

### Banco corrompido
**Solução:** Delete `data/questao-flow.db` e reinicie o servidor (será recriado)
