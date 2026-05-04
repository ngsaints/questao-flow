import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { CheckCircle, XCircle, ChevronDown, ChevronUp, Edit2, Save, AlertTriangle, Download, Image } from 'lucide-react'

const FILE_ACCORDION_STORAGE_KEY = 'results.fileAccordionState'

const fetchQuestions = async ({ queryKey }) => {
  const [, filters] = queryKey
  const params = new URLSearchParams(filters).toString()
  const { data } = await axios.get(`/api/questions${params ? '?' + params : ''}`)
  return data
}

const fetchFiles = async () => {
  const { data } = await axios.get('/api/upload')
  return data.files || []
}

const updateQuestion = async ({ id, ...updates }) => {
  const { data } = await axios.put(`/api/questions/${id}`, updates)
  return data
}

const exportQuestions = async (ids, downloadName) => {
  const { data } = await axios.post('/api/questions/export', { ids })
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = downloadName || `questoes_${Date.now()}.json`
  a.click()
  URL.revokeObjectURL(url)
}

function safeDownloadBasename(name) {
  const base = String(name || 'arquivo')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^\p{L}\p{N}\s._-]+/gu, '_')
    .replace(/\s+/g, '_')
    .slice(0, 80)
  return base || 'arquivo'
}

export default function Results() {
  const queryClient = useQueryClient()
  const [expandedId, setExpandedId] = useState(null)
  const [expandedFiles, setExpandedFiles] = useState({})
  const [editingId, setEditingId] = useState(null)
  const [editData, setEditData] = useState({})
  const [filters] = useState({})

  const { data, isLoading } = useQuery({
    queryKey: ['questions', filters],
    queryFn: fetchQuestions
  })
  const { data: files = [] } = useQuery({
    queryKey: ['files'],
    queryFn: fetchFiles
  })

  const updateMutation = useMutation({
    mutationFn: updateQuestion,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['questions'] })
      setEditingId(null)
    }
  })

  const handleExportAll = () => {
    const list = data?.questions || []
    if (list.length > 0) {
      exportQuestions(list.map(q => q.id), `questoes_todos_${Date.now()}.json`)
    }
  }

  const handleExportByFile = (fileId, originalName) => {
    const list = data?.questions || []
    const ids = list.filter(q => q.fileId === fileId).map(q => q.id)
    if (ids.length > 0) {
      const name = `${safeDownloadBasename(originalName)}_${Date.now()}.json`
      exportQuestions(ids, name)
    }
  }

  const startEdit = (question) => {
    setEditingId(question.id)
    setEditData({ ...question })
  }

  const toggleFileExpanded = (fileId) => {
    setExpandedFiles(prev => ({ ...prev, [fileId]: !prev[fileId] }))
  }

  useEffect(() => {
    try {
      const raw = localStorage.getItem(FILE_ACCORDION_STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        setExpandedFiles(parsed)
      }
    } catch {
      // Ignore invalid localStorage payload
    }
  }, [])

  useEffect(() => {
    localStorage.setItem(FILE_ACCORDION_STORAGE_KEY, JSON.stringify(expandedFiles))
  }, [expandedFiles])

  const saveEdit = () => {
    updateMutation.mutate({ id: editingId, ...editData })
  }

  const getConfidenceBadge = (confidence) => {
    if (confidence >= 0.8) return { class: 'high', label: `${Math.round(confidence * 100)}%` }
    if (confidence >= 0.6) return { class: 'medium', label: `${Math.round(confidence * 100)}%` }
    return { class: 'low', label: `${Math.round(confidence * 100)}%` }
  }

  const questions = data?.questions || []
  const filesById = files.reduce((acc, file) => {
    acc[file.id] = file
    return acc
  }, {})

  const groupedByFile = questions.reduce((acc, question) => {
    const fileId = question.fileId || 'unknown'
    if (!acc[fileId]) acc[fileId] = []
    acc[fileId].push(question)
    return acc
  }, {})

  const processedFiles = files.filter(f => f.status === 'processed')
  const fileIdsToRender = new Set([
    ...Object.keys(groupedByFile),
    ...processedFiles.map(f => f.id)
  ])

  const groupedEntries = [...fileIdsToRender]
    .map((fileId) => [fileId, groupedByFile[fileId] || []])
    .sort((a, b) => {
      const aFile = filesById[a[0]]
      const bFile = filesById[b[0]]
      const aTime = aFile?.uploadedAt ? new Date(aFile.uploadedAt).getTime() : 0
      const bTime = bFile?.uploadedAt ? new Date(bFile.uploadedAt).getTime() : 0
      return bTime - aTime
    })

  return (
    <div>
      <div className="page-header">
        <h1>Resultados</h1>
        <p>Questões extraídas e validadas, agrupadas por arquivo de origem</p>
      </div>

      <div style={{ display: 'flex', gap: '12px', marginBottom: '24px', flexWrap: 'wrap' }}>
        <button className="btn btn-primary" onClick={handleExportAll} disabled={questions.length === 0}>
          <Download size={18} />
          Exportar todas (JSON)
        </button>
      </div>

      {questions.length === 0 && !isLoading && (
        <div className="empty-state">
          <CheckCircle size={80} />
          <h3>Nenhuma questão processada</h3>
          <p>Processe arquivos para extrair questões</p>
        </div>
      )}

      {questions.length > 0 && groupedEntries.map(([fileId, fileQuestions], groupIndex) => {
        const file = filesById[fileId]
        const fileName = file?.originalName || `Arquivo ${groupIndex + 1}`
        const isFileExpanded = expandedFiles[fileId] ?? true

        return (
          <section
            key={fileId}
            style={{
              marginBottom: '24px',
              padding: '16px',
              borderRadius: '12px',
              border: '1px solid var(--border)',
              background: 'var(--surface)'
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: isFileExpanded ? '16px' : 0,
                gap: '12px',
                cursor: 'pointer',
                flexWrap: 'wrap'
              }}
              onClick={() => toggleFileExpanded(fileId)}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                {isFileExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                <div style={{ minWidth: 0 }}>
                  <h2 style={{ fontSize: '1.1rem', marginBottom: '4px', wordBreak: 'break-word' }}>{fileName}</h2>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                    {fileQuestions.length} questão(ões) neste arquivo
                  </p>
                </div>
              </div>
              <button
                className="btn btn-primary"
                disabled={fileQuestions.length === 0}
                onClick={(e) => {
                  e.stopPropagation()
                  handleExportByFile(fileId, fileName)
                }}
              >
                <Download size={18} />
                Exportar JSON deste arquivo
              </button>
            </div>

            {isFileExpanded && (
              <div className="questions-list">
                {fileQuestions.length === 0 && (
                  <div className="empty-state" style={{ marginTop: '8px', padding: '32px 16px' }}>
                    <CheckCircle size={48} />
                    <h3>Nenhuma questão extraída deste arquivo</h3>
                    <p>Revise os metadados e tente processar novamente.</p>
                  </div>
                )}
                {fileQuestions.map((question, index) => {
                  const badge = getConfidenceBadge(question.confidence || 0.5)
                  const validation = question.validation || {}

                  return (
                    <div
                      key={question.id}
                      className={`question-card ${expandedId === question.id ? 'expanded' : ''}`}
                    >
                      <div
                        className="question-header"
                        onClick={() => setExpandedId(expandedId === question.id ? null : question.id)}
                      >
                        <div className="question-number">{index + 1}</div>
                        <div className="question-content">
                          <div style={{ fontWeight: 500, marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span>
                              {question.enunciado?.substring(0, 80)}
                              {question.enunciado?.length > 80 ? '...' : ''}
                            </span>
                            {question.imagemUrl && (
                              <span style={{ 
                                display: 'inline-flex', 
                                alignItems: 'center', 
                                gap: '4px',
                                padding: '2px 8px',
                                background: 'var(--warning, #ffc107)',
                                color: '#000',
                                borderRadius: '4px',
                                fontSize: '0.75rem',
                                fontWeight: 600
                              }}>
                                <Image size={12} />
                                IMG
                              </span>
                            )}
                          </div>
                          <div className="question-meta">
                            {question.disciplina && (
                              <span className="question-tag">{question.disciplina}</span>
                            )}
                            {question.assunto && (
                              <span className="question-tag">{question.assunto}</span>
                            )}
                            {question.banca && (
                              <span className="question-tag">{question.banca}</span>
                            )}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span className={`confidence-badge ${badge.class}`}>
                            {badge.label}
                          </span>
                          {expandedId === question.id ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                        </div>
                      </div>

                      <div className="question-body">
                        {editingId === question.id ? (
                          <div className="edit-form">
                            <div className="form-group" style={{ marginBottom: '12px' }}>
                              <label>Enunciado</label>
                              <textarea
                                value={editData.enunciado || ''}
                                onChange={(e) => setEditData({ ...editData, enunciado: e.target.value })}
                                rows={3}
                              />
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '8px', marginBottom: '12px' }}>
                              {['A', 'B', 'C', 'D', 'E'].map(alt => (
                                <div key={alt} className="form-group">
                                  <label>Alternativa {alt}</label>
                                  <input
                                    type="text"
                                    value={editData.alternativas?.[alt] || ''}
                                    onChange={(e) => setEditData({
                                      ...editData,
                                      alternativas: { ...editData.alternativas, [alt]: e.target.value }
                                    })}
                                  />
                                </div>
                              ))}
                            </div>
                            <div className="form-group" style={{ marginBottom: '12px' }}>
                              <label>Resposta Correta</label>
                              <select
                                value={editData.resposta_correta || ''}
                                onChange={(e) => setEditData({ ...editData, resposta_correta: e.target.value })}
                              >
                                <option value="A">A</option>
                                <option value="B">B</option>
                                <option value="C">C</option>
                                <option value="D">D</option>
                                <option value="E">E</option>
                              </select>
                            </div>
                            <div className="form-group" style={{ marginBottom: '12px' }}>
                              <label>Resolução</label>
                              <textarea
                                value={editData.resolucao || ''}
                                onChange={(e) => setEditData({ ...editData, resolucao: e.target.value })}
                                rows={2}
                              />
                            </div>
                            <div style={{ display: 'flex', gap: '8px' }}>
                              <button className="btn btn-primary" onClick={saveEdit}>
                                <Save size={16} />
                                Salvar
                              </button>
                              <button className="btn btn-secondary" onClick={() => setEditingId(null)}>
                                Cancelar
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="question-text">
                              <strong>Enunciado:</strong><br />
                              {question.enunciado}
                            </div>

                            {question.imagemUrl && (
                              <div style={{ marginTop: '16px', marginBottom: '16px' }}>
                                <div style={{ 
                                  padding: '12px', 
                                  background: 'var(--bg-secondary, rgba(0,0,0,0.2))',
                                  borderRadius: '8px',
                                  border: '1px solid var(--border)'
                                }}>
                                  <div style={{ 
                                    display: 'flex', 
                                    alignItems: 'center', 
                                    gap: '8px',
                                    marginBottom: '8px',
                                    fontSize: '0.875rem',
                                    color: 'var(--text-secondary)'
                                  }}>
                                    <AlertTriangle size={16} color="var(--warning)" />
                                    <span>
                                      Esta questão contém imagem/gráfico/tabela
                                      {question.descricao_imagem && `: ${question.descricao_imagem}`}
                                    </span>
                                  </div>
                                  {question.posicao_imagem && (
                                    <div style={{ 
                                      fontSize: '0.75rem',
                                      color: 'var(--text-secondary)',
                                      marginBottom: '8px',
                                      fontStyle: 'italic'
                                    }}>
                                      📍 Posição: {question.posicao_imagem}
                                    </div>
                                  )}
                                  <img 
                                    src={question.imagemUrl} 
                                    alt={question.descricao_imagem || `Imagem da questão ${index + 1}`}
                                    style={{ 
                                      maxWidth: '100%', 
                                      height: 'auto',
                                      borderRadius: '4px',
                                      border: '1px solid var(--border)',
                                      cursor: 'pointer'
                                    }}
                                    onClick={(e) => {
                                      // Abre imagem em nova aba ao clicar
                                      window.open(question.imagemUrl, '_blank')
                                    }}
                                    onError={(e) => {
                                      e.target.style.display = 'none'
                                      e.target.nextElementSibling.style.display = 'block'
                                    }}
                                  />
                                  <div style={{ 
                                    display: 'none', 
                                    padding: '12px',
                                    textAlign: 'center',
                                    color: 'var(--text-secondary)',
                                    fontSize: '0.875rem'
                                  }}>
                                    ⚠️ Imagem não disponível
                                  </div>
                                  {question.imagemUrl_completa && (
                                    <div style={{ 
                                      marginTop: '8px',
                                      fontSize: '0.75rem',
                                      color: 'var(--text-secondary)'
                                    }}>
                                      <a 
                                        href={question.imagemUrl_completa} 
                                        target="_blank" 
                                        rel="noopener noreferrer"
                                        style={{ color: 'var(--primary)', textDecoration: 'underline' }}
                                      >
                                        Ver página completa
                                      </a>
                                    </div>
                                  )}
                                  {question.pagina && (
                                    <div style={{ 
                                      marginTop: '8px',
                                      fontSize: '0.75rem',
                                      color: 'var(--text-secondary)',
                                      textAlign: 'center'
                                    }}>
                                      Página {question.pagina} do PDF original
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            <div className="alternatives-grid">
                              {['A', 'B', 'C', 'D', 'E'].map(alt => {
                                const isCorrect = question.resposta_correta === alt
                                return (
                                  <div key={alt} className={`alternative-item ${isCorrect ? 'correct' : ''}`}>
                                    <div className="alt-letter">{alt}</div>
                                    <div className="alt-text">
                                      {question.alternativas?.[alt] || 'Não identificado'}
                                    </div>
                                    {isCorrect && <CheckCircle size={18} color="var(--success)" />}
                                  </div>
                                )
                              })}
                            </div>

                            {question.resolucao && (
                              <div style={{ marginTop: '16px' }}>
                                <strong style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                                  Resolução:
                                </strong>
                                <div className="question-text" style={{ marginTop: '8px' }}>
                                  {question.resolucao}
                                </div>
                              </div>
                            )}

                            <div className="validation-section">
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                                <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                                  Validação
                                </span>
                                {validation.valid ? (
                                  <span className="validation-item success">
                                    <CheckCircle size={16} />
                                    Válida
                                  </span>
                                ) : (
                                  <span className="validation-item error">
                                    <AlertTriangle size={16} />
                                    Com erros
                                  </span>
                                )}
                              </div>

                              {validation.errors?.map((error, i) => (
                                <div key={i} className="validation-item error">
                                  <XCircle size={14} />
                                  {error}
                                </div>
                              ))}
                              {validation.warnings?.map((warning, i) => (
                                <div key={i} className="validation-item warning">
                                  <AlertTriangle size={14} />
                                  {warning}
                                </div>
                              ))}
                            </div>

                            <div style={{ marginTop: '16px', display: 'flex', gap: '8px' }}>
                              <button className="btn btn-ghost" onClick={() => startEdit(question)}>
                                <Edit2 size={16} />
                                Editar
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
