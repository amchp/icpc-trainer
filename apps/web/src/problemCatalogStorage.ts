import type { StoredCatalog } from "./problemSnapshot.js";

// One atomic record. Storage is optional in private mode and on quota errors.
function access<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve, reject) => {
    const request = indexedDB.open("icpc-problem-catalog", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("catalog");
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve(undefined);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction("catalog", mode);
        const op = run(tx.objectStore("catalog"));
        tx.oncomplete = () => resolve(op.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  }).catch(() => undefined);
}

// On hover, avoid cloning thousands of rows just to decide whether to prefetch.
export async function hasCatalog() {
  return (await access("readonly", store => store.getKey("v1"))) !== undefined;
}

export async function readCatalog(): Promise<StoredCatalog | undefined> {
  const saved = await access<StoredCatalog>("readonly", store => store.get("v1"));
  if (!saved || typeof saved.versions?.catalog !== "string" || typeof saved.versions.statistics !== "string" ||
      !Array.isArray(saved.catalog?.problems) || !Array.isArray(saved.catalog.tags) ||
      !Array.isArray(saved.statistics) || saved.catalog.problems.length !== saved.statistics.length) return undefined;
  const { catalog, statistics, versions } = saved;
  if (!catalog.problems.every((row, i) => Array.isArray(row) && Number.isSafeInteger(row[0]) &&
    Number.isSafeInteger(row[1]) && typeof catalog.contests?.[row[1]] === "string" &&
    typeof row[2] === "string" && typeof row[3] === "string" && typeof row[4] === "string" &&
    Array.isArray(row[5]) && row[5].every(tag => typeof catalog.tags[tag] === "string") &&
    Array.isArray(statistics[i]) && statistics[i].length === 2 && statistics[i].every(Number.isFinite))) return undefined;
  return { catalog, statistics, versions: { catalog: versions.catalog, statistics: versions.statistics } };
}

export function saveCatalog({ catalog, statistics, versions }: StoredCatalog) {
  // Whitelist fields even when passed a complete snapshot.
  return access("readwrite", store => store.put({ catalog, statistics, versions: {
    catalog: versions.catalog, statistics: versions.statistics
  } }, "v1"));
}
