import { useCallback, useEffect, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AnalyzePage } from './pages/AnalyzePage';
import { DashboardPage } from './pages/DashboardPage';
import { ExperimentsPage } from './pages/ExperimentsPage';
import { HistoryPage } from './pages/HistoryPage';
import { LiveScanPage } from './pages/LiveScanPage';
import { MethodologyPage } from './pages/MethodologyPage';
import { ResultDetailPage } from './pages/ResultDetailPage';
import {
  fetchAnalyses,
  fetchExperiments,
  fetchHealth,
} from './services/apiClient';
import type {
  AnalysisSummaryItem,
  CameraStatus,
  ExperimentSession,
  HealthResponse,
} from './types/api';

function getRouteMeta(pathname: string): {
  title: string;
  subtitle: string;
  primaryLabel: string;
  primaryTarget: string;
} {
  if (pathname === '/live-scan') {
    return {
      title: 'Live Scan',
      subtitle: 'Pemindaian frame kamera langsung & parameter pipeline YCbCr',
      primaryLabel: 'Analisis File',
      primaryTarget: '/analyze',
    };
  }
  if (pathname === '/analyze') {
    return {
      title: 'Analisis',
      subtitle: 'Unggah citra/video atau uji sampel bawaan dengan Two-Stage Pipeline',
      primaryLabel: 'Mulai Pemindaian',
      primaryTarget: '/live-scan',
    };
  }
  if (pathname.startsWith('/results/')) {
    return {
      title: 'Detail Hasil Analisis',
      subtitle: 'Inspeksi kanal YCbCr, histogram 32-bin, MSE, dan latensi per tahap',
      primaryLabel: 'Mulai Pemindaian',
      primaryTarget: '/live-scan',
    };
  }
  if (pathname === '/experiments') {
    return {
      title: 'Eksperimen',
      subtitle: 'Matriks variasi resolusi Stage 1 dan tingkat kompresi lossy JPEG',
      primaryLabel: 'Mulai Pemindaian',
      primaryTarget: '/live-scan',
    };
  }
  if (pathname === '/history') {
    return {
      title: 'Riwayat',
      subtitle: 'Arsip SQLite hasil pemindaian kamera, citra, dan video',
      primaryLabel: 'Mulai Pemindaian',
      primaryTarget: '/live-scan',
    };
  }
  if (pathname === '/methodology') {
    return {
      title: 'Metodologi',
      subtitle: 'Referensi teknis Two-Stage Pipeline, BT.601, SDGs, dan batasan prototipe',
      primaryLabel: 'Mulai Pemindaian',
      primaryTarget: '/live-scan',
    };
  }
  return {
    title: 'Dashboard',
    subtitle: 'Pemantauan operasional pemilahan kematangan tomat & degradasi YCbCr',
    primaryLabel: 'Mulai Pemindaian',
    primaryTarget: '/live-scan',
  };
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');

  const [analyses, setAnalyses] = useState<AnalysisSummaryItem[]>([]);
  const [analysesLoading, setAnalysesLoading] = useState(true);
  const [analysesError, setAnalysesError] = useState<string | null>(null);

  const [experiments, setExperiments] = useState<ExperimentSession[]>([]);

  const navigate = useCallback((nextPath: string) => {
    if (nextPath !== window.location.pathname) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshAll = useCallback(async () => {
    setAnalysesLoading(true);
    setAnalysesError(null);

    try {
      const [healthRes, analysesRes, expRes] = await Promise.all([
        fetchHealth().catch(() => null),
        fetchAnalyses(),
        fetchExperiments().catch(() => []),
      ]);
      if (healthRes) {
        setHealth(healthRes);
        setHealthError(false);
      } else {
        setHealthError(true);
      }
      setAnalyses(analysesRes);
      setExperiments(expRes);
    } catch (err) {
      setHealthError(true);
      setAnalysesError(
        err instanceof Error ? err.message : 'Gagal memuat data operasional dari backend.',
      );
    } finally {
      setAnalysesLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const meta = getRouteMeta(pathname);

  const renderPage = () => {
    if (pathname === '/live-scan') {
      return (
        <LiveScanPage
          cameraStatus={cameraStatus}
          onCameraStatusChange={setCameraStatus}
          onSavedToHistory={() => void refreshAll()}
          onNavigate={navigate}
        />
      );
    }
    if (pathname === '/analyze') {
      return (
        <AnalyzePage
          sampleAvailable={health?.sampleAvailable ?? true}
          ffmpegAvailable={health?.ffmpegAvailable ?? false}
          onCompleted={(id) => {
            void refreshAll();
            navigate(`/results/${id}`);
          }}
        />
      );
    }
    if (pathname.startsWith('/results/')) {
      const id = decodeURIComponent(pathname.replace('/results/', ''));
      return (
        <ResultDetailPage
          analysisId={id}
          onBack={() => navigate('/history')}
          onDeleted={() => {
            void refreshAll();
            navigate('/history');
          }}
        />
      );
    }
    if (pathname === '/experiments') {
      return (
        <ExperimentsPage
          sessions={experiments}
          onExperimentCreated={(session) => {
            setExperiments((prev) => [session, ...prev]);
            void refreshAll();
          }}
        />
      );
    }
    if (pathname === '/history') {
      return (
        <HistoryPage
          items={analyses}
          loading={analysesLoading}
          error={analysesError}
          onRefresh={() => void refreshAll()}
          onOpenDetail={(id) => navigate(`/results/${id}`)}
          onGoAnalyze={() => navigate('/analyze')}
        />
      );
    }
    if (pathname === '/methodology') {
      return <MethodologyPage />;
    }

    return (
      <DashboardPage
        analyses={analyses}
        analysesLoading={analysesLoading}
        analysesError={analysesError}
        experiments={experiments}
        cameraStatus={cameraStatus}
        onCameraStatusChange={setCameraStatus}
        onRefreshData={() => void refreshAll()}
        onNavigate={navigate}
      />
    );
  };

  return (
    <AppShell
      currentPath={pathname}
      onNavigate={navigate}
      health={health}
      healthError={healthError}
      cameraStatus={cameraStatus}
      pageTitle={meta.title}
      pageSubtitle={meta.subtitle}
      primaryActionLabel={meta.primaryLabel}
      onPrimaryAction={() => navigate(meta.primaryTarget)}
    >
      {renderPage()}
    </AppShell>
  );
}
