import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Key, ArrowRight } from 'lucide-react'

export default function SettingsPage() {
  const navigate = useNavigate()

  useEffect(() => {
    // Redireciona automaticamente após 3 segundos
    const timer = setTimeout(() => {
      navigate('/gemini-keys')
    }, 3000)

    return () => clearTimeout(timer)
  }, [navigate])

  return (
    <div>
      <div className="page-header">
        <h1>Configurações</h1>
        <p>Gerenciamento de chaves API</p>
      </div>

      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '400px',
        textAlign: 'center',
        gap: '24px'
      }}>
        <div style={{
          width: '80px',
          height: '80px',
          borderRadius: '50%',
          background: 'var(--primary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          animation: 'pulse 2s infinite'
        }}>
          <Key size={40} color="white" />
        </div>

        <div>
          <h2 style={{ marginBottom: '12px', fontSize: '1.5rem' }}>
            Gerenciamento de Chaves Atualizado
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '1.1rem', maxWidth: '600px', margin: '0 auto' }}>
            O gerenciamento de chaves foi movido para uma nova página com recursos avançados:
          </p>
        </div>

        <div style={{
          background: 'var(--surface)',
          padding: '24px',
          borderRadius: '12px',
          border: '1px solid var(--border)',
          maxWidth: '500px',
          textAlign: 'left'
        }}>
          <h3 style={{ marginBottom: '16px', fontSize: '1.1rem' }}>✨ Novos Recursos:</h3>
          <ul style={{ 
            listStyle: 'none', 
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            color: 'var(--text-secondary)'
          }}>
            <li>✅ Múltiplas chaves API</li>
            <li>✅ Rotação automática</li>
            <li>✅ Controle de rate limit</li>
            <li>✅ Estatísticas em tempo real</li>
            <li>✅ Bloqueio inteligente</li>
            <li>✅ Armazenamento em SQLite</li>
          </ul>
        </div>

        <button
          className="btn btn-primary"
          onClick={() => navigate('/gemini-keys')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontSize: '1.1rem',
            padding: '12px 24px'
          }}
        >
          Ir para Chaves Gemini
          <ArrowRight size={20} />
        </button>

        <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
          Redirecionando automaticamente em 3 segundos...
        </p>
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% {
            transform: scale(1);
            opacity: 1;
          }
          50% {
            transform: scale(1.05);
            opacity: 0.8;
          }
        }
      `}</style>
    </div>
  )
}
