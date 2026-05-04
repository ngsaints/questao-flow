import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { Key, Plus, Trash2, ToggleLeft, ToggleRight, RefreshCw, CheckCircle, XCircle, AlertTriangle } from 'lucide-react'
import { useToast } from '../components/ToastContainer'

const fetchKeys = async () => {
  const { data } = await axios.get('/api/gemini-keys')
  return data
}

const addKey = async ({ key, name }) => {
  const { data } = await axios.post('/api/gemini-keys', { key, name })
  return data
}

const removeKey = async (id) => {
  const { data } = await axios.delete(`/api/gemini-keys/${id}`)
  return data
}

const toggleKey = async ({ id, enabled }) => {
  const { data } = await axios.patch(`/api/gemini-keys/${id}/toggle`, { enabled })
  return data
}

const resetStats = async () => {
  const { data } = await axios.post('/api/gemini-keys/reset-stats')
  return data
}

export default function GeminiKeys() {
  const queryClient = useQueryClient()
  const [showAddForm, setShowAddForm] = useState(false)
  const [newKey, setNewKey] = useState({ key: '', name: '' })

  const { data, isLoading } = useQuery({
    queryKey: ['gemini-keys'],
    queryFn: fetchKeys,
    refetchInterval: 10000 // Atualiza a cada 10 segundos
  })

  const addMutation = useMutation({
    mutationFn: addKey,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gemini-keys'] })
      setShowAddForm(false)
      setNewKey({ key: '', name: '' })
    }
  })

  const removeMutation = useMutation({
    mutationFn: removeKey,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gemini-keys'] })
    }
  })

  const toggleMutation = useMutation({
    mutationFn: toggleKey,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gemini-keys'] })
    }
  })

  const resetMutation = useMutation({
    mutationFn: resetStats,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['gemini-keys'] })
    }
  })

  const handleAdd = () => {
    if (!newKey.key.trim()) return
    addMutation.mutate(newKey)
  }

  const handleToggle = (id, currentEnabled) => {
    toggleMutation.mutate({ id, enabled: !currentEnabled })
  }

  const handleRemove = (id) => {
    if (confirm('Tem certeza que deseja remover esta chave?')) {
      removeMutation.mutate(id)
    }
  }

  const keys = data?.keys || []
  const availableCount = data?.availableCount || 0
  const totalCount = data?.totalCount || 0

  return (
    <div>
      <div className="page-header">
        <h1>Gerenciar Chaves Gemini</h1>
        <p>Sistema de rotação automática de API keys com controle de rate limit</p>
      </div>

      <div style={{ 
        display: 'flex', 
        gap: '16px', 
        marginBottom: '24px',
        padding: '16px',
        background: 'var(--surface)',
        borderRadius: '12px',
        border: '1px solid var(--border)'
      }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
            Total de Chaves
          </div>
          <div style={{ fontSize: '2rem', fontWeight: 600 }}>
            {totalCount}
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
            Chaves Disponíveis
          </div>
          <div style={{ fontSize: '2rem', fontWeight: 600, color: 'var(--success)' }}>
            {availableCount}
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
            Chaves Bloqueadas
          </div>
          <div style={{ fontSize: '2rem', fontWeight: 600, color: 'var(--error)' }}>
            {totalCount - availableCount}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '12px', marginBottom: '24px' }}>
        <button 
          className="btn btn-primary" 
          onClick={() => setShowAddForm(!showAddForm)}
        >
          <Plus size={18} />
          Adicionar Chave
        </button>
        <button 
          className="btn btn-secondary" 
          onClick={() => resetMutation.mutate()}
          disabled={resetMutation.isPending}
        >
          <RefreshCw size={18} />
          Resetar Estatísticas
        </button>
      </div>

      {showAddForm && (
        <div className="metadata-form" style={{ marginBottom: '24px' }}>
          <h3 style={{ marginBottom: '16px' }}>Nova Chave Gemini</h3>
          <div className="form-group">
            <label>Nome da Chave</label>
            <input
              type="text"
              placeholder="Ex: Chave Principal, Chave Backup 1..."
              value={newKey.name}
              onChange={(e) => setNewKey({ ...newKey, name: e.target.value })}
            />
          </div>
          <div className="form-group">
            <label>API Key</label>
            <input
              type="password"
              placeholder="AIzaSy..."
              value={newKey.key}
              onChange={(e) => setNewKey({ ...newKey, key: e.target.value })}
            />
          </div>
          <div style={{ display: 'flex', gap: '12px', marginTop: '16px' }}>
            <button 
              className="btn btn-primary" 
              onClick={handleAdd}
              disabled={!newKey.key.trim() || addMutation.isPending}
            >
              Adicionar
            </button>
            <button 
              className="btn btn-secondary" 
              onClick={() => {
                setShowAddForm(false)
                setNewKey({ key: '', name: '' })
              }}
            >
              Cancelar
            </button>
          </div>
          {addMutation.isError && (
            <div style={{ marginTop: '12px', color: 'var(--error)', fontSize: '0.875rem' }}>
              ❌ {addMutation.error?.response?.data?.error || addMutation.error?.message}
            </div>
          )}
        </div>
      )}

      {isLoading && (
        <div style={{ textAlign: 'center', padding: '40px' }}>
          <RefreshCw size={32} className="spin" />
          <p style={{ marginTop: '16px', color: 'var(--text-secondary)' }}>Carregando chaves...</p>
        </div>
      )}

      {!isLoading && keys.length === 0 && (
        <div className="empty-state">
          <Key size={80} />
          <h3>Nenhuma chave configurada</h3>
          <p>Adicione pelo menos uma chave Gemini para começar</p>
        </div>
      )}

      {!isLoading && keys.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {keys.map((key) => (
            <div
              key={key.id}
              style={{
                padding: '20px',
                background: 'var(--surface)',
                borderRadius: '12px',
                border: `2px solid ${key.enabled ? (key.isBlocked ? 'var(--error)' : 'var(--border)') : 'var(--text-secondary)'}`,
                opacity: key.enabled ? 1 : 0.6
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '16px' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.1rem' }}>{key.name}</h3>
                    {key.enabled ? (
                      key.isBlocked ? (
                        <span style={{ 
                          padding: '4px 12px', 
                          background: 'var(--error)', 
                          color: '#fff',
                          borderRadius: '4px',
                          fontSize: '0.75rem',
                          fontWeight: 600
                        }}>
                          BLOQUEADA
                        </span>
                      ) : (
                        <span style={{ 
                          padding: '4px 12px', 
                          background: 'var(--success)', 
                          color: '#fff',
                          borderRadius: '4px',
                          fontSize: '0.75rem',
                          fontWeight: 600
                        }}>
                          ATIVA
                        </span>
                      )
                    ) : (
                      <span style={{ 
                        padding: '4px 12px', 
                        background: 'var(--text-secondary)', 
                        color: '#fff',
                        borderRadius: '4px',
                        fontSize: '0.75rem',
                        fontWeight: 600
                      }}>
                        DESABILITADA
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                    {key.masked}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    className="btn btn-ghost"
                    onClick={() => handleToggle(key.id, key.enabled)}
                    disabled={toggleMutation.isPending}
                    title={key.enabled ? 'Desabilitar' : 'Habilitar'}
                  >
                    {key.enabled ? <ToggleRight size={20} /> : <ToggleLeft size={20} />}
                  </button>
                  <button
                    className="btn btn-ghost"
                    onClick={() => handleRemove(key.id)}
                    disabled={removeMutation.isPending}
                    style={{ color: 'var(--error)' }}
                    title="Remover"
                  >
                    <Trash2 size={20} />
                  </button>
                </div>
              </div>

              <div style={{ 
                display: 'grid', 
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', 
                gap: '16px',
                padding: '16px',
                background: 'var(--bg-secondary, rgba(0,0,0,0.2))',
                borderRadius: '8px'
              }}>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Total de Requisições
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 600 }}>
                    {key.totalRequests}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Taxa de Sucesso
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--success)' }}>
                    {key.successRate}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Rate Limits
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--warning)' }}>
                    {key.rateLimitHits}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                    Erros Consecutivos
                  </div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--error)' }}>
                    {key.consecutiveErrors}
                  </div>
                </div>
              </div>

              {key.isBlocked && key.blockUntil && (
                <div style={{ 
                  marginTop: '12px',
                  padding: '12px',
                  background: 'rgba(255, 71, 87, 0.1)',
                  border: '1px solid var(--error)',
                  borderRadius: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '0.875rem'
                }}>
                  <AlertTriangle size={16} color="var(--error)" />
                  <span>
                    Bloqueada até {new Date(key.blockUntil).toLocaleTimeString('pt-BR')}
                  </span>
                </div>
              )}

              {key.lastUsed && (
                <div style={{ marginTop: '12px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  Última utilização: {new Date(key.lastUsed).toLocaleString('pt-BR')}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
