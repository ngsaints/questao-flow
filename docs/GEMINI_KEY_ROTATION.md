# Sistema de Rotação de Chaves Gemini

## 🔑 Visão Geral

Sistema inteligente de gerenciamento de múltiplas API keys do Google Gemini com:

- ✅ **Rotação automática** (round-robin)
- ✅ **Detecção de rate limit** (429)
- ✅ **Bloqueio temporário** de chaves problemáticas
- ✅ **Fallback automático** entre chaves
- ✅ **Estatísticas em tempo real**
- ✅ **Interface de gerenciamento**

---

## 🎯 Por que usar múltiplas chaves?

### Problema: Rate Limit

```
Gemini Free Tier:
├─ 15 requisições/minuto
├─ 1.500 requisições/dia
└─ Bloqueio temporário ao exceder
```

### Solução: Rotação de Chaves

```
Com 3 chaves:
├─ 45 requisições/minuto (3x mais)
├─ 4.500 requisições/dia (3x mais)
└─ Fallback automático se uma bloquear
```

---

## 📊 Como Funciona

### 1. Rotação Round-Robin

```javascript
Chaves: [Key1, Key2, Key3]

Página 1 → Key1 ✓
Página 2 → Key2 ✓
Página 3 → Key3 ✓
Página 4 → Key1 ✓ (volta ao início)
Página 5 → Key2 ✓
...
```

### 2. Detecção de Rate Limit

```javascript
Página 10 → Key2
  ├─ Erro 429 (Rate Limit) ❌
  ├─ Bloqueia Key2 por 4 minutos
  ├─ Tenta Key3 ✓
  └─ Continua processamento
```

### 3. Bloqueio Inteligente

```javascript
Bloqueio Progressivo:
├─ 1º rate limit → 2 minutos
├─ 2º rate limit → 4 minutos
├─ 3º rate limit → 6 minutos
└─ Máximo: 30 minutos
```

### 4. Desbloqueio Automático

```javascript
Após tempo de bloqueio:
├─ Chave é automaticamente desbloqueada
├─ Volta para rotação
└─ Estatísticas resetadas
```

---

## 🚀 Configuração

### Método 1: Interface Web (Recomendado)

1. Acesse `/gemini-keys` no navegador
2. Clique em **"Adicionar Chave"**
3. Preencha:
   - **Nome**: Ex: "Chave Principal", "Backup 1"
   - **API Key**: Sua chave do Gemini
4. Clique em **"Adicionar"**

### Método 2: Arquivo JSON

Crie `data/gemini-keys.json`:

```json
{
  "keys": [
    {
      "key": "AIzaSyA_SkQgEHNr_yur5CtTiftP_SSH4aisAJM",
      "name": "Chave Principal",
      "enabled": true
    },
    {
      "key": "AIzaSyB_XxXxXxXxXxXxXxXxXxXxXxXxXxXxXxX",
      "name": "Chave Backup 1",
      "enabled": true
    },
    {
      "key": "AIzaSyC_YyYyYyYyYyYyYyYyYyYyYyYyYyYyYyY",
      "name": "Chave Backup 2",
      "enabled": true
    }
  ],
  "lastUpdated": "2026-05-03T15:30:00.000Z"
}
```

### Método 3: Variável de Ambiente (Fallback)

```bash
# .env
GEMINI_API_KEY=AIzaSyA_SkQgEHNr_yur5CtTiftP_SSH4aisAJM
```

**Nota:** Se nenhuma chave estiver configurada, o sistema usa a variável de ambiente como fallback.

---

## 📈 Estatísticas

### Métricas por Chave

| Métrica | Descrição |
|---------|-----------|
| **Total de Requisições** | Quantas vezes a chave foi usada |
| **Taxa de Sucesso** | % de requisições bem-sucedidas |
| **Rate Limits** | Quantas vezes atingiu limite |
| **Erros Consecutivos** | Erros seguidos (bloqueia após 3) |
| **Última Utilização** | Timestamp da última vez usada |
| **Status** | Ativa, Bloqueada ou Desabilitada |

### Exemplo de Estatísticas

```
┌─────────────────────────────────────────────┐
│ Chave Principal                    [ATIVA]  │
│ AIza****************************aJM         │
├─────────────────────────────────────────────┤
│ Total: 150 req  │ Sucesso: 98.7%           │
│ Rate Limits: 2  │ Erros: 0                 │
├─────────────────────────────────────────────┤
│ Última utilização: 15:30:45                 │
└─────────────────────────────────────────────┘

┌─────────────────────────────────────────────┐
│ Chave Backup 1              [BLOQUEADA]     │
│ AIza****************************XxX         │
├─────────────────────────────────────────────┤
│ Total: 89 req   │ Sucesso: 95.5%           │
│ Rate Limits: 3  │ Erros: 0                 │
├─────────────────────────────────────────────┤
│ ⚠️ Bloqueada até 15:45:00                   │
└─────────────────────────────────────────────┘
```

---

## 🔧 API Endpoints

### GET /api/gemini-keys

Lista todas as chaves e estatísticas.

**Resposta:**
```json
{
  "keys": [
    {
      "index": 0,
      "name": "Chave Principal",
      "enabled": true,
      "masked": "AIza****aJM",
      "totalRequests": 150,
      "successfulRequests": 148,
      "failedRequests": 2,
      "rateLimitHits": 2,
      "successRate": "98.7%",
      "isBlocked": false,
      "consecutiveErrors": 0,
      "lastUsed": "2026-05-03T15:30:45.123Z"
    }
  ],
  "availableCount": 2,
  "totalCount": 3
}
```

### POST /api/gemini-keys

Adiciona uma nova chave.

**Body:**
```json
{
  "key": "AIzaSyA_...",
  "name": "Minha Nova Chave"
}
```

### DELETE /api/gemini-keys/:index

Remove uma chave pelo índice.

### PATCH /api/gemini-keys/:index/toggle

Habilita/desabilita uma chave.

**Body:**
```json
{
  "enabled": false
}
```

### POST /api/gemini-keys/reset-stats

Reseta estatísticas de todas as chaves.

---

## 🎮 Uso no Código

### Obter Próxima Chave

```javascript
import keyManager from './utils/geminiKeyManager.js';

const keyObj = keyManager.getNextKey();
if (!keyObj) {
  console.error('Nenhuma chave disponível');
  return;
}

const genAI = new GoogleGenerativeAI(keyObj.key);
console.log(`Usando: ${keyObj.name}`);
```

### Registrar Sucesso

```javascript
try {
  const result = await genAI.generateContent(...);
  keyManager.recordSuccess(keyObj.index);
} catch (err) {
  const isRateLimit = err?.status === 429;
  keyManager.recordFailure(keyObj.index, isRateLimit);
}
```

### Verificar Disponibilidade

```javascript
const available = keyManager.getAvailableCount();
console.log(`${available} chave(s) disponível(is)`);

if (available === 0) {
  console.warn('Todas as chaves bloqueadas!');
}
```

---

## 🔄 Fluxo de Processamento

```
┌─────────────────────────────────────────────┐
│ Início do Processamento                     │
└──────────────┬──────────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────┐
│ Página 1: Obter próxima chave (Key1)        │
└──────────────┬──────────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────┐
│ Enviar para Gemini                          │
└──────────────┬──────────────────────────────┘
               │
         ┌─────┴─────┐
         │           │
    Sucesso ✓    Erro 429 ❌
         │           │
         │           ▼
         │     ┌──────────────────────┐
         │     │ Bloqueia Key1        │
         │     │ Tenta Key2           │
         │     └──────┬───────────────┘
         │            │
         │       Sucesso ✓
         │            │
         └────────────┴────────┐
                               │
                               ▼
                    ┌──────────────────────┐
                    │ Registra estatísticas│
                    │ Salva progresso      │
                    └──────────┬───────────┘
                               │
                               ▼
                    ┌──────────────────────┐
                    │ Próxima página       │
                    └──────────────────────┘
```

---

## ⚙️ Configurações Avançadas

### Tempo de Bloqueio

Edite `geminiKeyManager.js`:

```javascript
// Bloqueio progressivo
const blockMinutes = Math.min(stats.rateLimitHits * 2, 30);
//                                                    ↑ Máximo 30 min

// Altere para:
const blockMinutes = Math.min(stats.rateLimitHits * 5, 60);
//                                                    ↑ Máximo 60 min
```

### Erros Consecutivos

```javascript
// Bloqueia após 3 erros
if (stats.consecutiveErrors >= 3) {
  //                           ↑ Altere este número
  stats.isBlocked = true;
}
```

### Delay Entre Páginas

Edite `geminiVisionParse.js`:

```javascript
if (pageNum < totalPages) {
  await sleep(2000);  // 2 segundos
  //           ↑ Altere para 1000 (1s) ou 3000 (3s)
}
```

---

## 🐛 Troubleshooting

### Todas as chaves bloqueadas

**Problema:** `Nenhuma chave disponível`

**Soluções:**
1. Aguarde o tempo de bloqueio
2. Adicione mais chaves
3. Resete estatísticas (botão na interface)
4. Aumente delay entre páginas

### Chave não funciona

**Problema:** Chave sempre falha

**Verificações:**
1. Chave está correta?
2. Chave está habilitada no Google Cloud?
3. Billing está ativo?
4. Quota não foi excedida?

### Taxa de sucesso baixa

**Problema:** Sucesso < 90%

**Causas:**
- PDFs com qualidade ruim
- Timeout da API
- Problemas de rede
- Modelo Gemini indisponível

**Soluções:**
- Melhorar qualidade dos PDFs
- Aumentar timeout
- Usar modelo diferente

---

## 📊 Boas Práticas

### 1. Múltiplas Chaves

✅ **Recomendado:** 3-5 chaves  
⚠️ **Mínimo:** 2 chaves  
❌ **Evitar:** 1 chave única  

### 2. Nomes Descritivos

```
✅ Bom:
- "Chave Principal - Conta Pessoal"
- "Backup 1 - Conta Trabalho"
- "Emergência - Conta Teste"

❌ Ruim:
- "Key 1"
- "Teste"
- "abc123"
```

### 3. Monitoramento

- Verifique estatísticas regularmente
- Resete stats mensalmente
- Remova chaves não utilizadas
- Adicione novas chaves antes de atingir limite

### 4. Segurança

- ⚠️ **Nunca** commite chaves no Git
- ✅ Use `.gitignore` para `gemini-keys.json`
- ✅ Rotacione chaves periodicamente
- ✅ Desabilite chaves comprometidas imediatamente

---

## 🎯 Exemplo Completo

### Cenário: Processar PDF de 20 páginas

```
Configuração:
├─ 3 chaves ativas
├─ Delay: 2 segundos/página
└─ Tempo estimado: 40 segundos

Execução:
├─ Página 1-5: Key1 ✓
├─ Página 6-10: Key2 ✓
├─ Página 11: Key3 → Rate Limit ❌
│   └─ Bloqueia Key3 por 2 minutos
├─ Página 11 (retry): Key1 ✓
├─ Página 12-15: Key2 ✓
├─ Página 16-20: Key1 ✓
└─ Concluído: 18 questões extraídas

Resultado:
├─ Key1: 10 requisições (100% sucesso)
├─ Key2: 9 requisições (100% sucesso)
└─ Key3: 1 requisição (0% sucesso, bloqueada)
```

---

## 🚀 Melhorias Futuras

- [ ] Priorização de chaves por performance
- [ ] Balanceamento de carga inteligente
- [ ] Previsão de bloqueio (machine learning)
- [ ] Notificações quando chave bloquear
- [ ] Integração com outros provedores (Claude, GPT-4)
- [ ] Dashboard de analytics avançado

---

**Sistema de rotação implementado e funcionando! 🎉**
