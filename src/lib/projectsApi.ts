import type { AnimationClip, Bone, SpriteSlice, VfxTextureAsset } from '../types/editor';
import { clearTokenCache, getAuthToken } from './auth';
import { NEON_API_URL } from './neonConfig';

export type FolderRole = 'owner' | 'editor' | 'viewer';

export interface UserProfile {
  userId: string;
  username: string;
  displayName: string;
  updatedAt: string;
}

export interface ProjectFolder {
  id: string;
  name: string;
  createdAt: string;
  role: FolderRole;
  isShared: boolean;
  ownerUserId: string;
  ownerUsername: string | null;
  ownerDisplayName: string | null;
  memberCount: number;
}

export interface FolderMember {
  userId: string;
  username: string | null;
  displayName: string;
  role: FolderRole;
  joinedAt: string;
  isSelf: boolean;
}

export interface FolderInvite {
  id: string;
  folderId: string;
  inviteCode: string;
  invitedUsername: string | null;
  role: 'editor' | 'viewer';
  expiresAt: string;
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
  folderName: string | null;
  name: string;
  thumbnail: string;
  boneCount: number;
  sliceCount: number;
  animCount: number;
  role: FolderRole;
  isReadOnly: boolean;
  canDelete: boolean;
  canMove: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectRecord extends ProjectMeta {
  data: ProjectPayload;
}

export class ApiError extends Error {
  status: number;
  updatedAt?: string;

  constructor(message: string, status: number, updatedAt?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.updatedAt = updatedAt;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}, retryOn401 = true): Promise<T> {
  const token = await getAuthToken(!retryOn401);
  if (!token) {
    throw new ApiError('Not signed in', 401);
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
  let body: { error?: string; updatedAt?: string } & T;
  try {
    body = (await res.json()) as { error?: string; updatedAt?: string } & T;
  } catch {
    throw new ApiError(`Request failed (${res.status})`, res.status);
  }
  if (!res.ok) {
    throw new ApiError(body?.error || `Request failed (${res.status})`, res.status, body?.updatedAt);
  }
  return body;
}

// ---------- Profile ----------
export async function getProfile(): Promise<UserProfile | null> {
  const res = await apiFetch<{ profile: UserProfile | null }>('/api/profile');
  return res.profile;
}

export async function updateProfile(input: { username: string; displayName?: string }): Promise<UserProfile> {
  const res = await apiFetch<{ profile: UserProfile }>('/api/profile', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
  return res.profile;
}

// ---------- Folders ----------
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

// ---------- Sharing & Invites ----------
export async function getFolderMembers(folderId: string): Promise<{
  role: FolderRole;
  members: FolderMember[];
  invites: FolderInvite[];
}> {
  return apiFetch(`/api/folders/${folderId}/members`);
}

export async function createFolderInvite(
  folderId: string,
  input: { username?: string; role: 'editor' | 'viewer'; expiresInDays?: number },
): Promise<FolderInvite> {
  const res = await apiFetch<{ invite: FolderInvite }>(`/api/folders/${folderId}/invites`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.invite;
}

export async function revokeFolderInvite(folderId: string, inviteId: string): Promise<void> {
  await apiFetch(`/api/folders/${folderId}/invites/${inviteId}`, { method: 'DELETE' });
}

export async function removeFolderMember(folderId: string, targetUserId: string): Promise<void> {
  await apiFetch(`/api/folders/${folderId}/members/${encodeURIComponent(targetUserId)}`, {
    method: 'DELETE',
  });
}

export async function acceptFolderInvite(code: string): Promise<{
  folderId: string;
  folderName: string;
  role: 'editor' | 'viewer';
}> {
  return apiFetch('/api/invites/accept', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

// ---------- Projects ----------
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
    expectedUpdatedAt: string;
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
