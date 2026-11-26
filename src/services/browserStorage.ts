import type {
  AnalysisRecord,
  AnalysisSummaryItem,
  ExperimentSession,
} from '../types/api';

const DB_NAME = 'ripen_browser_db';
const DB_VERSION = 1;
const STORE_ANALYSES = 'analyses';
const STORE_EXPERIMENTS = 'experiments';

const memoryAnalyses = new Map<string, AnalysisRecord>();
const memoryExperiments = new Map<string, ExperimentSession>();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_ANALYSES)) {
          db.createObjectStore(STORE_ANALYSES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_EXPERIMENTS)) {
          db.createObjectStore(STORE_EXPERIMENTS, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function toSummaryItem(record: AnalysisRecord): AnalysisSummaryItem {
  return {
    id: record.id,
    createdAt: record.createdAt,
    sourceType: record.sourceType,
    sourceFilename: record.sourceFilename,
    resolutionLabel: `${record.stage1.outputWidth}x${record.stage1.outputHeight}`,
    preset: record.stage1.preset,
    lossyQuality: record.metrics.lossyQuality,
    meanCr: record.metrics.meanCr,
    meanCb: record.metrics.meanCb,
    totalChromaMse: record.metrics.totalChromaMse,
    status: record.classification.status,
    latencyTotalMs: record.metrics.latencyMs.totalMs,
    thumbnailUrl: record.artifacts.downscaled,
  };
}

export async function saveBrowserAnalysis(record: AnalysisRecord): Promise<void> {
  memoryAnalyses.set(record.id, record);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_ANALYSES, 'readwrite');
      tx.objectStore(STORE_ANALYSES).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function listBrowserAnalyses(
  search = '',
  status = '',
): Promise<AnalysisSummaryItem[]> {
  const db = await openDb();
  let allRecords: AnalysisRecord[] = [];

  if (db) {
    allRecords = await new Promise<AnalysisRecord[]>((resolve) => {
      try {
        const tx = db.transaction(STORE_ANALYSES, 'readonly');
        const req = tx.objectStore(STORE_ANALYSES).getAll();
        req.onsuccess = () => {
          db.close();
          resolve((req.result as AnalysisRecord[]) || []);
        };
        req.onerror = () => {
          db.close();
          resolve(Array.from(memoryAnalyses.values()));
        };
      } catch {
        db.close();
        resolve(Array.from(memoryAnalyses.values()));
      }
    });
  } else {
    allRecords = Array.from(memoryAnalyses.values());
  }

  const q = search.trim().toLowerCase();
  const filtered = allRecords
    .filter((rec) => {
      if (status.trim() && status !== 'all' && rec.classification.status !== status) {
        return false;
      }
      if (!q) return true;
      return (
        rec.sourceFilename.toLowerCase().includes(q) ||
        rec.id.toLowerCase().includes(q) ||
        rec.classification.status.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return filtered.map(toSummaryItem);
}

export async function getBrowserAnalysisById(id: string): Promise<AnalysisRecord | null> {
  const mem = memoryAnalyses.get(id);
  if (mem) return mem;

  const db = await openDb();
  if (!db) return null;

  return new Promise<AnalysisRecord | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_ANALYSES, 'readonly');
      const req = tx.objectStore(STORE_ANALYSES).get(id);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as AnalysisRecord | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteBrowserAnalysis(id: string): Promise<boolean> {
  memoryAnalyses.delete(id);
  const db = await openDb();
  if (!db) return true;

  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_ANALYSES, 'readwrite');
      tx.objectStore(STORE_ANALYSES).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function saveBrowserExperiment(session: ExperimentSession): Promise<void> {
  memoryExperiments.set(session.id, session);
  const db = await openDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_EXPERIMENTS, 'readwrite');
      tx.objectStore(STORE_EXPERIMENTS).put(session);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function listBrowserExperiments(): Promise<ExperimentSession[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryExperiments.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  return new Promise<ExperimentSession[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_EXPERIMENTS, 'readonly');
      const req = tx.objectStore(STORE_EXPERIMENTS).getAll();
      req.onsuccess = () => {
        db.close();
        const rows = ((req.result as ExperimentSession[]) || []).sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        );
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        resolve(Array.from(memoryExperiments.values()));
      };
    } catch {
      db.close();
      resolve(Array.from(memoryExperiments.values()));
    }
  });
}
