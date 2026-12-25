import type { AnimationClip, Bone, SpriteSlice, VfxTextureAsset } from '../types/editor';
import { clearTokenCache, getAuthToken } from './auth';
import { NEON_API_URL } from './neonConfig';

export interface ProjectFolder {
  id: string;
  name: string;
  createdAt: string;
}

export interface ProjectPayload {
  sheetDataUrl: string;
  slices: SpriteSlice[];
  sliceCounter: number;
  bones: Bone[];
  boneCounter: number;
  animations: Record<string, AnimationClip>;
  currentAnimId: string;
  vfxTextures: Record<string, VfxTextureAsset>;
  vfxTextureCounter: number;
  ikChainLen: number;
  ikPullRoot: boolean;
  onionPrev: number;
  onionNext: number;
  onionStep: number;
}

export interface ProjectMeta {
  id: string;
  folderId: string | null;
  name: string;
  thumbnail: string;
  boneCount: number;
  sliceCount: number;
  animCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectRecord extends ProjectMeta {
  data: ProjectPayload;
}

async function apiFetch<T>(path: string, init: RequestInit = {}, retryOn401 = true): Promise<T> {
  const token = await getAuthToken(!retryOn401);
  if (!token) {
    throw new Error('Not signed in');
  }
  const res = await fetch(`${NEON_API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
  });
  if (res.status === 401 && retryOn401) {
    clearTokenCache();
    return apiFetch<T>(path, init, false);
  }
  let body: { error?: string } & T;
  try {
    body = (await res.json()) as { error?: string } & T;
  } catch {
    throw new Error(`Request failed (${res.status})`);
  }
  if (!res.ok) {
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return body;
}

export async function listFolders(): Promise<ProjectFolder[]> {
  const res = await apiFetch<{ folders: ProjectFolder[] }>('/api/folders');
  return res.folders;
}

export async function createFolder(name: string): Promise<ProjectFolder> {
  const res = await apiFetch<{ folder: ProjectFolder }>('/api/folders', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  return res.folder;
}

export async function renameFolder(id: string, name: string): Promise<ProjectFolder> {
  const res = await apiFetch<{ folder: ProjectFolder }>(`/api/folders/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
  return res.folder;
}

export async function deleteFolder(id: string): Promise<void> {
  await apiFetch(`/api/folders/${id}`, { method: 'DELETE' });
}

export async function listProjects(): Promise<ProjectMeta[]> {
  const res = await apiFetch<{ projects: ProjectMeta[] }>('/api/projects');
  return res.projects;
}

export async function getProject(id: string): Promise<ProjectRecord> {
  const res = await apiFetch<{ project: ProjectRecord }>(`/api/projects/${id}`);
  return res.project;
}

export async function createProject(input: {
  name: string;
  folderId: string | null;
  thumbnail: string;
  boneCount: number;
  sliceCount: number;
  animCount: number;
  data: ProjectPayload;
}): Promise<ProjectMeta> {
  const res = await apiFetch<{ project: ProjectMeta }>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.project;
}

export async function updateProject(
  id: string,
  patch: Partial<{
    name: string;
    folderId: string | null;
    thumbnail: string;
    boneCount: number;
    sliceCount: number;
    animCount: number;
    data: ProjectPayload;
  }>,
): Promise<ProjectMeta> {
  const res = await apiFetch<{ project: ProjectMeta }>(`/api/projects/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.project;
}

export async function deleteProject(id: string): Promise<void> {
  await apiFetch(`/api/projects/${id}`, { method: 'DELETE' });
}

export function loadImageToCanvas(dataUrl: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = Math.max(1, img.width);
      c.height = Math.max(1, img.height);
      c.getContext('2d')?.drawImage(img, 0, 0);
      resolve(c);
    };
    img.onerror = (err) => reject(err);
    img.src = dataUrl;
  });
}

export function makeBlankSheetCanvas(w = 512, h = 512): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
