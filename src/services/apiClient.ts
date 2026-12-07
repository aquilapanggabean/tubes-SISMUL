import type {
  AnalysisRecord,
  AnalysisSummaryItem,
  ExperimentSession,
  HealthResponse,
  ResolutionPreset,
  ScanFrameResponse,
  VideoJobStatus,
} from '../types/api';
import {
  analyzeMediaInBrowser,
  runExperimentInBrowser,
  scanFrameInBrowser,
} from './browserPipeline';
import {
  deleteBrowserAnalysis,
  getBrowserAnalysisById,
  listBrowserAnalyses,
  listBrowserExperiments,
} from './browserStorage';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '';

let detectedMode: 'unknown' | 'server' | 'browser' = 'unknown';

export class ApiError extends Error {
  status: number;
  isOffline: boolean;

  constructor(message: string, status = 0, isOffline = false) {
    super(message);
    this.status = status;
    this.isOffline = isOffline;
  }
}

async function probeServerHealth(): Promise<HealthResponse | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${BASE_URL}/api/health`, { signal: controller.signal });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return null;
    }
    const data = (await res.json()) as HealthResponse;
    if (data && data.status === 'ok') {
      detectedMode = 'server';
      return { ...data, mode: 'server' };
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function ensureMode(): Promise<'server' | 'browser'> {
  if (detectedMode !== 'unknown') return detectedMode;
  const health = await probeServerHealth();
  if (health) {
    detectedMode = 'server';
    return 'server';
  }
  // If no explicit external backend URL is configured, default cleanly to in-browser pipeline (e.g. Vercel static hosting)
  if (!BASE_URL) {
    detectedMode = 'browser';
    return 'browser';
  }
  throw new ApiError(
    `Backend API (${BASE_URL}) tidak dapat dijangkau.`,
    0,
    true,
  );
}

async function requestServerJson<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 20000,
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const body = isJson ? await res.json() : null;

    if (!res.ok) {
      const msg =
        (body && typeof body.error === 'string' && body.error) ||
        `Permintaan gagal (HTTP ${res.status})`;
      throw new ApiError(msg, res.status, false);
    }

    if (!isJson) {
      throw new ApiError('Respons server bukan JSON (kemungkinan static hosting tanpa backend).', 404, true);
    }

    return body as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Waktu tunggu permintaan ke backend habis (timeout).', 408, false);
    }
    throw new ApiError(
      'Backend API tidak dapat dijangkau.',
      0,
      true,
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchHealth(): Promise<HealthResponse> {
  const serverHealth = await probeServerHealth();
  if (serverHealth) {
    return serverHealth;
  }

  if (BASE_URL) {
    throw new ApiError(`Backend API (${BASE_URL}) tidak dapat dijangkau.`, 0, true);
  }

  detectedMode = 'browser';
  const [analyses, experiments] = await Promise.all([
    listBrowserAnalyses(),
    listBrowserExperiments(),
  ]);

  return {
    status: 'ok',
    mode: 'browser',
    timestamp: new Date().toISOString(),
    engine: 'Browser Canvas 2D + ITU-R BT.601 YCbCr + IndexedDB',
    ffmpegAvailable: true,
    sampleAvailable: true,
    totalAnalyses: analyses.length,
    totalExperiments: experiments.length,
  };
}

export async function scanFrame(params: {
  frameBlob?: Blob;
  useSample?: boolean;
  preset: ResolutionPreset;
  lowThresh: number;
  highThresh: number;
  lossyQuality: number | null;
  save?: boolean;
  roiEnabled?: boolean;
  roiRadiusRatio?: number;
}): Promise<ScanFrameResponse> {
  const mode = await ensureMode();
  if (mode === 'browser') {
    return scanFrameInBrowser(params);
  }

  const form = new FormData();
  if (params.frameBlob) {
    form.append('frame', params.frameBlob, 'camera-frame.jpg');
  }
  if (params.useSample) {
    form.append('useSample', 'true');
  }
  form.append('preset', params.preset);
  form.append('lowThresh', String(params.lowThresh));
  form.append('highThresh', String(params.highThresh));
  form.append('lossyQuality', params.lossyQuality === null ? 'null' : String(params.lossyQuality));
  if (params.save) {
    form.append('save', 'true');
  }
  if (params.roiEnabled !== undefined) {
    form.append('roiEnabled', String(params.roiEnabled));
  }
  if (params.roiRadiusRatio !== undefined) {
    form.append('roiRadiusRatio', String(params.roiRadiusRatio));
  }

  try {
    return await requestServerJson<ScanFrameResponse>('/api/scan-frame', {
      method: 'POST',
      body: form,
    }, 15000);
  } catch (err) {
    if (err instanceof ApiError && err.isOffline && !BASE_URL) {
      detectedMode = 'browser';
      return scanFrameInBrowser(params);
    }
    throw err;
  }
}

export async function submitAnalysis(params: {
  file?: File;
  useSample?: boolean;
  preset: ResolutionPreset;
  lowThresh: number;
  highThresh: number;
  lossyQuality: number | null;
  roiEnabled?: boolean;
  roiRadiusRatio?: number;
}): Promise<{ kind: 'analysis'; data: AnalysisRecord } | { kind: 'job'; data: VideoJobStatus }> {
  const mode = await ensureMode();
  if (mode === 'browser') {
    const record = await analyzeMediaInBrowser(params);
    return { kind: 'analysis', data: record };
  }

  const form = new FormData();
  if (params.file) {
    form.append('file', params.file);
  }
  if (params.useSample) {
    form.append('useSample', 'true');
  }
  form.append('preset', params.preset);
  form.append('lowThresh', String(params.lowThresh));
  form.append('highThresh', String(params.highThresh));
  form.append('lossyQuality', params.lossyQuality === null ? 'null' : String(params.lossyQuality));
  if (params.roiEnabled !== undefined) {
    form.append('roiEnabled', String(params.roiEnabled));
  }
  if (params.roiRadiusRatio !== undefined) {
    form.append('roiRadiusRatio', String(params.roiRadiusRatio));
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 45000);

  try {
    const res = await fetch(`${BASE_URL}/api/analyses`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new ApiError('Server API tidak tersedia.', 404, true);
    }
    const body = await res.json();
    if (!res.ok) {
      throw new ApiError(body?.error || `HTTP ${res.status}`, res.status, false);
    }
    if (res.status === 202) {
      return { kind: 'job', data: body as VideoJobStatus };
    }
    return { kind: 'analysis', data: body as AnalysisRecord };
  } catch (err) {
    if (err instanceof ApiError && err.isOffline && !BASE_URL) {
      detectedMode = 'browser';
      const record = await analyzeMediaInBrowser(params);
      return { kind: 'analysis', data: record };
    }
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Waktu unggah atau pemrosesan habis.', 408, false);
    }
    if (!BASE_URL) {
      detectedMode = 'browser';
      const record = await analyzeMediaInBrowser(params);
      return { kind: 'analysis', data: record };
    }
    throw new ApiError('Backend API tidak dapat dijangkau.', 0, true);
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchVideoJob(jobId: string): Promise<VideoJobStatus> {
  return requestServerJson<VideoJobStatus>(`/api/jobs/${encodeURIComponent(jobId)}`);
}

export async function fetchAnalyses(
  search = '',
  status = '',
): Promise<AnalysisSummaryItem[]> {
  const mode = await ensureMode();
  if (mode === 'browser') {
    return listBrowserAnalyses(search, status);
  }

  const qs = new URLSearchParams();
  if (search.trim()) qs.set('search', search.trim());
  if (status.trim() && status !== 'all') qs.set('status', status.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';

  try {
    const data = await requestServerJson<{ items: AnalysisSummaryItem[] }>(`/api/analyses${suffix}`);
    return data.items;
  } catch (err) {
    if (err instanceof ApiError && err.isOffline && !BASE_URL) {
      detectedMode = 'browser';
      return listBrowserAnalyses(search, status);
    }
    throw err;
  }
}

export async function fetchAnalysisDetail(id: string): Promise<AnalysisRecord> {
  const mode = await ensureMode();
  if (mode === 'browser') {
    const rec = await getBrowserAnalysisById(id);
    if (!rec) throw new ApiError('Rekaman analisis tidak ditemukan di penyimpanan browser.', 404, false);
    return rec;
  }

  try {
    return await requestServerJson<AnalysisRecord>(`/api/analyses/${encodeURIComponent(id)}`);
  } catch (err) {
    if (err instanceof ApiError && err.isOffline && !BASE_URL) {
      detectedMode = 'browser';
      const rec = await getBrowserAnalysisById(id);
      if (!rec) throw new ApiError('Rekaman analisis tidak ditemukan.', 404, false);
      return rec;
    }
    throw err;
  }
}

export async function deleteAnalysis(id: string): Promise<void> {
  const mode = await ensureMode();
  if (mode === 'browser') {
    await deleteBrowserAnalysis(id);
    return;
  }

  try {
    await requestServerJson<{ deleted: boolean }>(`/api/analyses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch (err) {
    if (err instanceof ApiError && err.isOffline && !BASE_URL) {
      detectedMode = 'browser';
      await deleteBrowserAnalysis(id);
      return;
    }
    throw err;
  }
}

export async function runExperiment(params: {
  file?: File;
  useSample?: boolean;
  resolutions: ResolutionPreset[];
  qualities: number[];
  lowThresh: number;
  highThresh: number;
}): Promise<ExperimentSession> {
  const mode = await ensureMode();
  if (mode === 'browser') {
    return runExperimentInBrowser(params);
  }

  const form = new FormData();
  if (params.file) {
    form.append('file', params.file);
  }
  if (params.useSample) {
    form.append('useSample', 'true');
  }
  form.append('resolutions', JSON.stringify(params.resolutions));
  form.append('qualities', JSON.stringify(params.qualities));
  form.append('lowThresh', String(params.lowThresh));
  form.append('highThresh', String(params.highThresh));

  try {
    return await requestServerJson<ExperimentSession>('/api/experiments', {
      method: 'POST',
      body: form,
    }, 60000);
  } catch (err) {
    if (err instanceof ApiError && err.isOffline && !BASE_URL) {
      detectedMode = 'browser';
      return runExperimentInBrowser(params);
    }
    throw err;
  }
}

export async function fetchExperiments(): Promise<ExperimentSession[]> {
  const mode = await ensureMode();
  if (mode === 'browser') {
    return listBrowserExperiments();
  }

  try {
    const data = await requestServerJson<{ sessions: ExperimentSession[] }>('/api/experiments');
    return data.sessions;
  } catch (err) {
    if (err instanceof ApiError && err.isOffline && !BASE_URL) {
      detectedMode = 'browser';
      return listBrowserExperiments();
    }
    throw err;
  }
}
