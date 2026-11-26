import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { PipelineArtifacts } from './pipeline.ts';
import type {
  AnalysisRecord,
  AnalysisSummaryItem,
  ExperimentSession,
  VideoJobStatus,
} from './types.ts';

const STORAGE_ROOT = path.resolve(process.env.STORAGE_DIR || './storage');
const ARTIFACTS_DIR = path.join(STORAGE_ROOT, 'artifacts');
const DB_PATH = path.resolve(process.env.DB_PATH || path.join(STORAGE_ROOT, 'ripen.db'));

const ALLOWED_ARTIFACT_FILES = new Set([
  'downscaled.webp',
  'masked.webp',
  'lossy.webp',
  'y_channel.png',
  'cb_channel.png',
  'cr_channel.png',
]);

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  fs.mkdirSync(STORAGE_ROOT, { recursive: true });
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS analyses (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_filename TEXT NOT NULL,
      preset TEXT NOT NULL,
      resolution_label TEXT NOT NULL,
      lossy_quality INTEGER,
      mean_cr REAL,
      mean_cb REAL,
      total_chroma_mse REAL,
      status TEXT NOT NULL,
      latency_total_ms REAL NOT NULL,
      payload_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_analyses_created_at ON analyses(created_at DESC);

    CREATE TABLE IF NOT EXISTS experiments (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      source_filename TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_experiments_created_at ON experiments(created_at DESC);

    CREATE TABLE IF NOT EXISTS jobs (
      job_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      progress_pct INTEGER NOT NULL,
      message TEXT NOT NULL,
      analysis_id TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  dbInstance = db;
  return db;
}

export function saveArtifactsToDisk(id: string, artifacts: PipelineArtifacts): void {
  const dir = path.join(ARTIFACTS_DIR, sanitizeId(id));
  fs.mkdirSync(dir, { recursive: true });

  fs.writeFileSync(path.join(dir, 'downscaled.webp'), artifacts.downscaledWebp);
  fs.writeFileSync(path.join(dir, 'masked.webp'), artifacts.maskedWebp);
  if (artifacts.lossyWebp) {
    fs.writeFileSync(path.join(dir, 'lossy.webp'), artifacts.lossyWebp);
  }
  fs.writeFileSync(path.join(dir, 'y_channel.png'), artifacts.yChannelPng);
  fs.writeFileSync(path.join(dir, 'cb_channel.png'), artifacts.cbChannelPng);
  fs.writeFileSync(path.join(dir, 'cr_channel.png'), artifacts.crChannelPng);
}

export function resolveArtifactFilePath(id: string, file: string): string | null {
  if (!ALLOWED_ARTIFACT_FILES.has(file)) {
    return null;
  }
  const safeId = sanitizeId(id);
  const fullPath = path.join(ARTIFACTS_DIR, safeId, file);
  if (!fullPath.startsWith(ARTIFACTS_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(fullPath)) {
    return null;
  }
  return fullPath;
}

export function insertAnalysisRecord(record: AnalysisRecord): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO analyses (
      id, created_at, source_type, source_filename, preset, resolution_label,
      lossy_quality, mean_cr, mean_cb, total_chroma_mse, status, latency_total_ms, payload_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    record.id,
    record.createdAt,
    record.sourceType,
    record.sourceFilename,
    record.stage1.preset,
    `${record.stage1.outputWidth}x${record.stage1.outputHeight}`,
    record.metrics.lossyQuality,
    record.metrics.meanCr,
    record.metrics.meanCb,
    record.metrics.totalChromaMse,
    record.classification.status,
    record.metrics.latencyMs.totalMs,
    JSON.stringify(record),
  );
}

export function listAnalyses(search = '', statusFilter = ''): AnalysisSummaryItem[] {
  const db = getDb();
  let query = `
    SELECT id, created_at, source_type, source_filename, resolution_label, preset,
           lossy_quality, mean_cr, mean_cb, total_chroma_mse, status, latency_total_ms
    FROM analyses
  `;
  const clauses: string[] = [];
  const params: Array<string> = [];

  if (search.trim()) {
    clauses.push(`(source_filename LIKE ? OR status LIKE ? OR id LIKE ?)`);
    const q = `%${search.trim()}%`;
    params.push(q, q, q);
  }
  if (statusFilter.trim() && statusFilter !== 'all') {
    clauses.push(`status = ?`);
    params.push(statusFilter.trim());
  }

  if (clauses.length > 0) {
    query += ` WHERE ${clauses.join(' AND ')}`;
  }
  query += ` ORDER BY created_at DESC LIMIT 200`;

  const rows = db.prepare(query).all(...params) as Array<{
    id: string;
    created_at: string;
    source_type: AnalysisSummaryItem['sourceType'];
    source_filename: string;
    resolution_label: string;
    preset: AnalysisSummaryItem['preset'];
    lossy_quality: number | null;
    mean_cr: number | null;
    mean_cb: number | null;
    total_chroma_mse: number | null;
    status: AnalysisSummaryItem['status'];
    latency_total_ms: number;
  }>;

  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    sourceType: row.source_type,
    sourceFilename: row.source_filename,
    resolutionLabel: row.resolution_label,
    preset: row.preset,
    lossyQuality: row.lossy_quality,
    meanCr: row.mean_cr,
    meanCb: row.mean_cb,
    totalChromaMse: row.total_chroma_mse,
    status: row.status,
    latencyTotalMs: row.latency_total_ms,
    thumbnailUrl: `/api/artifacts/${row.id}/downscaled.webp`,
  }));
}

export function getAnalysisById(id: string): AnalysisRecord | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT payload_json FROM analyses WHERE id = ?`)
    .get(sanitizeId(id)) as { payload_json: string } | undefined;
  if (!row) return null;
  return JSON.parse(row.payload_json) as AnalysisRecord;
}

export function deleteAnalysisById(id: string): boolean {
  const db = getDb();
  const safeId = sanitizeId(id);
  const res = db.prepare(`DELETE FROM analyses WHERE id = ?`).run(safeId);
  if (res.changes > 0) {
    const dir = path.join(ARTIFACTS_DIR, safeId);
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  }
  return false;
}

export function insertExperimentSession(session: ExperimentSession): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO experiments (id, created_at, source_filename, payload_json)
    VALUES (?, ?, ?, ?)
  `).run(session.id, session.createdAt, session.sourceFilename, JSON.stringify(session));
}

export function listExperimentSessions(): ExperimentSession[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT payload_json FROM experiments ORDER BY created_at DESC LIMIT 50`)
    .all() as Array<{ payload_json: string }>;
  return rows.map((r) => JSON.parse(r.payload_json) as ExperimentSession);
}

export function upsertJobStatus(job: VideoJobStatus): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO jobs (job_id, status, progress_pct, message, analysis_id, error, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(job_id) DO UPDATE SET
      status = excluded.status,
      progress_pct = excluded.progress_pct,
      message = excluded.message,
      analysis_id = excluded.analysis_id,
      error = excluded.error,
      updated_at = excluded.updated_at
  `).run(
    job.jobId,
    job.status,
    job.progressPct,
    job.message,
    job.analysisId ?? null,
    job.error ?? null,
    job.createdAt,
    job.updatedAt,
  );
}

export function getJobStatus(jobId: string): VideoJobStatus | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM jobs WHERE job_id = ?`)
    .get(sanitizeId(jobId)) as
    | {
        job_id: string;
        status: VideoJobStatus['status'];
        progress_pct: number;
        message: string;
        analysis_id: string | null;
        error: string | null;
        created_at: string;
        updated_at: string;
      }
    | undefined;
  if (!row) return null;
  return {
    jobId: row.job_id,
    status: row.status,
    progressPct: row.progress_pct,
    message: row.message,
    analysisId: row.analysis_id ?? undefined,
    error: row.error ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getDbCounts(): { totalAnalyses: number; totalExperiments: number } {
  const db = getDb();
  const a = db.prepare(`SELECT COUNT(*) as cnt FROM analyses`).get() as { cnt: number };
  const e = db.prepare(`SELECT COUNT(*) as cnt FROM experiments`).get() as { cnt: number };
  return { totalAnalyses: a.cnt, totalExperiments: e.cnt };
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '');
}
