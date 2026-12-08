/**
 * "Save to folder": write recordings (and interval screenshots) straight to a folder the user
 * picked, instead of keeping them in memory and downloading at the end. Chromium only
 * (File System Access API). The folder handle is kept in IndexedDB so it survives reloads;
 * the browser asks again for write access after a restart.
 */

const DB = "capture-viewer";
const STORE = "handles";
const KEY = "saveFolder";

export function folderSaveSupported(): boolean {
  return typeof window.showDirectoryPicker === "function";
}

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function loadFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const h = await tx<unknown>("readonly", (s) => s.get(KEY));
    return h instanceof FileSystemDirectoryHandle ? h : null;
  } catch {
    return null;
  }
}

/** Ask the user for a folder (needs a click / key press) and remember it. */
export async function chooseFolder(): Promise<FileSystemDirectoryHandle> {
  const handle = await window.showDirectoryPicker!({ id: "capture-viewer", mode: "readwrite", startIn: "videos" });
  await tx("readwrite", (s) => s.put(handle, KEY));
  return handle;
}

/** Make sure we may write to the folder; prompts if needed, so call from a click / key press. */
export async function ensureWritable(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const opts = { mode: "readwrite" as const };
  if ((await handle.queryPermission?.(opts)) === "granted") return true;
  return (await handle.requestPermission?.(opts)) === "granted";
}

export async function createFile(dir: FileSystemDirectoryHandle, name: string): Promise<FileSystemWritableFileStream> {
  const file = await dir.getFileHandle(name, { create: true });
  return file.createWritable();
}
