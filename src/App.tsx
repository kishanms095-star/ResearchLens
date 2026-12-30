import { useCallback, useEffect, useState } from 'react';
import { apiFetch, getApiToken, setApiToken, setUnauthorizedHandler } from './api';
import { AuthPages } from './components/AuthPages';
import { ComparisonView } from './components/ComparisonView';
import { DashboardView } from './components/DashboardView';
import { EvaluationView } from './components/EvaluationView';
import { GapAnalysisView } from './components/GapAnalysisView';
import { LandingPage } from './components/LandingPage';
import { LibraryView } from './components/LibraryView';
import { PaperDetailView } from './components/PaperDetailView';
import { ReportExportView } from './components/ReportExportView';
import { AdminView, SettingsView } from './components/SettingsAndAdminViews';
import { UploadView } from './components/UploadView';
import { VisualizationsView } from './components/VisualizationsView';
import { WorkspaceLayout } from './components/WorkspaceLayout';
import type { AppView, AuthConfig, User } from './types';

const VIEW_BREADCRUMBS: Record<AppView, string> = {
  landing: 'Home',
  login: 'Sign In',
  register: 'Create Account',
  forgot: 'Password Recovery',
  dashboard: 'Dashboard',
  upload: 'Upload Research Papers',
  library: 'Paper Library',
  'paper-detail': 'Paper Details & Evidence',
  compare: 'Research Comparison',
  gaps: 'Research Gap Analysis',
  visualizations: 'Visualizations',
  reports: 'Report Export',
  evaluation: 'Academic Evaluation',
  settings: 'Profile & Settings',
  admin: 'Administrator Audit',
};

export default function App() {
  const [view, setView] = useState<AppView>('landing');
  const [user, setUser] = useState<User | null>(null);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [restoringSession, setRestoringSession] = useState<boolean>(() => Boolean(getApiToken()));
  const [activePaperId, setActivePaperId] = useState<number | null>(null);
  const [pdfTargetPage, setPdfTargetPage] = useState<number | undefined>(undefined);
  const [preselectedCompareIds, setPreselectedCompareIds] = useState<number[]>([]);
  const [activeComparisonId, setActiveComparisonId] = useState<number | null>(null);

  const refreshAuthConfig = useCallback(async () => {
    try {
      const cfg = await apiFetch<AuthConfig>('/api/auth/config');
      setAuthConfig(cfg);
    } catch {
      // Ignore transient startup checks
    }
  }, []);

  useEffect(() => {
    refreshAuthConfig();
  }, [refreshAuthConfig]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setApiToken(null);
      setUser(null);
      setActivePaperId(null);
      setActiveComparisonId(null);
      setView('login');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    const token = getApiToken();
    if (!token) {
      setRestoringSession(false);
      return;
    }

    let cancelled = false;
    apiFetch<{ user: User; adminClaim: AuthConfig['adminClaim'] }>('/api/auth/me')
      .then((res) => {
        if (cancelled) return;
        setUser(res.user);
        setAuthConfig((prev) =>
          prev ? { ...prev, adminClaim: res.adminClaim } : prev
        );
        setView((current) => (current === 'landing' || current === 'login' ? 'dashboard' : current));
      })
      .catch(() => {
        if (cancelled) return;
        setApiToken(null);
        setUser(null);
      })
      .finally(() => {
        if (!cancelled) setRestoringSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleAuthenticated = (authedUser: User, token: string) => {
    setApiToken(token);
    setUser(authedUser);
    setView('dashboard');
    refreshAuthConfig();
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    }
    setApiToken(null);
    setUser(null);
    setActivePaperId(null);
    setActiveComparisonId(null);
    setView('landing');
  };

  const openPaper = (paperId: number, pageNumber?: number) => {
    setActivePaperId(paperId);
    setPdfTargetPage(pageNumber);
    setView('paper-detail');
  };

  if (restoringSession) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="font-display text-lg font-bold text-slate-900">ResearchLens</p>
          <p className="text-sm text-slate-600">Restoring your research workspace...</p>
        </div>
      </div>
    );
  }

  // Protected route guard: never render workspace without authenticated user
  const isWorkspaceView =
    view !== 'landing' && view !== 'login' && view !== 'register' && view !== 'forgot';

  if (!user && isWorkspaceView) {
    return (
      <AuthPages
        mode="login"
        authConfig={authConfig}
        onSwitchMode={(m) => setView(m)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (view === 'landing') {
    return (
      <LandingPage
        isAuthenticated={Boolean(user)}
        onNavigateLogin={() => setView('login')}
        onNavigateRegister={() => setView('register')}
        onEnterWorkspace={() => setView('dashboard')}
      />
    );
  }

  if (view === 'login' || view === 'register' || view === 'forgot') {
    return (
      <AuthPages
        mode={view}
        authConfig={authConfig}
        onSwitchMode={(m) => setView(m)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (!user) return null;

  return (
    <WorkspaceLayout
      user={user}
      activeView={view}
      breadcrumb={VIEW_BREADCRUMBS[view]}
      onNavigate={(next) => {
        if (next === 'paper-detail') setPdfTargetPage(undefined);
        setView(next);
      }}
      onLogout={handleLogout}
    >
      {view === 'dashboard' && (
        <DashboardView
          onNavigate={(v) => setView(v)}
          onOpenPaper={(pid) => openPaper(pid)}
          onOpenComparison={(cid) => {
            setActiveComparisonId(cid);
            setView('compare');
          }}
        />
      )}

      {view === 'upload' && (
        <UploadView
          onOpenPaper={(pid) => openPaper(pid)}
          onGoLibrary={() => setView('library')}
        />
      )}

      {view === 'library' && (
        <LibraryView
          onOpenPaper={(pid) => openPaper(pid)}
          onStartComparisonWith={(ids) => {
            setPreselectedCompareIds(ids);
            setActiveComparisonId(null);
            setView('compare');
          }}
          onGoUpload={() => setView('upload')}
        />
      )}

      {view === 'paper-detail' && (
        <PaperDetailView
          paperId={activePaperId}
          initialPdfPage={pdfTargetPage}
          onSelectAnotherPaper={(pid) => {
            setActivePaperId(pid);
            setPdfTargetPage(undefined);
          }}
          onComparePaper={(pid) => {
            setPreselectedCompareIds([pid]);
            setView('compare');
          }}
        />
      )}

      {view === 'compare' && (
        <ComparisonView
          preselectedPaperIds={preselectedCompareIds}
          activeComparisonId={activeComparisonId}
          onSelectComparison={(cid) => setActiveComparisonId(cid)}
          onOpenPaperAtPage={(pid, pg) => openPaper(pid, pg)}
          onGoGaps={(cid) => {
            setActiveComparisonId(cid);
            setView('gaps');
          }}
          onGoExport={(cid) => {
            setActiveComparisonId(cid);
            setView('reports');
          }}
        />
      )}

      {view === 'gaps' && (
        <GapAnalysisView
          activeComparisonId={activeComparisonId}
          onSelectComparison={(cid) => setActiveComparisonId(cid)}
          onOpenPaperAtPage={(pid, pg) => openPaper(pid, pg)}
          onGoCompare={() => setView('compare')}
        />
      )}

      {view === 'visualizations' && (
        <VisualizationsView onGoUpload={() => setView('upload')} />
      )}

      {view === 'reports' && (
        <ReportExportView
          activeComparisonId={activeComparisonId}
          onGoCompare={() => setView('compare')}
        />
      )}

      {view === 'evaluation' && <EvaluationView />}

      {view === 'settings' && (
        <SettingsView
          user={user}
          authConfig={authConfig}
          onUserUpdated={(updated) => {
            setUser(updated);
            refreshAuthConfig();
          }}
          onLogout={handleLogout}
        />
      )}

      {view === 'admin' &&
        (user.role === 'admin' ? (
          <AdminView currentUserId={user.id} />
        ) : (
          <div className="p-6 bg-white border border-red-200 rounded-xl text-sm text-red-800">
            Administrator privileges are required to view this page.
          </div>
        ))}
    </WorkspaceLayout>
  );
}
