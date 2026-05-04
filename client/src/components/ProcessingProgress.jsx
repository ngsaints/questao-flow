import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import axios from 'axios'
import { Loader, CheckCircle, AlertCircle, FileQuestion } from 'lucide-react'

const fetchProgress = async (fileId) => {
  const { data } = await axios.get(`/api/process/${fileId}/progress`)
  return data
}

export default function ProcessingProgress({ fileId, fileName, onComplete }) {
  const [startTime] = useState(Date.now())
  const [elapsedTime, setElapsedTime] = useState(0)

  const { data: progress, isLoading } = useQuery({
    queryKey: ['processing-progress', fileId],
    queryFn: () => fetchProgress(fileId),
    refetchInterval: (data) => {
      // Para de fazer polling quando completar ou der erro
      if (data?.status === 'completed' || data?.status === 'quota_exceeded' || data?.status === 'error') {
        if (onComplete) onComplete(data)
        return false
      }
      return 2000 // Poll a cada 2 segundos
    },
    enabled: !!fileId
  })

  useEffect(() => {
    const timer = setInterval(() => {
      setElapsedTime(Math.floor((Date.now() - startTime) / 1000))
    }, 1000)
    return () => clearInterval(timer)
  }, [startTime])

  if (isLoading || !progress) {
    return (
      <div className="processing-progress">
        <div className="progress-header">
          <Loader size={24} className="spin" />
          <h3>Iniciando processamento...</h3>
        </div>
      </div>
    )
  }

  const { status, page, totalPages, questionsExtracted, error } = progress
  const percentage = totalPages > 0 ? Math.round((page / totalPages) * 100) : 0

  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }

  const getStatusIcon = () => {
    if (status === 'completed') return <CheckCircle size={24} color="var(--success)" />
    if (status === 'error' || status === 'quota_exceeded') return <AlertCircle size={24} color="var(--error)" />
    return <Loader size={24} className="spin" />
  }

  const getStatusText = () => {
    if (status === 'completed') return 'Processamento concluído!'
    if (status === 'quota_exceeded') return 'Limite de API atingido'
    if (status === 'error') return 'Erro no processamento'
    if (status === 'processing') return 'Processando páginas...'
    return 'Iniciando...'
  }

  return (
    <div className="processing-progress">
      <div className="progress-header">
        {getStatusIcon()}
        <div>
          <h3>{getStatusText()}</h3>
          <p className="file-name">{fileName || progress.fileName}</p>
        </div>
      </div>

      {totalPages > 0 && (
        <div className="progress-details">
          <div className="progress-bar-container">
            <div className="progress-bar" style={{ width: `${percentage}%` }} />
          </div>
          <div className="progress-stats">
            <span>Página {page} de {totalPages}</span>
            <span>{percentage}%</span>
          </div>
        </div>
      )}

      <div className="progress-info">
        <div className="info-item">
          <FileQuestion size={18} />
          <span>{questionsExtracted || 0} questões extraídas</span>
        </div>
        <div className="info-item">
          <span>⏱️ {formatTime(elapsedTime)}</span>
        </div>
      </div>

      {error && (
        <div className="progress-error">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {status === 'quota_exceeded' && (
        <div className="progress-warning">
          <AlertCircle size={18} />
          <span>
            Limite de requisições da API Gemini atingido. 
            Páginas processadas: {page}/{totalPages}. 
            Aguarde alguns minutos e tente reprocessar.
          </span>
        </div>
      )}

      <style jsx>{`
        .processing-progress {
          background: var(--surface);
          border: 1px solid var(--border);
          border-radius: 12px;
          padding: 24px;
          margin-top: 24px;
        }

        .progress-header {
          display: flex;
          align-items: center;
          gap: 16px;
          margin-bottom: 20px;
        }

        .progress-header h3 {
          margin: 0;
          font-size: 1.1rem;
          color: var(--text-primary);
        }

        .file-name {
          margin: 4px 0 0 0;
          font-size: 0.875rem;
          color: var(--text-secondary);
        }

        .progress-details {
          margin-bottom: 16px;
        }

        .progress-bar-container {
          width: 100%;
          height: 8px;
          background: var(--bg-secondary, rgba(255,255,255,0.05));
          border-radius: 4px;
          overflow: hidden;
          margin-bottom: 8px;
        }

        .progress-bar {
          height: 100%;
          background: linear-gradient(90deg, var(--accent), var(--success));
          transition: width 0.3s ease;
          border-radius: 4px;
        }

        .progress-stats {
          display: flex;
          justify-content: space-between;
          font-size: 0.875rem;
          color: var(--text-secondary);
        }

        .progress-info {
          display: flex;
          gap: 24px;
          padding: 16px;
          background: var(--bg-secondary, rgba(0,0,0,0.2));
          border-radius: 8px;
        }

        .info-item {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 0.875rem;
          color: var(--text-secondary);
        }

        .progress-error,
        .progress-warning {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-top: 16px;
          padding: 12px;
          border-radius: 8px;
          font-size: 0.875rem;
        }

        .progress-error {
          background: rgba(255, 71, 87, 0.1);
          color: var(--error);
          border: 1px solid var(--error);
        }

        .progress-warning {
          background: rgba(255, 193, 7, 0.1);
          color: var(--warning);
          border: 1px solid var(--warning);
        }

        .spin {
          animation: spin 1s linear infinite;
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  )
}
