import { useCallback, useEffect, useMemo, useState } from 'react';
import { Folder, FolderOpen, FolderPlus, LogOut, Pencil, Plus, Trash2 } from 'lucide-react';
import { authClient, clearTokenCache } from '../lib/auth';
import {
  createFolder,
  deleteFolder,
  deleteProject,
  listFolders,
  listProjects,
  renameFolder,
  updateProject,
  type ProjectFolder,
  type ProjectMeta,
} from '../lib/projectsApi';
import { useEditorStore } from '../store/useEditorStore';

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

function ThemeIcon({ theme }: { theme: 'light' | 'dark' }) {
  return theme === 'dark' ? (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" shapeRendering="crispEdges">
      <rect x="5.5" y="5.5" width="5" height="5" fill="currentColor" stroke="none" />
      <line x1="8" y1="1" x2="8" y2="3.2" />
      <line x1="8" y1="12.8" x2="8" y2="15" />
      <line x1="1" y1="8" x2="3.2" y2="8" />
      <line x1="12.8" y1="8" x2="15" y2="8" />
      <line x1="3" y1="3" x2="4.6" y2="4.6" />
      <line x1="11.4" y1="11.4" x2="13" y2="13" />
      <line x1="13" y1="3" x2="11.4" y2="4.6" />
      <line x1="4.6" y1="11.4" x2="3" y2="13" />
    </svg>
  ) : (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges">
      <path d="M9 1a7 7 0 1 0 6 10.6A5.5 5.5 0 0 1 9 1z" />
    </svg>
  );
}

type FolderFilter = 'all' | 'uncategorized' | string;

export function HomeView() {
  const theme = useEditorStore((s) => s.theme);
  const toggleTheme = useEditorStore((s) => s.toggleTheme);
  const openOfflineDemo = useEditorStore((s) => s.openOfflineDemo);
  const createCloudProject = useEditorStore((s) => s.createCloudProject);
  const openCloudProject = useEditorStore((s) => s.openCloudProject);
  const showToast = useEditorStore((s) => s.showToast);

  const sessionState = authClient.useSession();
  const user = sessionState.data?.user ?? null;

  // Auth form state
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  // Project manager state
  const [folders, setFolders] = useState<ProjectFolder[]>([]);
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<FolderFilter>('all');
  const [search, setSearch] = useState('');
  const [dragProjectId, setDragProjectId] = useState<string | null>(null);
  const [dropFolderKey, setDropFolderKey] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  // Folder create/rename state
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renamingFolderDraft, setRenamingFolderDraft] = useState('');

  // Project create/rename/delete state
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjFolderId, setNewProjFolderId] = useState<string>('');
  const [newProjTemplate, setNewProjTemplate] = useState<'demo' | 'blank'>('demo');
  const [creatingProj, setCreatingProj] = useState(false);

  const [renamingProjId, setRenamingProjId] = useState<string | null>(null);
  const [renamingProjDraft, setRenamingProjDraft] = useState('');

  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: 'project'; id: string; name: string }
    | { kind: 'folder'; id: string; name: string }
    | null
  >(null);

  const refreshData = useCallback(async () => {
    setLoadingData(true);
    setDataError('');
    try {
      const [fl, pl] = await Promise.all([listFolders(), listProjects()]);
      setFolders(fl);
      setProjects(pl);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to load projects');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (user?.id) {
      void refreshData();
    } else {
      setFolders([]);
      setProjects([]);
    }
  }, [user?.id, refreshData]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      if (authTab === 'signup') {
        const { error } = await authClient.signUp.email({
          email: authEmail.trim(),
          password: authPassword,
          name: authName.trim() || authEmail.trim().split('@')[0] || 'Creator',
        });
        if (error) {
          setAuthError(error.message || 'Sign up failed');
          return;
        }
      } else {
        const { error } = await authClient.signIn.email({
          email: authEmail.trim(),
          password: authPassword,
        });
        if (error) {
          setAuthError(error.message || 'Invalid email or password');
          return;
        }
      }
      clearTokenCache();
      setAuthPassword('');
      await sessionState.refetch();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await authClient.signOut();
    clearTokenCache();
    setSelectedFolder('all');
    await sessionState.refetch();
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    try {
      const folder = await createFolder(name);
      setFolders((prev) => [...prev, folder]);
      setNewFolderName('');
      setSelectedFolder(folder.id);
      showToast(`Folder: ${folder.name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create folder');
    }
  };

  const commitRenameFolder = async () => {
    if (!renamingFolderId) return;
    const name = renamingFolderDraft.trim();
    const targetId = renamingFolderId;
    setRenamingFolderId(null);
    if (!name) return;
    try {
      const updated = await renameFolder(targetId, name);
      setFolders((prev) => prev.map((f) => (f.id === targetId ? updated : f)));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleMoveProject = async (projId: string, targetFolderId: string | null) => {
    const existing = projects.find((p) => p.id === projId);
    if (!existing || existing.folderId === targetFolderId) return;
    setProjects((prev) => prev.map((p) => (p.id === projId ? { ...p, folderId: targetFolderId } : p)));
    try {
      const updated = await updateProject(projId, { folderId: targetFolderId });
      setProjects((prev) => prev.map((p) => (p.id === projId ? updated : p)));
      const label = targetFolderId ? folders.find((f) => f.id === targetFolderId)?.name || 'Folder' : 'Uncategorized';
      showToast(`Moved → ${label}`);
    } catch (err) {
      setProjects((prev) => prev.map((p) => (p.id === projId ? existing : p)));
      showToast(err instanceof Error ? err.message : 'Move failed');
    }
  };

  const commitRenameProject = async () => {
    if (!renamingProjId) return;
    const name = renamingProjDraft.trim();
    const targetId = renamingProjId;
    setRenamingProjId(null);
    if (!name) return;
    const existing = projects.find((p) => p.id === targetId);
    if (!existing || existing.name === name) return;
    try {
      const updated = await updateProject(targetId, { name });
      setProjects((prev) => prev.map((p) => (p.id === targetId ? updated : p)));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);
    try {
      if (target.kind === 'project') {
        await deleteProject(target.id);
        setProjects((prev) => prev.filter((p) => p.id !== target.id));
        showToast(`Deleted: ${target.name}`);
      } else {
        await deleteFolder(target.id);
        setFolders((prev) => prev.filter((f) => f.id !== target.id));
        setProjects((prev) => prev.map((p) => (p.folderId === target.id ? { ...p, folderId: null } : p)));
        if (selectedFolder === target.id) setSelectedFolder('all');
        showToast(`Folder deleted: ${target.name}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const openNewProjectModal = () => {
    setNewProjName('');
    setNewProjFolderId(selectedFolder !== 'all' && selectedFolder !== 'uncategorized' ? selectedFolder : '');
    setNewProjTemplate('demo');
    setNewModalOpen(true);
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingProj) return;
    setCreatingProj(true);
    try {
      const meta = await createCloudProject(
        newProjName.trim() || 'Untitled Project',
        newProjFolderId || null,
        newProjTemplate,
      );
      setProjects((prev) => [meta, ...prev]);
      setNewModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreatingProj(false);
    }
  };

  const handleOpenProject = async (id: string) => {
    setOpeningId(id);
    try {
      await openCloudProject(id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to open project');
    } finally {
      setOpeningId(null);
    }
  };

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (selectedFolder === 'uncategorized' && p.folderId !== null) return false;
      if (selectedFolder !== 'all' && selectedFolder !== 'uncategorized' && p.folderId !== selectedFolder) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [projects, selectedFolder, search]);

  const uncategorizedCount = useMemo(() => projects.filter((p) => !p.folderId).length, [projects]);
  const folderCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of projects) {
      if (p.folderId) map[p.folderId] = (map[p.folderId] || 0) + 1;
    }
    return map;
  }, [projects]);

  const activeFolderLabel =
    selectedFolder === 'all'
      ? 'All Projects'
      : selectedFolder === 'uncategorized'
        ? 'Uncategorized'
        : folders.find((f) => f.id === selectedFolder)?.name || 'Projects';

  return (
    <div className="home-shell">
      <header className="app-header">
        <div className="header-left">
          <button
            id="themeToggleBtn"
            type="button"
            className="btn btn-icon"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            <ThemeIcon theme={theme} />
          </button>
        </div>

        <span className="panel-title">Projects</span>

        <div className="header-actions">
          {user && (
            <>
              <span className="home-user-chip truncate" title={user.email}>
                {user.name || user.email}
              </span>
              <button id="signOutBtn" type="button" className="btn btn-sm" onClick={handleSignOut} title="Sign Out">
                <LogOut size={12} /> Sign Out
              </button>
            </>
          )}
        </div>
      </header>

      {sessionState.isPending ? (
        <div className="home-center">
          <div className="panel auth-card">
            <span className="panel-title">Loading session...</span>
          </div>
        </div>
      ) : !user ? (
        <div className="home-center">
          <div className="panel auth-card">
            <div className="subtabs" style={{ margin: '-14px -14px 4px', borderBottom: '2px solid var(--border)' }}>
              <button
                id="authTabSignIn"
                type="button"
                className={`subtab ${authTab === 'signin' ? 'active' : ''}`}
                onClick={() => {
                  setAuthTab('signin');
                  setAuthError('');
                }}
              >
                Sign In
              </button>
              <button
                id="authTabSignUp"
                type="button"
                className={`subtab ${authTab === 'signup' ? 'active' : ''}`}
                onClick={() => {
                  setAuthTab('signup');
                  setAuthError('');
                }}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {authTab === 'signup' && (
                <label className="mocap-field">
                  <span className="insp-label">Name</span>
                  <input
                    id="authNameInput"
                    type="text"
                    className="text-input"
                    value={authName}
                    onChange={(e) => setAuthName(e.target.value)}
                    placeholder="Your name"
                    autoComplete="name"
                  />
                </label>
              )}

              <label className="mocap-field">
                <span className="insp-label">Email</span>
                <input
                  id="authEmailInput"
                  type="email"
                  required
                  className="text-input"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                />
              </label>

              <label className="mocap-field">
                <span className="insp-label">Password</span>
                <input
                  id="authPasswordInput"
                  type="password"
                  required
                  minLength={8}
                  className="text-input"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
                />
              </label>

              {authError && (
                <div id="authErrorBox" className="home-error-box">
                  {authError}
                </div>
              )}

              <button id="authSubmitBtn" type="submit" className="btn btn-yellow" disabled={authBusy} style={{ padding: '7px 12px' }}>
                {authBusy ? 'Please wait...' : authTab === 'signup' ? 'Create Account' : 'Sign In'}
              </button>
            </form>

            <div className="popover-sep" />

            <button id="openOfflineDemoBtn" type="button" className="btn" onClick={openOfflineDemo}>
              Open Demo Offline
            </button>
          </div>
        </div>
      ) : (
        <section className="home-grid">
          <aside className="panel">
            <div className="panel-header panel-header-muted">
              <span className="panel-title">Folders</span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{folders.length}</span>
            </div>

            <div className="home-folder-list thin-scroll">
              <button
                id="folderFilterAll"
                type="button"
                className={`home-folder-row ${selectedFolder === 'all' ? 'active' : ''}`}
                onClick={() => setSelectedFolder('all')}
              >
                <span className="home-folder-name">
                  <FolderOpen size={13} />
                  <span>All Projects</span>
                </span>
                <span className="home-folder-count">{projects.length}</span>
              </button>

              <button
                id="folderFilterUncat"
                type="button"
                className={`home-folder-row ${selectedFolder === 'uncategorized' ? 'active' : ''} ${dropFolderKey === 'uncategorized' ? 'drop-over' : ''}`}
                onClick={() => setSelectedFolder('uncategorized')}
                onDragOver={(e) => {
                  if (!dragProjectId) return;
                  e.preventDefault();
                  setDropFolderKey('uncategorized');
                }}
                onDragLeave={() => setDropFolderKey(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  const pid = dragProjectId || e.dataTransfer.getData('text/bs2d-project');
                  setDropFolderKey(null);
                  setDragProjectId(null);
                  if (pid) void handleMoveProject(pid, null);
                }}
              >
                <span className="home-folder-name">
                  <Folder size={13} />
                  <span>Uncategorized</span>
                </span>
                <span className="home-folder-count">{uncategorizedCount}</span>
              </button>

              {folders.length > 0 && <div className="popover-sep" />}

              {folders.map((f) => {
                const isActive = selectedFolder === f.id;
                const isDrop = dropFolderKey === f.id;
                return (
                  <div
                    key={f.id}
                    className={`home-folder-row ${isActive ? 'active' : ''} ${isDrop ? 'drop-over' : ''}`}
                    onClick={() => setSelectedFolder(f.id)}
                    onDragOver={(e) => {
                      if (!dragProjectId) return;
                      e.preventDefault();
                      setDropFolderKey(f.id);
                    }}
                    onDragLeave={() => setDropFolderKey(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      const pid = dragProjectId || e.dataTransfer.getData('text/bs2d-project');
                      setDropFolderKey(null);
                      setDragProjectId(null);
                      if (pid) void handleMoveProject(pid, f.id);
                    }}
                  >
                    {renamingFolderId === f.id ? (
                      <input
                        autoFocus
                        className="text-input"
                        style={{ padding: '2px 4px', fontSize: 11.5 }}
                        value={renamingFolderDraft}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setRenamingFolderDraft(e.target.value)}
                        onBlur={() => void commitRenameFolder()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void commitRenameFolder();
                          if (e.key === 'Escape') setRenamingFolderId(null);
                        }}
                      />
                    ) : (
                      <>
                        <span className="home-folder-name">
                          {isActive ? <FolderOpen size={13} /> : <Folder size={13} />}
                          <span className="truncate">{f.name}</span>
                        </span>
                        <span className="home-folder-actions">
                          <button
                            type="button"
                            className="home-mini-icon"
                            title="Rename folder"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenamingFolderId(f.id);
                              setRenamingFolderDraft(f.name);
                            }}
                          >
                            <Pencil size={11} />
                          </button>
                          <button
                            type="button"
                            className="home-mini-icon danger"
                            title="Delete folder"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDelete({ kind: 'folder', id: f.id, name: f.name });
                            }}
                          >
                            <Trash2 size={11} />
                          </button>
                          <span className="home-folder-count">{folderCounts[f.id] || 0}</span>
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleCreateFolder} className="home-new-folder">
              <input
                id="newFolderInput"
                type="text"
                className="text-input"
                placeholder="New folder..."
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
              />
              <button id="createFolderBtn" type="submit" className="btn btn-icon" title="Create folder" disabled={!newFolderName.trim()}>
                <FolderPlus size={14} />
              </button>
            </form>
          </aside>

          <main className="panel">
            <div className="panel-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="panel-title">{activeFolderLabel}</span>
                <span className="badge-count">{filteredProjects.length}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <input
                  id="projectSearchInput"
                  type="search"
                  className="text-input"
                  style={{ width: 190 }}
                  placeholder="Search..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <button id="newProjectBtn" type="button" className="btn btn-yellow" onClick={openNewProjectModal}>
                  <Plus size={13} /> New Project
                </button>
              </div>
            </div>

            <div className="home-projects-body thin-scroll">
              {dataError && (
                <div className="home-error-box" style={{ marginBottom: 10 }}>
                  {dataError}{' '}
                  <button type="button" className="reset-link" onClick={() => void refreshData()}>
                    Retry
                  </button>
                </div>
              )}

              {loadingData ? (
                <div className="home-empty">
                  <span className="mono">Loading projects...</span>
                </div>
              ) : filteredProjects.length === 0 ? (
                <div className="home-empty">
                  <span className="mono" style={{ color: 'var(--muted-foreground)' }}>No projects yet</span>
                  <button type="button" className="btn btn-yellow" onClick={openNewProjectModal}>
                    <Plus size={13} /> New Project
                  </button>
                </div>
              ) : (
                <div className="home-projects-grid">
                  {filteredProjects.map((proj) => (
                    <article
                      key={proj.id}
                      draggable
                      className={`home-project-card ${dragProjectId === proj.id ? 'dragging' : ''}`}
                      onDragStart={(e) => {
                        setDragProjectId(proj.id);
                        e.dataTransfer.setData('text/bs2d-project', proj.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragEnd={() => {
                        setDragProjectId(null);
                        setDropFolderKey(null);
                      }}
                    >
                      <button
                        type="button"
                        className="home-project-thumb checker-bg"
                        onClick={() => void handleOpenProject(proj.id)}
                        disabled={openingId === proj.id}
                        title={`Open ${proj.name}`}
                      >
                        {proj.thumbnail ? (
                          <img src={proj.thumbnail} alt={proj.name} />
                        ) : (
                          <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>Blank</span>
                        )}
                      </button>

                      <div className="home-project-info">
                        {renamingProjId === proj.id ? (
                          <input
                            autoFocus
                            className="text-input"
                            style={{ padding: '2px 5px', fontSize: 12 }}
                            value={renamingProjDraft}
                            onChange={(e) => setRenamingProjDraft(e.target.value)}
                            onBlur={() => void commitRenameProject()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void commitRenameProject();
                              if (e.key === 'Escape') setRenamingProjId(null);
                            }}
                          />
                        ) : (
                          <div className="home-project-title truncate" title={proj.name}>
                            {proj.name}
                          </div>
                        )}

                        <div className="home-project-meta mono">
                          {proj.boneCount} bones · {proj.animCount} anims · {formatRelativeTime(proj.updatedAt)}
                        </div>

                        <div className="home-project-actions">
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={openingId === proj.id}
                            onClick={() => void handleOpenProject(proj.id)}
                          >
                            {openingId === proj.id ? '...' : 'Open'}
                          </button>

                          <select
                            aria-label={`Folder for ${proj.name}`}
                            className="select-input"
                            style={{ flex: 1, minWidth: 0, padding: '2px 4px', fontSize: 11 }}
                            value={proj.folderId ?? ''}
                            onChange={(e) => void handleMoveProject(proj.id, e.target.value || null)}
                          >
                            <option value="">Uncategorized</option>
                            {folders.map((f) => (
                              <option key={f.id} value={f.id}>{f.name}</option>
                            ))}
                          </select>

                          <button
                            type="button"
                            className="btn btn-icon"
                            title="Rename project"
                            onClick={() => {
                              setRenamingProjId(proj.id);
                              setRenamingProjDraft(proj.name);
                            }}
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-icon btn-del-hover"
                            title="Delete project"
                            onClick={() => setConfirmDelete({ kind: 'project', id: proj.id, name: proj.name })}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </main>
        </section>
      )}

      {newModalOpen && (
        <div className="modal-backdrop" onClick={() => setNewModalOpen(false)}>
          <form id="newProjectModal" className="modal-card" onClick={(e) => e.stopPropagation()} onSubmit={handleCreateProject}>
            <span className="panel-title">New Project</span>
            <label className="mocap-field">
              <span className="insp-label">Name</span>
              <input
                id="newProjectNameInput"
                autoFocus
                type="text"
                className="text-input"
                placeholder="My Character"
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
              />
            </label>
            <label className="mocap-field">
              <span className="insp-label">Folder</span>
              <select
                id="newProjectFolderSelect"
                className="select-input"
                value={newProjFolderId}
                onChange={(e) => setNewProjFolderId(e.target.value)}
              >
                <option value="">Uncategorized</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </label>
            <div className="mocap-field">
              <span className="insp-label">Template</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className={`vfx-pill ${newProjTemplate === 'demo' ? 'on' : ''}`}
                  onClick={() => setNewProjTemplate('demo')}
                >
                  Demo Robot
                </button>
                <button
                  type="button"
                  className={`vfx-pill ${newProjTemplate === 'blank' ? 'on' : ''}`}
                  onClick={() => setNewProjTemplate('blank')}
                >
                  Blank Canvas
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 4 }}>
              <button type="button" className="btn" onClick={() => setNewModalOpen(false)}>Cancel</button>
              <button id="createProjectConfirmBtn" type="submit" className="btn btn-yellow" disabled={creatingProj}>
                {creatingProj ? 'Creating...' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmDelete && (
        <div className="modal-backdrop" onClick={() => setConfirmDelete(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <span className="panel-title">
              Delete {confirmDelete.kind === 'folder' ? 'Folder' : 'Project'}?
            </span>
            <div style={{ fontSize: 12.5 }}>
              <strong>{confirmDelete.name}</strong>
              {confirmDelete.kind === 'folder' && (
                <div style={{ marginTop: 4, color: 'var(--muted-foreground)', fontSize: 11.5 }}>
                  Projects inside will move to Uncategorized.
                </div>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
              <button type="button" className="btn" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button id="confirmDeleteBtn" type="button" className="btn btn-danger" onClick={() => void handleConfirmDelete()}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
