import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { Settings, Eye, EyeOff, CheckCircle, AlertCircle } from 'lucide-react'

const fetchConfig = async () => {
  const { data } = await axios.get('/api/config')
  return data
}

const saveConfig = async ({ geminiApiKey }) => {
  const { data } = await axios.post('/api/config', { geminiApiKey })
  return data
}

export default function SettingsPage() {
  const queryClient = useQueryClient()
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)

  const { data: config, isLoading } = useQuery({
    queryKey: ['config'],
    queryFn: fetchConfig
  })

  const saveMutation = useMutation({
    mutationFn: saveConfig,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['config'] })
    }
  })

  const handleSave = () => {
    saveMutation.mutate({ geminiApiKey: apiKey })
    setApiKey('')
  }

  if (isLoading) {
    return (
      <div className="loading-overlay">
        <div className="spinner" />
        <h3>Carregando configurações...</h3>
      </div>
    )
  }

  return (
    <div>
      <div className="page-header">
        <h1>Configurações</h1>
        <p>Gerencie as chaves de API do sistema</p>
      </div>

      <div className="settings-section">
        <div className="settings-card">
          <div className="settings-header">
            <div className="settings-icon">
              <Settings size={24} />
            </div>
            <div>
              <h2>Google Gemini API</h2>
              <p>Chave usada para extração inteligente de questões com IA</p>
            </div>
          </div>

          <div className="config-status">
            <div className={`status-badge ${config?.geminiConfigured ? 'success' : 'warning'}`}>
              {config?.geminiConfigured ? (
                <>
                  <CheckCircle size={16} />
                  <span>Configurada</span>
                </>
              ) : (
                <>
                  <AlertCircle size={16} />
                  <span>Não configurada</span>
                </>
              )}
            </div>
            {config?.geminiApiKey && (
              <span className="masked-key">{config.geminiApiKey}</span>
            )}
          </div>

          <div className="config-form">
            <div className="form-group">
              <label>Chave da API</label>
              <div className="input-with-action">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Cole sua API key aqui..."
                />
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => setShowKey(!showKey)}
                >
                  {showKey ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              className="btn btn-primary"
              onClick={handleSave}
              disabled={!apiKey.trim() || saveMutation.isPending}
            >
              {saveMutation.isPending ? (
                <>
                  <div className="spinner-small" />
                  Salvando...
                </>
              ) : (
                'Salvar Chave'
              )}
            </button>

            {saveMutation.isSuccess && (
              <div className="toast success" style={{ marginTop: '16px' }}>
                <CheckCircle size={20} />
                <span>Chave salva com sucesso!</span>
              </div>
            )}

            {saveMutation.isError && (
              <div className="toast error" style={{ marginTop: '16px' }}>
                <AlertCircle size={20} />
                <span>Erro ao salvar: {saveMutation.error.message}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="info-card" style={{ marginTop: '24px' }}>
        <h3>Como obter uma chave Gemini</h3>
        <ol style={{ paddingLeft: '20px', color: 'var(--text-secondary)' }}>
          <li>Acesse o Google AI Studio em <a href="https://aistudio.google.com" target="_blank" rel="noopener noreferrer">aistudio.google.com</a></li>
          <li>Faça login com sua conta Google</li>
          <li>Clique em "Get API Key" no menu lateral</li>
          <li>Crie uma nova API key ou use uma existente</li>
          <li>Copie a chave e cole acima</li>
        </ol>
      </div>
    </div>
  )
}