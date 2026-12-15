import { Navigate, Route, Routes } from 'react-router-dom'
import { isConfigured } from './lib/supabase'
import { useSession } from './session'
import { Spinner } from './components/ui'
import { lazy, Suspense } from 'react'
import Family, { FamilyMember } from './pages/Family'
import Levels from './pages/Levels'
import PushHelp from './pages/PushHelp'
import Reminders from './pages/Reminders'
import Layout from './pages/Layout'
import Login from './pages/Login'
import Progress from './pages/Progress'
import ProgressHistory from './pages/ProgressHistory'
import Rewards from './pages/Rewards'
import Today from './pages/Today'

const Feed = lazy(() => import('./pages/Feed'))
const Settings = lazy(() => import('./pages/Settings'))
const Mail = lazy(() => import('./pages/Mail'))
const Pals = lazy(() => import('./pages/Pals'))
const Holidays = lazy(() => import('./pages/Holidays'))
const Den = lazy(() => import('./pages/Den'))
const Winter = lazy(() => import('./pages/Winter'))
const RouteAlbum = lazy(() => import('./pages/RouteAlbum'))
const Pulse = lazy(() => import('./pages/Pulse'))
const Goals = lazy(() => import('./pages/Goals'))
const FamilyLife = lazy(()=>import('./pages/FamilyLife'))
const Calendar = lazy(() => import('./pages/Calendar'))
const HowToPlay = lazy(() => import('./pages/HowToPlay'))
const WhatsNew = lazy(() => import('./pages/WhatsNew'))
const Board = lazy(() => import('./pages/Board'))
const Admin = lazy(() => import('./pages/Admin'))

export default function App() {
  const { session, loading } = useSession()

  if (!isConfigured) return <GuestRoutes fallback={<SetupNotice />} />

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if (!session) return <GuestRoutes fallback={<Login />} />

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/today" element={<Today key="today" />} />
        <Route path="/expedition" element={<Today key="expedition" expedition />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/progress/history" element={<ProgressHistory />} />
        <Route path="/rewards" element={<Rewards />} />
        <Route path="/pals" element={<Suspense fallback={<Spinner />}><Pals /></Suspense>} />
        <Route path="/holidays" element={<Suspense fallback={<Spinner />}><Holidays /></Suspense>} />
        <Route path="/den" element={<Suspense fallback={<Spinner />}><Den /></Suspense>} />
        <Route path="/winter" element={<Suspense fallback={<Spinner />}><Winter /></Suspense>} />
        <Route path="/album" element={<Suspense fallback={<Spinner />}><RouteAlbum /></Suspense>} />
        <Route path="/settings" element={<Suspense fallback={<Spinner />}><Settings /></Suspense>} />
        <Route path="/mail" element={<Suspense fallback={<Spinner />}><Mail /></Suspense>} />
        <Route path="/pulse" element={<Suspense fallback={<Spinner />}><Pulse /></Suspense>} />
        <Route path="/goals" element={<Suspense fallback={<Spinner />}><Goals /></Suspense>} />
        <Route path="/board" element={<Suspense fallback={<Spinner />}><Board /></Suspense>} />
        <Route path="/life" element={<Suspense fallback={<Spinner />}><FamilyLife /></Suspense>} />
        <Route path="/calendar" element={<Suspense fallback={<Spinner />}><Calendar /></Suspense>} />
        <Route path="/feed" element={<Suspense fallback={<Spinner />}><Feed /></Suspense>} />
        <Route path="/family" element={<Family />} />
        <Route path="/family/:login" element={<FamilyMember />} />
        <Route path="/levels" element={<Levels />} />
        <Route path="/reminders" element={<Reminders />} />
        <Route path="/push-help" element={<PushHelp />} />
        <Route path="/how-to-play" element={<Suspense fallback={<Spinner />}><HowToPlay /></Suspense>} />
        <Route path="/whats-new" element={<Suspense fallback={<Spinner />}><WhatsNew /></Suspense>} />
        <Route path="/admin" element={<Suspense fallback={<Spinner />}><Admin /></Suspense>} />
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Route>
    </Routes>
  )
}

function GuestRoutes({ fallback }: { fallback: React.ReactNode }) {
  return (
    <Routes>
      <Route path="/how-to-play" element={<Suspense fallback={<Spinner />}><HowToPlay guest /></Suspense>} />
      <Route path="/push-help" element={<PushHelp />} />
      <Route path="*" element={fallback} />
    </Routes>
  )
}

function SetupNotice() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-6 py-10">
      <h1 className="text-2xl font-bold">FamilyQuest — нужна настройка</h1>
      <p className="text-sm text-mist-300">
        В сборке нет адреса и ключа Supabase. Это не ошибка приложения — заполни переменные окружения
        и пересобери.
      </p>
      <ol className="space-y-2 text-sm text-mist-300">
        <li>
          1. Скопируй <code className="rounded bg-white/10 px-1">.env.example</code> в{' '}
          <code className="rounded bg-white/10 px-1">.env.local</code>.
        </li>
        <li>
          2. Подставь значения из Supabase → Project Settings → API: Project URL и anon-ключ.
        </li>
        <li>
          3. Примени <code className="rounded bg-white/10 px-1">supabase/apply_all.sql</code> в SQL
          Editor.
        </li>
        <li>4. Пересобери проект: npm run build.</li>
      </ol>
      <p className="text-xs text-mist-500">
        Для GitHub Pages те же значения кладутся в Settings → Secrets and variables → Actions
        (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY).
      </p>
    </div>
  )
}
