import { useEffect } from "react";
import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { WorkspaceProvider, useWorkspace } from "./state/WorkspaceContext";
import { AuthProvider, useAuth } from "./state/AuthContext";
import Login from "./pages/Login";
import { serverMode } from "./lib/api";
import { ToastProvider, PageLoader, Button } from "./components/ui";
import AppLayout from "./components/AppLayout";
import DataCard from "./components/DataCard";
import Landing from "./pages/Landing";
import Onboarding from "./pages/Onboarding";
import Dashboard from "./pages/Dashboard";
import Daily from "./pages/Daily";
import Monthly from "./pages/Monthly";
import Yearly from "./pages/Yearly";
import CalendarPage from "./pages/Calendar";
import Settings from "./pages/Settings";
import Coding from "./pages/Coding";
import Academics from "./pages/Academics";
import Projects from "./pages/Projects";
import Competitions from "./pages/Competitions";
import Expenses from "./pages/Expenses";
import Fitness from "./pages/Fitness";
import Memories from "./pages/Memories";
import Photos from "./pages/Photos";
import YouTube from "./pages/YouTube";
import Backup from "./pages/Backup";
import FocusWorkspace from "./pages/focus/FocusWorkspace";
import FocusEnvironments from "./pages/focus/Environments";
import FocusAudioPage from "./pages/focus/Audio";
import FocusPresets from "./pages/focus/Presets";
import FocusHistory from "./pages/focus/History";
import FocusSettings from "./pages/focus/FocusSettings";
import Privacy from "./pages/Privacy";

function CloudProtected({ children }: { children: ReactNode }) {
  const { ready, required, configured, session } = useAuth();
  if (!ready) return <div className="flex min-h-screen items-center justify-center"><PageLoader label="Checking your account…" /></div>;
  if (required && (!configured || !session)) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function Gateway() {
  const { loading, error } = useWorkspace();
  if (loading) return <div className="flex min-h-screen items-center justify-center"><PageLoader label="Opening Lifetime Planner…" /></div>;
  if (error) {
    return <div className="flex min-h-screen items-center justify-center px-6"><div className="card max-w-md p-6 text-center">
      <h1 className="text-lg font-semibold text-ink-50">Cannot reach the planner API</h1>
      <p className="mt-2 text-sm text-ink-400">{error}</p>
      <p className="mt-3 text-xs text-ink-500">Check the backend service, then reload.</p>
      <Button className="mt-4" onClick={() => window.location.reload()}>Reload</Button>
    </div></div>;
  }
  return <Landing />;
}

function NeedsServer({ children }: { children: ReactNode }) {
  if (serverMode()) return <>{children}</>;
  return <div className="card mx-auto max-w-md p-6 text-center">
    <h1 className="text-lg font-semibold text-ink-50">This section needs the server</h1>
    <p className="mt-2 text-sm text-ink-400">Start the planner with start.bat or start.sh, then reload.</p>
  </div>;
}

function BackupRoute() {
  return serverMode() ? <Backup /> : <DataCard />;
}

function NotFound() {
  const location = useLocation();
  useEffect(() => { document.title = "Not found · Lifetime Planner"; }, []);
  return <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
    <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-accent-bright">404</p>
    <h1 className="text-3xl font-bold tracking-tight text-ink-50">This page does not exist</h1>
    <p className="max-w-md text-sm text-ink-400">Nothing lives at <code className="rounded bg-white/[0.06] px-1.5 py-0.5 text-xs text-ink-200">{location.pathname}</code>. Your workspace is safe.</p>
    <div className="flex gap-2"><a href="/" className="btn-primary">Go home</a><a href="/app" className="btn-secondary">Open my planner</a></div>
  </div>;
}

export default function App() {
  return <ToastProvider>
    <AuthProvider>
      <BrowserRouter>
        <WorkspaceProvider>
          <Routes>
            <Route path="/" element={<Gateway />} />
            <Route path="/welcome" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/onboarding" element={<CloudProtected><Onboarding /></CloudProtected>} />
            <Route path="/app" element={<CloudProtected><AppLayout /></CloudProtected>}>
              <Route index element={<Dashboard />} />
              <Route path="daily" element={<Daily />} />
              <Route path="monthly" element={<Monthly />} />
              <Route path="yearly" element={<Yearly />} />
              <Route path="calendar" element={<CalendarPage />} />
              <Route path="coding" element={<NeedsServer><Coding /></NeedsServer>} />
              <Route path="academics" element={<NeedsServer><Academics /></NeedsServer>} />
              <Route path="projects" element={<NeedsServer><Projects /></NeedsServer>} />
              <Route path="competitions" element={<NeedsServer><Competitions /></NeedsServer>} />
              <Route path="expenses" element={<NeedsServer><Expenses /></NeedsServer>} />
              <Route path="fitness" element={<NeedsServer><Fitness /></NeedsServer>} />
              <Route path="focus" element={<NeedsServer><FocusWorkspace /></NeedsServer>} />
              <Route path="focus/environments" element={<NeedsServer><FocusEnvironments /></NeedsServer>} />
              <Route path="focus/audio" element={<NeedsServer><FocusAudioPage /></NeedsServer>} />
              <Route path="focus/presets" element={<NeedsServer><FocusPresets /></NeedsServer>} />
              <Route path="focus/history" element={<NeedsServer><FocusHistory /></NeedsServer>} />
              <Route path="focus/settings" element={<NeedsServer><FocusSettings /></NeedsServer>} />
              <Route path="memories" element={<NeedsServer><Memories /></NeedsServer>} />
              <Route path="photos" element={<NeedsServer><Photos /></NeedsServer>} />
              <Route path="youtube" element={<NeedsServer><YouTube /></NeedsServer>} />
              <Route path="backup" element={<BackupRoute />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/app" replace />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
        </WorkspaceProvider>
      </BrowserRouter>
    </AuthProvider>
  </ToastProvider>;
}
