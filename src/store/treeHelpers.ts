import type { Folder, RequestItem } from "../types/velloz";
import { uid } from "./defaults";

/**
 * Pure immutable tree operations for nested Collection -> Folder -> Request structures.
 */

export function upsertRequestInFolders(
  folders: Folder[],
  req: RequestItem,
  folderId?: string | null,
): [Folder[], boolean] {
  let updated = false;
  const next = folders.map((f) => {
    if (folderId && f.id === folderId) {
      updated = true;
      const exists = f.requests.some((r) => r.id === req.id);
      return {
        ...f,
        requests: exists ? f.requests.map((r) => (r.id === req.id ? req : r)) : [...f.requests, req],
      };
    }
    if (!folderId && f.requests.some((r) => r.id === req.id)) {
      updated = true;
      return {
        ...f,
        requests: f.requests.map((r) => (r.id === req.id ? req : r)),
      };
    }
    const [subFolders, subUpdated] = upsertRequestInFolders(f.folders, req, folderId);
    if (subUpdated) {
      updated = true;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, updated];
}

export function cloneRequestItem(req: RequestItem, appendCopy: boolean): RequestItem {
  return {
    ...req,
    id: uid("req"),
    name: appendCopy ? `${req.name} (Copy)` : req.name,
    params: req.params.map((p) => ({ ...p, id: uid("p") })),
    headers: req.headers.map((h) => ({ ...h, id: uid("h") })),
    auth: req.auth ? { ...req.auth } : undefined,
    body:
      req.body.mode === "urlencoded" || req.body.mode === "formdata"
        ? { ...req.body, entries: req.body.entries.map((e) => ({ ...e, id: uid("b") })) }
        : { ...req.body },
    settings: req.settings ? { ...req.settings } : undefined,
    examples: req.examples?.map((ex) => ({
      ...ex,
      id: uid("ex"),
      headers: ex.headers.map((h) => ({ ...h, id: uid("eh") })),
    })),
  };
}

export function cloneFolderTree(folder: Folder, appendCopy: boolean): Folder {
  return {
    ...folder,
    id: uid("fld"),
    name: appendCopy ? `${folder.name} (Copy)` : folder.name,
    folders: folder.folders.map((sub) => cloneFolderTree(sub, false)),
    requests: folder.requests.map((r) => cloneRequestItem(r, false)),
  };
}

export function folderContainsId(folder: Folder, targetId: string): boolean {
  if (folder.id === targetId) return true;
  return folder.folders.some((sub) => folderContainsId(sub, targetId));
}

export function insertSubfolderInFolders(
  folders: Folder[],
  parentFolderId: string,
  newFolder: Folder,
): Folder[] {
  return folders.map((f) => {
    if (f.id === parentFolderId) {
      return { ...f, folders: [...f.folders, newFolder] };
    }
    return { ...f, folders: insertSubfolderInFolders(f.folders, parentFolderId, newFolder) };
  });
}

export function removeFolderFromTree(folders: Folder[], folderId: string): Folder[] {
  return folders
    .filter((f) => f.id !== folderId)
    .map((f) => ({ ...f, folders: removeFolderFromTree(f.folders, folderId) }));
}

export function duplicateFolderInTree(
  folders: Folder[],
  folderId: string,
): [Folder[], Folder | null] {
  let cloned: Folder | null = null;
  const result: Folder[] = [];
  for (const f of folders) {
    if (f.id === folderId) {
      cloned = cloneFolderTree(f, true);
      result.push(f, cloned);
    } else {
      const [subFolders, subCloned] = duplicateFolderInTree(f.folders, folderId);
      if (subCloned) {
        cloned = subCloned;
        result.push({ ...f, folders: subFolders });
      } else {
        result.push(f);
      }
    }
  }
  return [result, cloned];
}

export function duplicateRequestInFolders(
  folders: Folder[],
  reqId: string,
): [Folder[], RequestItem | null] {
  let cloned: RequestItem | null = null;
  const next = folders.map((f) => {
    const idx = f.requests.findIndex((r) => r.id === reqId);
    if (idx >= 0) {
      cloned = cloneRequestItem(f.requests[idx], true);
      const nextReqs = [...f.requests];
      nextReqs.splice(idx + 1, 0, cloned);
      return { ...f, requests: nextReqs };
    }
    const [subFolders, subCloned] = duplicateRequestInFolders(f.folders, reqId);
    if (subCloned) {
      cloned = subCloned;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, cloned];
}

export function extractFolderFromTree(
  folders: Folder[],
  folderId: string,
): [Folder[], Folder | null] {
  let extracted: Folder | null = null;
  const next: Folder[] = [];
  for (const f of folders) {
    if (f.id === folderId) {
      extracted = f;
      continue;
    }
    const [subFolders, subExtracted] = extractFolderFromTree(f.folders, folderId);
    if (subExtracted) {
      extracted = subExtracted;
      next.push({ ...f, folders: subFolders });
    } else {
      next.push(f);
    }
  }
  return [next, extracted];
}

export function insertFolderRelative(
  folders: Folder[],
  folderToInsert: Folder,
  targetFolderId: string,
  position: "before" | "after" | "inside",
): [Folder[], boolean] {
  let inserted = false;
  const next: Folder[] = [];
  for (const f of folders) {
    if (f.id === targetFolderId) {
      inserted = true;
      if (position === "before") {
        next.push(folderToInsert, f);
      } else if (position === "after") {
        next.push(f, folderToInsert);
      } else {
        next.push({ ...f, folders: [...f.folders, folderToInsert] });
      }
      continue;
    }
    const [subFolders, subInserted] = insertFolderRelative(
      f.folders,
      folderToInsert,
      targetFolderId,
      position,
    );
    if (subInserted) {
      inserted = true;
      next.push({ ...f, folders: subFolders });
    } else {
      next.push(f);
    }
  }
  return [next, inserted];
}

export function extractRequestFromFolders(
  folders: Folder[],
  reqId: string,
): [Folder[], RequestItem | null] {
  let extracted: RequestItem | null = null;
  const next = folders.map((f) => {
    const idx = f.requests.findIndex((r) => r.id === reqId);
    if (idx >= 0) {
      extracted = f.requests[idx];
      return { ...f, requests: f.requests.filter((r) => r.id !== reqId) };
    }
    const [subFolders, subExtracted] = extractRequestFromFolders(f.folders, reqId);
    if (subExtracted) {
      extracted = subExtracted;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, extracted];
}

export function insertRequestRelativeInFolders(
  folders: Folder[],
  reqToInsert: RequestItem,
  targetReqId: string,
  position: "before" | "after",
): [Folder[], boolean] {
  let inserted = false;
  const next = folders.map((f) => {
    const idx = f.requests.findIndex((r) => r.id === targetReqId);
    if (idx >= 0) {
      inserted = true;
      const nextReqs = [...f.requests];
      nextReqs.splice(position === "before" ? idx : idx + 1, 0, reqToInsert);
      return { ...f, requests: nextReqs };
    }
    const [subFolders, subInserted] = insertRequestRelativeInFolders(
      f.folders,
      reqToInsert,
      targetReqId,
      position,
    );
    if (subInserted) {
      inserted = true;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, inserted];
}

export function appendRequestToFolder(
  folders: Folder[],
  reqToInsert: RequestItem,
  targetFolderId: string,
): [Folder[], boolean] {
  let inserted = false;
  const next = folders.map((f) => {
    if (f.id === targetFolderId) {
      inserted = true;
      return { ...f, requests: [...f.requests, reqToInsert] };
    }
    const [subFolders, subInserted] = appendRequestToFolder(
      f.folders,
      reqToInsert,
      targetFolderId,
    );
    if (subInserted) {
      inserted = true;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, inserted];
}

export function moveFolderStepInTree(
  folders: Folder[],
  folderId: string,
  direction: "up" | "down",
): [Folder[], boolean] {
  const idx = folders.findIndex((f) => f.id === folderId);
  if (idx >= 0) {
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= folders.length) return [folders, false];
    const next = [...folders];
    const [item] = next.splice(idx, 1);
    next.splice(targetIdx, 0, item);
    return [next, true];
  }
  let moved = false;
  const next = folders.map((f) => {
    const [subFolders, subMoved] = moveFolderStepInTree(f.folders, folderId, direction);
    if (subMoved) {
      moved = true;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, moved];
}

export function moveRequestStepInFolders(
  folders: Folder[],
  reqId: string,
  direction: "up" | "down",
): [Folder[], boolean] {
  let moved = false;
  const next = folders.map((f) => {
    const idx = f.requests.findIndex((r) => r.id === reqId);
    if (idx >= 0) {
      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= f.requests.length) return f;
      moved = true;
      const nextReqs = [...f.requests];
      const [item] = nextReqs.splice(idx, 1);
      nextReqs.splice(targetIdx, 0, item);
      return { ...f, requests: nextReqs };
    }
    const [subFolders, subMoved] = moveRequestStepInFolders(f.folders, reqId, direction);
    if (subMoved) {
      moved = true;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, moved];
}

export function renameFolderInTree(folders: Folder[], folderId: string, name: string): Folder[] {
  return folders.map((f) => ({
    ...f,
    name: f.id === folderId ? name : f.name,
    folders: renameFolderInTree(f.folders, folderId, name),
  }));
}

export function renameRequestInFolders(
  folders: Folder[],
  reqId: string,
  name: string,
): Folder[] {
  return folders.map((f) => ({
    ...f,
    requests: f.requests.map((r) => (r.id === reqId ? { ...r, name } : r)),
    folders: renameRequestInFolders(f.folders, reqId, name),
  }));
}

export function removeRequestFromFolders(folders: Folder[], reqId: string): Folder[] {
  return folders.map((f) => ({
    ...f,
    requests: f.requests.filter((r) => r.id !== reqId),
    folders: removeRequestFromFolders(f.folders, reqId),
  }));
}

export function findFolderById(folders: Folder[], folderId: string): Folder | null {
  for (const f of folders) {
    if (f.id === folderId) return f;
    const nested = findFolderById(f.folders, folderId);
    if (nested) return nested;
  }
  return null;
}

export function collectFolderRequestIds(folder: Folder): Set<string> {
  const ids = new Set<string>();
  const walk = (node: Folder) => {
    for (const req of node.requests) ids.add(req.id);
    for (const sub of node.folders) walk(sub);
  };
  walk(folder);
  return ids;
}

export function findRequestParentFolderId(folders: Folder[], reqId: string): string | null {
  for (const f of folders) {
    if (f.requests.some((r) => r.id === reqId)) return f.id;
    const nested = findRequestParentFolderId(f.folders, reqId);
    if (nested) return nested;
  }
  return null;
}

export function collectFolderIds(folder: Folder): Set<string> {
  const ids = new Set<string>();
  const walk = (node: Folder) => {
    ids.add(node.id);
    for (const sub of node.folders) walk(sub);
  };
  walk(folder);
  return ids;
}
