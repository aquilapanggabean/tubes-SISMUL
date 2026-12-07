import type { ResolutionPreset, ScanFrameResponse } from '../types/api';
import { scanFrameInBrowser } from './browserPipeline';

export interface ScanParams {
  frameBlob?: Blob;
  useSample?: boolean;
  sampleVariant?: 'single' | 'multi';
  preset: ResolutionPreset;
  lowThresh: number;
  highThresh: number;
  lossyQuality: number | null;
  roiEnabled?: boolean;
  roiRadiusRatio?: number;
}

export async function scanFrame(params: ScanParams): Promise<ScanFrameResponse> {
  const form = new FormData();
  if (params.frameBlob) form.append('frame', params.frameBlob, 'frame.jpg');
  if (params.useSample) form.append('useSample', 'true');
  if (params.sampleVariant) form.append('sampleVariant', params.sampleVariant);

  form.append('preset', params.preset);
  form.append('lowThresh', String(params.lowThresh));
  form.append('highThresh', String(params.highThresh));
  form.append('lossyQuality', params.lossyQuality === null ? 'null' : String(params.lossyQuality));

  if (params.roiEnabled !== undefined) form.append('roiEnabled', String(params.roiEnabled));
  if (params.roiRadiusRatio !== undefined) {
    form.append('roiRadiusRatio', String(params.roiRadiusRatio));
  }

  try {
    const res = await fetch('/api/scan-frame', { method: 'POST', body: form });
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    if (!res.ok || !isJson) {
      return scanFrameInBrowser(params);
    }
    return (await res.json()) as ScanFrameResponse;
  } catch {
    // Fallback langsung di browser jika deploy static (misal Vercel)
    return scanFrameInBrowser(params);
  }
}
