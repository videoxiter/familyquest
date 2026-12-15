import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HashRouter } from 'react-router-dom'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { loadVoices, unlockAudio } from './lib/audio'
import { SessionProvider } from './session'
import './styles.css'

const queryClient = new QueryClient({
  defaultOptions: {
    mutations: {networkMode:'always'},
    queries: {
      networkMode:'always',
      retry: 1,
      refetchOnWindowFocus: true,
      staleTime: 15_000,
    },
  },
})

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <HashRouter>
            <App />
          </HashRouter>
        </SessionProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
)

// Офлайн-оболочка и установка на домашний экран. Только в собранной версии:
// в режиме разработки service worker мешает горячей перезагрузке.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch(() => undefined)
  })
}

// Звук: браузер разрешает его только после действия пользователя.
document.addEventListener('pointerdown', unlockAudio)
document.addEventListener('keydown', unlockAudio)
void loadVoices()
