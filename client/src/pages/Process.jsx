import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { FileQuestion, Play, Loader, CheckCircle, AlertCircle } from 'lucide-react'
import ProcessingProgress from '../components/ProcessingProgress'

const DISCIPLINAS = [
  'Língua Portuguesa',
  'Português',
  'Matemática',
  'História',
  'Geografia',
  'Ciências',
  'Física',
  'Química',
  'Biologia',
  'Inglês',
  'Filosofia',
  'Sociologia'
]
const NIVELES = ['Fácil', 'Médio', 'Difícil', 'Expert']

const fetchFiles = async () => {
  const { data } = await axios.get('/api/upload')
  return data.files.filter(f => f.status === 'pending')
}

const fetchReprocessableFiles = async () => {
  const { data } = await axios.get('/api/upload')
  return data.files.filter(f => f.status === 'processed' || f.status === 'error')
}

const processFile = async ({ fileId, metadata, skipGemini, useVision }) => {
  const { data } = await axios.post(`/api/process/${fileId}`, { metadata, skipGemini, useVision })
  return data
}

const reprocessFile = async ({ fileId, metadata, skipGemini, useVision }) => {
  const { data } = await axios.post(`/api/process/${fileId}/reprocess`, { metadata, skipGemini, useVision })
  return data
}

export default function Process() {
  const queryClient = useQueryClient()
  const [selectedFile, setSelectedFile] = useState(null)
  const [metadata, setMetadata] = useState({
    disciplina: '',
    assunto: '',
    subassunto: '',
    banca: '',
    ano: '',
    nivel: ''
  })
  const [processingId, setProcessingId] = useState(null)
  const [skipGemini, setSkipGemini] = useState(false)
  const [useVision, setUseVision] = useState(true)
  const [lastProcessResult, setLastProcessResult] = useState(null)
  const [reprocessTarget, setReprocessTarget] = useState(null)
  const [showProgress, setShowProgress] = useState(false)
  const [progressFileId, setProgressFileId] = useState(null)
  const [progressFileName, setProgressFileName] = useState(null)

  const { data: pendingFiles = [], isLoading } = useQuery({
    queryKey: ['pending-files'],
    queryFn: fetchFiles
  })

  const { data: reprocessableFiles = [] } = useQuery({
    queryKey: ['reprocessable-files'],
    queryFn: fetchReprocessableFiles
  })

  const processMutation = useMutation({
    mutationFn: processFile,
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['files'] })
      queryClient.invalidateQueries({ queryKey: ['pending-files'] })
      queryClient.invalidateQueries({ queryKey: ['reprocessable-files'] })
      queryClient.invalidateQueries({ queryKey: ['metrics'] })
      queryClient.invalidateQueries({ queryKey: ['questions'] })
      setProcessingId(null)
      const fid = data?.questions?.[0]?.fileId
      if (fid) {
        setLastProcessResult({
          fileId: fid,
          stats: data.stats,
          extractionAudit: data.extractionAudit,
          questionCount: data.questions?.length ?? 0,
          metadataSnapshot: variables?.metadata ? { ...variables.metadata } : {},
          originalName: variables?.originalName || ''
        })
      }
      if (data.requiresOcr) {
        setSelectedFile(null)
      } else {
        setSelectedFile(null)
        setMetadata({ disciplina: '', assunto: '', subassunto: '', banca: '', ano: '', nivel: '' })
      }
    },
    onError: () => {
      setProcessingId(null)
    }
  })

  const reprocessMutation = useMutation({
    mutationFn: reprocessFile,
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['files'] })
      queryClient.invalidateQueries({ queryKey: ['reprocessable-files'] })
      queryClient.invalidateQueries({ queryKey: ['metrics'] })
      queryClient.invalidateQueries({ queryKey: ['questions'] })
      setReprocessTarget(null)
      const fid = data?.fileId || data?.questions?.[0]?.fileId
      if (fid) {
        setLastProcessResult({
          fileId: fid,
          stats: data.stats,
          extractionAudit: data.extractionAudit,
          questionCount: data.questions?.length ?? 0,
          metadataSnapshot: variables?.metadata ? { ...variables.metadata } : {},
          originalName: variables?.originalName,
          reprocessed: true
        })
      }
    }
  })

  const handleProcess = () => {
    if (!selectedFile) return
    setProcessingId(selectedFile.id)
    setLastProcessResult(null)
    setShowProgress(true)
    setProgressFileId(selectedFile.id)
    setProgressFileName(selectedFile.originalName)
    processMutation.mutate({
      fileId: selectedFile.id,
      metadata,
      skipGemini,
      useVision,
      originalName: selectedFile.originalName
    })
  }

  const handleProgressComplete = (progressData) => {
    setShowProgress(false)
    setProcessingId(null)
    // Aguarda um pouco para garantir que o backend salvou tudo
    setTimeout(() => {
      queryClient.invalidateQueries({ queryKey: ['files'] })
      queryClient.invalidateQueries({ queryKey: ['pending-files'] })
      queryClient.invalidateQueries({ queryKey: ['reprocessable-files'] })
      queryClient.invalidateQueries({ queryKey: ['metrics'] })
      queryClient.invalidateQueries({ queryKey: ['questions'] })
    }, 1000)
  }

  const handleReprocess = (fileId, meta, originalName) => {
    if (!fileId) return
    setShowProgress(true)
    setProgressFileId(fileId)
    setProgressFileName(originalName)
    reprocessMutation.mutate({ fileId, metadata: meta, skipGemini, useVision, originalName })
  }

  const selectReprocessFile = (file) => {
    setReprocessTarget(file)
    const m = file.metadata || {}
    setMetadata({
      disciplina: m.disciplina || '',
      assunto: m.assunto || '',
      subassunto: m.subassunto || '',
      banca: m.banca || '',
      ano: m.ano != null ? String(m.ano) : '',
      nivel: m.nivel || ''
    })
  }

  return (
    <div>
      <div className="page-header">
        <h1>Processar Arquivos</h1>
        <p>Selecione um arquivo e defina os metadados para processamento</p>
      </div>

      {pendingFiles.length === 0 && !isLoading && (
        <div className="empty-state">
          <FileQuestion size={80} />
          <h3>Não há arquivos pendentes</h3>
          <p>Faça upload de novos arquivos na página de Upload</p>
        </div>
      )}

      {pendingFiles.length > 0 && (
        <div>
          <h2 style={{ marginBottom: '16px', fontSize: '1.25rem' }}>Arquivos Disponíveis</h2>
          <div className="files-grid">
            {pendingFiles.map((file) => (
              <div
                key={file.id}
                className={`file-card ${selectedFile?.id === file.id ? 'selected' : ''}`}
                onClick={() => {
                  setSelectedFile(file)
                  setLastProcessResult(null)
                }}
                style={{
                  cursor: 'pointer',
                  borderColor: selectedFile?.id === file.id ? 'var(--accent)' : 'var(--border)'
                }}
              >
                <div className="file-icon">
                  <FileQuestion size={24} />
                </div>
                <div className="file-info">
                  <div className="file-name">{file.originalName}</div>
                  <div className="file-meta">
                    {(file.size / (1024 * 1024)).toFixed(1)} MB
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {selectedFile && (
        <div className="metadata-form">
          <h2 style={{ marginBottom: '16px', fontSize: '1.25rem' }}>
            Metadados para: {selectedFile.originalName}
          </h2>

          <div className="form-grid">
            <div className="form-group">
              <label>Disciplina *</label>
              <select
                value={metadata.disciplina}
                onChange={(e) => setMetadata({ ...metadata, disciplina: e.target.value })}
              >
                <option value="">Selecione...</option>
                {DISCIPLINAS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>

            <div className="form-group">
              <label>Assunto *</label>
              <input
                type="text"
                placeholder="Ex: Equações"
                value={metadata.assunto}
                onChange={(e) => setMetadata({ ...metadata, assunto: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label>Subassunto</label>
              <input
                type="text"
                placeholder="Ex: Equações de 1º grau"
                value={metadata.subassunto}
                onChange={(e) => setMetadata({ ...metadata, subassunto: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label>Banca</label>
              <input
                type="text"
                placeholder="Ex: ENEM, FUVEST, CESGRANRIO..."
                value={metadata.banca}
                onChange={(e) => setMetadata({ ...metadata, banca: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label>Ano</label>
              <input
                type="number"
                placeholder="2024"
                min="1900"
                max="2030"
                value={metadata.ano}
                onChange={(e) => setMetadata({ ...metadata, ano: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label>Nível</label>
              <select
                value={metadata.nivel}
                onChange={(e) => setMetadata({ ...metadata, nivel: e.target.value })}
              >
                <option value="">Selecione...</option>
                {NIVELES.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          </div>

          <div className="form-group" style={{ marginTop: '16px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={useVision}
                onChange={(e) => setUseVision(e.target.checked)}
              />
              <span>Modo Vision (Gemini processa PDF como imagem - melhor extração)</span>
            </label>
            <p style={{ marginTop: '8px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              Envia o PDF diretamente ao Gemini como documento multimodal. Extrai equações, tabelas e gráficos melhor que texto.
            </p>
          </div>

          <div className="form-group" style={{ marginTop: '8px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={skipGemini}
                onChange={(e) => setSkipGemini(e.target.checked)}
              />
              <span>Somente parser local (desliga o Gemini)</span>
            </label>
          </div>

          <div style={{ marginTop: '24px', display: 'flex', gap: '12px' }}>
            <button
              className="btn btn-primary"
              onClick={handleProcess}
              disabled={!metadata.disciplina || !metadata.assunto || processMutation.isPending}
            >
              {processMutation.isPending ? (
                <>
                  <Loader size={18} className="spin" />
                  Processando...
                </>
              ) : (
                <>
                  <Play size={18} />
                  Processar
                </>
              )}
            </button>
          </div>

          {processMutation.isError && (
            <div className="toast error" style={{ marginTop: '16px' }}>
              <AlertCircle size={20} />
              <span>{processMutation.error.message}</span>
            </div>
          )}

          {showProgress && progressFileId && (
            <ProcessingProgress
              fileId={progressFileId}
              fileName={progressFileName}
              onComplete={handleProgressComplete}
            />
          )}
        </div>
      )}

      {lastProcessResult && (
        <div
          className="metadata-form"
          style={{
            marginTop: '24px',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            padding: '16px',
            background: 'var(--bg-secondary, rgba(0,0,0,0.03))'
          }}
        >
          <h3 style={{ fontSize: '1rem', marginBottom: '10px' }}>
            {lastProcessResult.reprocessed ? 'Reprocessamento concluído' : 'Auditoria da extração'}
            {lastProcessResult.originalName ? ` — ${lastProcessResult.originalName}` : ''}
          </h3>
          <ul style={{ fontSize: '0.875rem', margin: 0, paddingLeft: '1.2rem', color: 'var(--text-secondary)' }}>
            <li>
              Modo: <strong>{lastProcessResult.stats?.mode ?? '—'}</strong>
            </li>
            <li>
              Questões válidas:{' '}
              <strong>
                {lastProcessResult.stats?.validas ?? '—'} / {lastProcessResult.stats?.totalQuestoes ?? '—'}
              </strong>
            </li>
            {lastProcessResult.stats?.coverage != null && (
              <li>
                Cobertura (estimada):{' '}
                <strong>{(Number(lastProcessResult.stats.coverage) * 100).toFixed(0)}%</strong>
              </li>
            )}
            {lastProcessResult.stats?.partial && (
              <li style={{ color: 'var(--warning, #b45309)' }}>
                Extração parcial ou abaixo de 95% de cobertura — vale reprocessar após cota da API normalizar.
              </li>
            )}
            {lastProcessResult.stats?.mode === 'local-regex' && (
              <li style={{ color: 'var(--warning, #b45309)' }}>
                Caiu no parser local (regex). Confira a chave <code>GEMINI_API_KEY</code> ou tente reprocessar.
              </li>
            )}
          </ul>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ marginTop: '14px' }}
            disabled={reprocessMutation.isPending}
            onClick={() =>
              handleReprocess(
                lastProcessResult.fileId,
                lastProcessResult.metadataSnapshot || metadata,
                lastProcessResult.originalName
              )
            }
          >
            {reprocessMutation.isPending ? (
              <>
                <Loader size={18} className="spin" />
                Reprocessando…
              </>
            ) : (
              <>Reprocessar este arquivo (substitui questões antigas)</>
            )}
          </button>
          <p style={{ marginTop: '8px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            O reprocessamento remove todas as questões ligadas a este PDF e gera de novo com o mesmo arquivo e os
            metadados do último processamento (ajuste na seção abaixo se o arquivo já estiver na lista de
            reprocessamento).
          </p>
        </div>
      )}

      {reprocessableFiles.length > 0 && (
        <div style={{ marginTop: '32px' }}>
          <h2 style={{ marginBottom: '12px', fontSize: '1.25rem' }}>Reprocessar arquivo já extraído</h2>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '12px' }}>
            Substitui todas as questões deste arquivo no banco local e roda PDF + Gemini de novo.
          </p>
          <div className="files-grid">
            {reprocessableFiles.map((file) => (
              <div
                key={file.id}
                className={`file-card ${reprocessTarget?.id === file.id ? 'selected' : ''}`}
                onClick={() => {
                  reprocessMutation.reset()
                  selectReprocessFile(file)
                }}
                style={{
                  cursor: 'pointer',
                  borderColor: reprocessTarget?.id === file.id ? 'var(--accent)' : 'var(--border)'
                }}
              >
                <div className="file-icon">
                  <FileQuestion size={24} />
                </div>
                <div className="file-info">
                  <div className="file-name">{file.originalName}</div>
                  <div className="file-meta">
                    {file.status}
                    {file.questionsCount != null ? ` · ${file.questionsCount} questões` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {reprocessTarget && (
            <div className="metadata-form" style={{ marginTop: '16px' }}>
              <h3 style={{ fontSize: '1rem', marginBottom: '12px' }}>Metadados para: {reprocessTarget.originalName}</h3>
              <div className="form-grid">
                <div className="form-group">
                  <label>Disciplina *</label>
                  <select
                    value={metadata.disciplina}
                    onChange={(e) => setMetadata({ ...metadata, disciplina: e.target.value })}
                  >
                    <option value="">Selecione...</option>
                    {DISCIPLINAS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>Assunto *</label>
                  <input
                    type="text"
                    value={metadata.assunto}
                    onChange={(e) => setMetadata({ ...metadata, assunto: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Subassunto</label>
                  <input
                    type="text"
                    value={metadata.subassunto}
                    onChange={(e) => setMetadata({ ...metadata, subassunto: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Banca</label>
                  <input
                    type="text"
                    placeholder="Ex: ENEM, FUVEST, CESGRANRIO..."
                    value={metadata.banca}
                    onChange={(e) => setMetadata({ ...metadata, banca: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Ano</label>
                  <input
                    type="number"
                    min="1900"
                    max="2030"
                    value={metadata.ano}
                    onChange={(e) => setMetadata({ ...metadata, ano: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Nível</label>
                  <select
                    value={metadata.nivel}
                    onChange={(e) => setMetadata({ ...metadata, nivel: e.target.value })}
                  >
                    <option value="">Selecione...</option>
                    {NIVELES.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '12px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={useVision}
                  onChange={(e) => setUseVision(e.target.checked)}
                />
                <span>Modo Vision (Gemini processa PDF como imagem)</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={skipGemini}
                  onChange={(e) => setSkipGemini(e.target.checked)}
                />
                <span>Somente parser local</span>
              </label>
              <div style={{ marginTop: '16px' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!metadata.disciplina || !metadata.assunto || reprocessMutation.isPending}
                  onClick={() =>
                    handleReprocess(reprocessTarget.id, metadata, reprocessTarget.originalName)
                  }
                >
                  {reprocessMutation.isPending ? (
                    <>
                      <Loader size={18} className="spin" />
                      Reprocessando…
                    </>
                  ) : (
                    <>
                      <Play size={18} />
                      Reprocessar extração
                    </>
                  )}
                </button>
              </div>
              {reprocessMutation.isError && (
                <div className="toast error" style={{ marginTop: '12px' }}>
                  <AlertCircle size={20} />
                  <span>{reprocessMutation.error?.message}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
