import type {
  AnalysisRecord,
  AnalysisSummaryItem,
  ExperimentSession,
  HealthResponse,
  ResolutionPreset,
  ScanFrameResponse,
  VideoJobStatus,
} from '../types/api';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '';

export class ApiError extends Error {
  status: number;
  isOffline: boolean;

  constructor(message: string, status = 0, isOffline = false) {
    super(message);
    this.status = status;
    this.isOffline = isOffline;
  }
}

async function requestJson<T>(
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

    return body as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Waktu tunggu permintaan ke backend habis (timeout).', 408, false);
    }
    throw new ApiError(
      'Backend API tidak dapat dijangkau. Pastikan server backend sedang berjalan.',
      0,
      true,
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health', {}, 6000);
}

export async function scanFrame(params: {
  frameBlob?: Blob;
  useSample?: boolean;
  preset: ResolutionPreset;
  lowThresh: number;
  highThresh: number;
  lossyQuality: number | null;
  save?: boolean;
}): Promise<ScanFrameResponse> {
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

  return requestJson<ScanFrameResponse>('/api/scan-frame', {
    method: 'POST',
    body: form,
  }, 15000);
}

export async function submitAnalysis(params: {
  file?: File;
  useSample?: boolean;
  preset: ResolutionPreset;
  lowThresh: number;
  highThresh: number;
  lossyQuality: number | null;
}): Promise<{ kind: 'analysis'; data: AnalysisRecord } | { kind: 'job'; data: VideoJobStatus }> {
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

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 45000);

  try {
    const res = await fetch(`${BASE_URL}/api/analyses`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    const body = await res.json();
    if (!res.ok) {
      throw new ApiError(body?.error || `HTTP ${res.status}`, res.status, false);
    }
    if (res.status === 202) {
      return { kind: 'job', data: body as VideoJobStatus };
    }
    return { kind: 'analysis', data: body as AnalysisRecord };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Waktu unggah atau pemrosesan habis.', 408, false);
    }
    throw new ApiError('Backend API tidak dapat dijangkau.', 0, true);
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchVideoJob(jobId: string): Promise<VideoJobStatus> {
  return requestJson<VideoJobStatus>(`/api/jobs/${encodeURIComponent(jobId)}`);
}

export async function fetchAnalyses(
  search = '',
  status = '',
): Promise<AnalysisSummaryItem[]> {
  const qs = new URLSearchParams();
  if (search.trim()) qs.set('search', search.trim());
  if (status.trim() && status !== 'all') qs.set('status', status.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const data = await requestJson<{ items: AnalysisSummaryItem[] }>(`/api/analyses${suffix}`);
  return data.items;
}

export async function fetchAnalysisDetail(id: string): Promise<AnalysisRecord> {
  return requestJson<AnalysisRecord>(`/api/analyses/${encodeURIComponent(id)}`);
}

export async function deleteAnalysis(id: string): Promise<void> {
  await requestJson<{ deleted: boolean }>(`/api/analyses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function runExperiment(params: {
  file?: File;
  useSample?: boolean;
  resolutions: ResolutionPreset[];
  qualities: number[];
  lowThresh: number;
  highThresh: number;
}): Promise<ExperimentSession> {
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

  return requestJson<ExperimentSession>('/api/experiments', {
    method: 'POST',
    body: form,
  }, 60000);
}

export async function fetchExperiments(): Promise<ExperimentSession[]> {
  const data = await requestJson<{ sessions: ExperimentSession[] }>('/api/experiments');
  return data.sessions;
}
