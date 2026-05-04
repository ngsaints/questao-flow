import { Routes, Route, Navigate } from 'react-router-dom'
import { ToastProvider } from './components/ToastContainer'
import Layout from './components/Layout'
import Dashboard from './pages/Dashboard'
import Upload from './pages/Upload'
import Process from './pages/Process'
import Results from './pages/Results'
import History from './pages/History'
import Settings from './pages/Settings'
import GeminiKeys from './pages/GeminiKeys'

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="upload" element={<Upload />} />
          <Route path="process" element={<Process />} />
          <Route path="results" element={<Results />} />
          <Route path="history" element={<History />} />
          <Route path="settings" element={<Settings />} />
          <Route path="gemini-keys" element={<GeminiKeys />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ToastProvider>
  )
}
