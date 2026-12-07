export type ResolutionPreset = 'original' | '1080p' | '720p' | '360p';

export type RipenessStatus = 'Matang' | 'Mengkal' | 'Mentah' | 'Unavailable';

export type InputSourceType = 'image' | 'video' | 'camera' | 'sample';

export interface Stage1Metadata {
  preset: ResolutionPreset;
  inputWidth: number;
  inputHeight: number;
  outputWidth: number;
  outputHeight: number;
  upscaled: boolean;
  scaleFactor: number;
  interpolation: string;
}

export interface Stage2Metadata {
  colorSpace: 'YCbCr (ITU-R BT.601 Full-Range)';
  lowThresh: number;
  highThresh: number;
  totalPixels: number;
  validPixels: number;
  shadowPixels: number;
  glarePixels: number;
  validRatio: number;
}

export interface LatencyBreakdown {
  stage1Ms: number;
  stage2Ms: number;
  lossyMs: number;
  featureMs: number;
  totalMs: number;
}

export interface HistogramSet {
  bins: number[]; // 32 bins: 0..31 representing [0-7], [8-15], ..., [248-255]
  binLabels: string[];
  yOriginal: number[];
  cbOriginal: number[];
  crOriginal: number[];
  cbLossy: number[] | null;
  crLossy: number[] | null;
}

export interface ShelfLifeEstimate {
  estimatedDays: number | null;
  rangeLabel: string;
  isUncalibratedPrototype: true;
  disclaimer: string;
}

export interface PrototypeClassification {
  status: RipenessStatus;
  method: 'Rule-Based Threshold (mean_cr, Prototype)';
  ruleApplied: string;
  shelfLife: ShelfLifeEstimate;
}

export interface AnalysisMetrics {
  meanY: number | null;
  meanCb: number | null;
  meanCr: number | null;
  meanCbLossy: number | null;
  meanCrLossy: number | null;
  lossyQuality: number | null;
  mseCb: number | null;
  mseCr: number | null;
  totalChromaMse: number | null;
  mseStatus: 'computed' | 'unavailable_no_valid_pixels' | 'unavailable_no_reference';
  accuracyStatus: 'unavailable_no_ground_truth';
  latencyMs: LatencyBreakdown;
}

export interface ArtifactUrls {
  downscaled: string;
  masked: string;
  lossy: string | null;
  yChannel: string;
  cbChannel: string;
  crChannel: string;
}

export interface VideoFrameSummary {
  frameIndex: number;
  timestampSec: number;
  meanCb: number | null;
  meanCr: number | null;
  mseCb: number | null;
  mseCr: number | null;
  totalChromaMse: number | null;
  validRatio: number;
  status: RipenessStatus;
  latencyMs: number;
}

export interface CircularRoiConfig {
  enabled: boolean;
  centerX: number; // normalized 0..1
  centerY: number; // normalized 0..1
  radiusRatio: number; // 0.3..1.0 relative to min(width,height)/2
}

export interface CircularDetection {
  id: number;
  cx: number; // normalized 0..1 of image width
  cy: number; // normalized 0..1 of image height
  r: number; // normalized 0..1 of min(width, height)
  meanCr: number;
  meanCb: number;
  pixelCount: number;
  status: RipenessStatus;
  summaryLabel: string;
}

export interface AnalysisRecord {
  id: string;
  createdAt: string;
  sourceType: InputSourceType;
  sourceFilename: string;
  stage1: Stage1Metadata;
  stage2: Stage2Metadata;
  metrics: AnalysisMetrics;
  classification: PrototypeClassification;
  histograms: HistogramSet;
  artifacts: ArtifactUrls;
  roi?: CircularRoiConfig;
  detections?: CircularDetection[];
  videoFrames?: VideoFrameSummary[];
  notes?: string;
}

export interface AnalysisSummaryItem {
  id: string;
  createdAt: string;
  sourceType: InputSourceType;
  sourceFilename: string;
  resolutionLabel: string;
  preset: ResolutionPreset;
  lossyQuality: number | null;
  meanCr: number | null;
  meanCb: number | null;
  totalChromaMse: number | null;
  status: RipenessStatus;
  latencyTotalMs: number;
  thumbnailUrl: string;
}

export interface ScanFrameResponse {
  scannedAt: string;
  stage1: Stage1Metadata;
  stage2: Stage2Metadata;
  metrics: AnalysisMetrics;
  classification: PrototypeClassification;
  histograms: HistogramSet;
  maskedPreviewDataUrl: string;
  roi: CircularRoiConfig;
  detections: CircularDetection[];
  savedId?: string;
}

export interface VideoJobStatus {
  jobId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progressPct: number;
  message: string;
  analysisId?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExperimentRunRow {
  preset: ResolutionPreset;
  outputWidth: number;
  outputHeight: number;
  lossyQuality: number;
  meanCb: number | null;
  meanCr: number | null;
  meanCbLossy: number | null;
  meanCrLossy: number | null;
  mseCb: number | null;
  mseCr: number | null;
  totalChromaMse: number | null;
  validRatio: number;
  status: RipenessStatus;
  baselineStatus: RipenessStatus;
  statusChanged: boolean;
  latencyTotalMs: number;
}

export interface ExperimentSession {
  id: string;
  createdAt: string;
  sourceFilename: string;
  lowThresh: number;
  highThresh: number;
  resolutions: ResolutionPreset[];
  qualities: number[];
  rows: ExperimentRunRow[];
}

export interface HealthResponse {
  status: 'ok';
  timestamp: string;
  engine: string;
  ffmpegAvailable: boolean;
  sampleAvailable: boolean;
  totalAnalyses: number;
  totalExperiments: number;
}
