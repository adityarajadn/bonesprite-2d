import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  Folder,
  FolderOpen,
  FolderPlus,
  KeyRound,
  LogOut,
  Pencil,
  Plus,
  Share2,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { authClient, clearTokenCache } from '../lib/auth';
import {
  acceptFolderInvite,
  createFolder,
  createFolderInvite,
  deleteFolder,
  deleteProject,
  getFolderMembers,
  getProfile,
  listFolders,
  listProjects,
  removeFolderMember,
  renameFolder,
  revokeFolderInvite,
  updateProfile,
  updateProject,
  type FolderInvite,
  type FolderMember,
  type FolderRole,
  type ProjectFolder,
  type ProjectMeta,
  type UserProfile,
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

function formatExpiry(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diff = ts - Date.now();
  if (diff <= 0) return 'Expired';
  const hrs = Math.floor(diff / 3600000);
  if (hrs < 24) return `${Math.max(1, hrs)}h left`;
  return `${Math.ceil(hrs / 24)}d left`;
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

function RoleChip({ role }: { role: FolderRole }) {
  const label = role === 'owner' ? 'OWNER' : role === 'editor' ? 'EDIT' : 'VIEW';
  return <span className={`role-chip ${role}`}>{label}</span>;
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
  const [profile, setProfile] = useState<UserProfile | null>(null);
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
    | { kind: 'leave'; folderId: string; name: string }
    | null
  >(null);

  // Profile modal state
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [usernameInput, setUsernameInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState('');

  // Share modal state
  const [shareFolder, setShareFolder] = useState<ProjectFolder | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareError, setShareError] = useState('');
  const [shareMembers, setShareMembers] = useState<FolderMember[]>([]);
  const [shareInvites, setShareInvites] = useState<FolderInvite[]>([]);
  const [inviteUsername, setInviteUsername] = useState('');
  const [inviteRole, setInviteRole] = useState<'editor' | 'viewer'>('editor');
  const [inviteDays, setInviteDays] = useState(7);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [latestInvite, setLatestInvite] = useState<FolderInvite | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Join modal state
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState('');

  const refreshData = useCallback(async () => {
    setLoadingData(true);
    setDataError('');
    try {
      const [prof, fl, pl] = await Promise.all([getProfile(), listFolders(), listProjects()]);
      setProfile(prof);
      setFolders(fl);
      setProjects(pl);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to load projects');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setProfile(null);
      setFolders([]);
      setProjects([]);
      return;
    }
    void refreshData();
    const onCloudChanged = () => {
      void refreshData();
    };
    window.addEventListener('bs2d:cloud-changed', onCloudChanged);
    return () => window.removeEventListener('bs2d:cloud-changed', onCloudChanged);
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
    setProfile(null);
    await sessionState.refetch();
  };

  const openProfileModal = () => {
    setUsernameInput(profile?.username ?? '');
    setDisplayNameInput(profile?.displayName || user?.name || '');
    setProfileError('');
    setProfileModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    const clean = usernameInput.trim().toLowerCase().replace(/^@/, '');
    if (!/^[a-z0-9_]{3,24}$/.test(clean)) {
      setProfileError('Use 3-24 chars: lowercase letters, numbers, or _');
      return;
    }
    setProfileBusy(true);
    try {
      const saved = await updateProfile({
        username: clean,
        displayName: displayNameInput.trim(),
      });
      setProfile(saved);
      setProfileModalOpen(false);
      showToast(`Username: @${saved.username}`);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Failed to save username');
    } finally {
      setProfileBusy(false);
    }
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

  const openShareModal = async (folder: ProjectFolder) => {
    setShareFolder(folder);
    setShareError('');
    setInviteUsername('');
    setInviteRole('editor');
    setInviteDays(7);
    setLatestInvite(null);
    setShareMembers([]);
    setShareInvites([]);
    setShareLoading(true);
    try {
      const res = await getFolderMembers(folder.id);
      setShareMembers(res.members);
      setShareInvites(res.invites);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Failed to load members');
    } finally {
      setShareLoading(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      showToast('Invite key copied');
      window.setTimeout(() => setCopiedCode((cur) => (cur === code ? null : cur)), 1800);
    } catch {
      showToast('Copy failed — select key manually');
    }
  };

  const handleGenerateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareFolder) return;
    setShareError('');
    setInviteBusy(true);
    try {
      const inv = await createFolderInvite(shareFolder.id, {
        username: inviteUsername.trim() || undefined,
        role: inviteRole,
        expiresInDays: inviteDays,
      });
      setLatestInvite(inv);
      setShareInvites((prev) => [inv, ...prev]);
      setInviteUsername('');
      showToast('Invite key generated');
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Failed to create invite');
    } finally {
      setInviteBusy(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!shareFolder) return;
    try {
      await revokeFolderInvite(shareFolder.id, inviteId);
      setShareInvites((prev) => prev.filter((i) => i.id !== inviteId));
      setLatestInvite((cur) => (cur?.id === inviteId ? null : cur));
      showToast('Invite revoked');
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Failed to revoke invite');
    }
  };

  const handleRemoveMember = async (member: FolderMember) => {
    if (!shareFolder) return;
    try {
      await removeFolderMember(shareFolder.id, member.userId);
      if (member.isSelf) {
        setShareFolder(null);
        if (selectedFolder === shareFolder.id) setSelectedFolder('all');
        await refreshData();
        showToast(`Left: ${shareFolder.name}`);
      } else {
        setShareMembers((prev) => prev.filter((m) => m.userId !== member.userId));
        setFolders((prev) =>
          prev.map((f) =>
            f.id === shareFolder.id
              ? {
                  ...f,
                  memberCount: Math.max(1, f.memberCount - 1),
                  isShared: Math.max(1, f.memberCount - 1) > 1,
                }
              : f,
          ),
        );
        showToast(`Removed ${member.username ? `@${member.username}` : member.displayName}`);
      }
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Failed to remove member');
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCodeInput.trim().toUpperCase();
    if (!code) return;
    setJoinError('');
    setJoinBusy(true);
    try {
      const res = await acceptFolderInvite(code);
      setJoinModalOpen(false);
      setJoinCodeInput('');
      await refreshData();
      setSelectedFolder(res.folderId);
      showToast(`Joined: ${res.folderName} (${res.role})`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Invalid invite key');
    } finally {
      setJoinBusy(false);
    }
  };

  const handleMoveProject = async (projId: string, targetFolderId: string | null) => {
    const existing = projects.find((p) => p.id === projId);
    if (!existing || !existing.canMove || existing.folderId === targetFolderId) return;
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
    if (!existing || existing.isReadOnly || existing.name === name) return;
    try {
      const updated = await updateProject(targetId, { name });
      setProjects((prev) => prev.map((p) => (p.id === targetId ? updated : p)));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete || !user) return;
    const target = confirmDelete;
    setConfirmDelete(null);
    try {
      if (target.kind === 'project') {
        await deleteProject(target.id);
        setProjects((prev) => prev.filter((p) => p.id !== target.id));
        showToast(`Deleted: ${target.name}`);
      } else if (target.kind === 'leave') {
        await removeFolderMember(target.folderId, user.id);
        if (selectedFolder === target.folderId) setSelectedFolder('all');
        await refreshData();
        showToast(`Left: ${target.name}`);
      } else {
        await deleteFolder(target.id);
        setFolders((prev) => prev.filter((f) => f.id !== target.id));
        setProjects((prev) => prev.map((p) => (p.folderId === target.id ? { ...p, folderId: null } : p)));
        if (selectedFolder === target.id) setSelectedFolder('all');
        showToast(`Folder deleted: ${target.name}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const writableFolders = useMemo(() => folders.filter((f) => f.role !== 'viewer'), [folders]);
  const ownedFolders = useMemo(() => folders.filter((f) => f.role === 'owner'), [folders]);
  const sharedFolders = useMemo(() => folders.filter((f) => f.role !== 'owner'), [folders]);

  const openNewProjectModal = () => {
    setNewProjName('');
    const currentFolderObj = folders.find((f) => f.id === selectedFolder);
    const defaultFid =
      selectedFolder !== 'all' && selectedFolder !== 'uncategorized' && currentFolderObj && currentFolderObj.role !== 'viewer'
        ? selectedFolder
        : '';
    setNewProjFolderId(defaultFid);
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

  const activeFolderObj =
    selectedFolder !== 'all' && selectedFolder !== 'uncategorized'
      ? folders.find((f) => f.id === selectedFolder) ?? null
      : null;

  const activeFolderLabel =
    selectedFolder === 'all'
      ? 'All Projects'
      : selectedFolder === 'uncategorized'
        ? 'Uncategorized'
        : activeFolderObj?.name || 'Projects';

  const draggedProject = dragProjectId ? projects.find((p) => p.id === dragProjectId) ?? null : null;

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
              <button
                id="profileUsernameBtn"
                type="button"
                className={`btn btn-sm ${profile ? '' : 'btn-yellow'}`}
                onClick={openProfileModal}
                title={profile ? `Your username: @${profile.username}` : 'Set a unique username for folder sharing'}
              >
                <User size={12} /> {profile ? `@${profile.username}` : 'Set @username'}
              </button>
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
                  if (!draggedProject?.canMove) return;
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

              {ownedFolders.length > 0 && <div className="popover-sep" />}

              {ownedFolders.map((f) => {
                const isActive = selectedFolder === f.id;
                const isDrop = dropFolderKey === f.id;
                return (
                  <div
                    key={f.id}
                    className={`home-folder-row ${isActive ? 'active' : ''} ${isDrop ? 'drop-over' : ''}`}
                    onClick={() => setSelectedFolder(f.id)}
                    onDragOver={(e) => {
                      if (!draggedProject?.canMove) return;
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
                          {f.memberCount > 1 && (
                            <span className="folder-shared-dot" title={`${f.memberCount} members`}>
                              <Users size={10} />
                            </span>
                          )}
                        </span>
                        <span className="home-folder-actions">
                          <button
                            type="button"
                            className="home-mini-icon"
                            title="Share folder"
                            aria-label={`Share ${f.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void openShareModal(f);
                            }}
                          >
                            <Share2 size={11} />
                          </button>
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

              {sharedFolders.length > 0 && (
                <>
                  <div className="popover-sep" />
                  <div className="home-section-label">Shared With Me</div>
                  {sharedFolders.map((f) => {
                    const isActive = selectedFolder === f.id;
                    const isDrop = dropFolderKey === f.id;
                    return (
                      <div
                        key={f.id}
                        className={`home-folder-row ${isActive ? 'active' : ''} ${isDrop ? 'drop-over' : ''}`}
                        onClick={() => setSelectedFolder(f.id)}
                        onDragOver={(e) => {
                          if (!draggedProject?.canMove || f.role === 'viewer') return;
                          e.preventDefault();
                          setDropFolderKey(f.id);
                        }}
                        onDragLeave={() => setDropFolderKey(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          const pid = dragProjectId || e.dataTransfer.getData('text/bs2d-project');
                          setDropFolderKey(null);
                          setDragProjectId(null);
                          if (pid && f.role !== 'viewer') void handleMoveProject(pid, f.id);
                        }}
                        title={
                          f.ownerUsername
                            ? `Shared by @${f.ownerUsername}`
                            : `Shared by ${f.ownerDisplayName || 'Creator'}`
                        }
                      >
                        <span className="home-folder-name">
                          <Users size={12} />
                          <span className="truncate">{f.name}</span>
                        </span>
                        <span className="home-folder-actions">
                          <RoleChip role={f.role} />
                          <button
                            type="button"
                            className="home-mini-icon"
                            title="View members"
                            aria-label={`Members of ${f.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void openShareModal(f);
                            }}
                          >
                            <User size={11} />
                          </button>
                          <button
                            type="button"
                            className="home-mini-icon danger"
                            title="Leave shared folder"
                            aria-label={`Leave ${f.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDelete({ kind: 'leave', folderId: f.id, name: f.name });
                            }}
                          >
                            <LogOut size={11} />
                          </button>
                          <span className="home-folder-count">{folderCounts[f.id] || 0}</span>
                        </span>
                      </div>
                    );
                  })}
                </>
              )}
            </div>

            <div className="home-sidebar-footer">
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
              <button
                id="joinFolderBtn"
                type="button"
                className="btn btn-sm"
                style={{ width: '100%' }}
                onClick={() => {
                  setJoinCodeInput('');
                  setJoinError('');
                  setJoinModalOpen(true);
                }}
              >
                <KeyRound size={12} /> Join Folder
              </button>
            </div>
          </aside>

          <main className="panel">
            <div className="panel-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span className="panel-title truncate">{activeFolderLabel}</span>
                <span className="badge-count">{filteredProjects.length}</span>
                {activeFolderObj && activeFolderObj.role !== 'owner' && (
                  <RoleChip role={activeFolderObj.role} />
                )}
                {activeFolderObj && activeFolderObj.role === 'owner' && (
                  <button
                    id="activeFolderShareBtn"
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void openShareModal(activeFolderObj)}
                  >
                    <Share2 size={11} /> Share{activeFolderObj.memberCount > 1 ? ` (${activeFolderObj.memberCount})` : ''}
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <input
                  id="projectSearchInput"
                  type="search"
                  className="text-input"
                  style={{ width: 180 }}
                  placeholder="Search..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <button
                  id="newProjectBtn"
                  type="button"
                  className="btn btn-yellow"
                  onClick={openNewProjectModal}
                  disabled={activeFolderObj?.role === 'viewer'}
                  title={activeFolderObj?.role === 'viewer' ? 'View-only folder' : 'Create new project'}
                >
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
                  <span className="mono" style={{ color: 'var(--muted-foreground)' }}>
                    {activeFolderObj?.role === 'viewer' ? 'No projects in this shared folder' : 'No projects yet'}
                  </span>
                  {activeFolderObj?.role !== 'viewer' && (
                    <button type="button" className="btn btn-yellow" onClick={openNewProjectModal}>
                      <Plus size={13} /> New Project
                    </button>
                  )}
                </div>
              ) : (
                <div className="home-projects-grid">
                  {filteredProjects.map((proj) => (
                    <article
                      key={proj.id}
                      draggable={proj.canMove}
                      className={`home-project-card ${dragProjectId === proj.id ? 'dragging' : ''}`}
                      onDragStart={(e) => {
                        if (!proj.canMove) return;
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
                          <div className="home-project-title-row">
                            <span className="home-project-title truncate" title={proj.name}>
                              {proj.name}
                            </span>
                            {proj.role !== 'owner' && <RoleChip role={proj.role} />}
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
                            {openingId === proj.id ? '...' : proj.isReadOnly ? <><Eye size={11} /> View</> : 'Open'}
                          </button>

                          {proj.canMove ? (
                            <select
                              aria-label={`Folder for ${proj.name}`}
                              className="select-input"
                              style={{ flex: 1, minWidth: 0, padding: '2px 4px', fontSize: 11 }}
                              value={proj.folderId ?? ''}
                              onChange={(e) => void handleMoveProject(proj.id, e.target.value || null)}
                            >
                              <option value="">Uncategorized</option>
                              {writableFolders.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.name}{f.role !== 'owner' ? ' (shared)' : ''}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="home-folder-static truncate" title={proj.folderName || 'Shared folder'}>
                              {proj.folderName || 'Shared'}
                            </span>
                          )}

                          {!proj.isReadOnly && (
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
                          )}
                          {proj.canDelete && (
                            <button
                              type="button"
                              className="btn btn-icon btn-del-hover"
                              title="Delete project"
                              onClick={() => setConfirmDelete({ kind: 'project', id: proj.id, name: proj.name })}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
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

      {profileModalOpen && (
        <div className="modal-backdrop" onClick={() => setProfileModalOpen(false)}>
          <form id="profileModal" className="modal-card" onClick={(e) => e.stopPropagation()} onSubmit={handleSaveProfile}>
            <div className="modal-title-row">
              <span className="panel-title">Username</span>
              <button type="button" className="home-mini-icon" onClick={() => setProfileModalOpen(false)}>
                <X size={13} />
              </button>
            </div>
            <label className="mocap-field">
              <span className="insp-label">Handle (unique)</span>
              <div className="username-input-wrap">
                <span className="username-at">@</span>
                <input
                  id="profileUsernameInput"
                  autoFocus
                  type="text"
                  className="text-input"
                  placeholder="your_name"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                  maxLength={24}
                  required
                />
              </div>
            </label>
            <label className="mocap-field">
              <span className="insp-label">Display Name</span>
              <input
                id="profileDisplayNameInput"
                type="text"
                className="text-input"
                placeholder={user?.name || 'Creator'}
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                maxLength={60}
              />
            </label>
            {profileError && (
              <div id="profileErrorBox" className="home-error-box">
                {profileError}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 2 }}>
              <button type="button" className="btn" onClick={() => setProfileModalOpen(false)}>Cancel</button>
              <button id="profileSaveBtn" type="submit" className="btn btn-yellow" disabled={profileBusy}>
                {profileBusy ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {shareFolder && (
        <div className="modal-backdrop" onClick={() => setShareFolder(null)}>
          <div id="shareFolderModal" className="modal-card share-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title-row">
              <span className="panel-title truncate">Share: {shareFolder.name}</span>
              <button type="button" className="home-mini-icon" onClick={() => setShareFolder(null)}>
                <X size={13} />
              </button>
            </div>

            {shareFolder.role === 'owner' && (
              <form className="share-invite-form" onSubmit={handleGenerateInvite}>
                <div className="username-input-wrap">
                  <span className="username-at">@</span>
                  <input
                    id="inviteUsernameInput"
                    type="text"
                    className="text-input"
                    placeholder="username (optional)"
                    value={inviteUsername}
                    onChange={(e) => setInviteUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                    maxLength={24}
                  />
                </div>
                <div className="share-form-row">
                  <select
                    id="inviteRoleSelect"
                    aria-label="Invite role"
                    className="select-input"
                    style={{ width: 'auto', flex: 1 }}
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as 'editor' | 'viewer')}
                  >
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <select
                    id="inviteExpirySelect"
                    aria-label="Invite expiry"
                    className="select-input"
                    style={{ width: 'auto', minWidth: 74 }}
                    value={inviteDays}
                    onChange={(e) => setInviteDays(Number(e.target.value))}
                  >
                    <option value={1}>1d</option>
                    <option value={7}>7d</option>
                    <option value={30}>30d</option>
                  </select>
                  <button id="generateInviteBtn" type="submit" className="btn btn-yellow" disabled={inviteBusy} style={{ flexShrink: 0 }}>
                    <KeyRound size={12} /> {inviteBusy ? '...' : 'Generate Key'}
                  </button>
                </div>
              </form>
            )}

            {latestInvite && (
              <div id="generatedInviteBox" className="share-key-box">
                <div className="share-key-main">
                  <span id="generatedInviteCode" className="share-key-code mono">{latestInvite.inviteCode}</span>
                  <button
                    id="copyInviteKeyBtn"
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void handleCopyCode(latestInvite.inviteCode)}
                  >
                    {copiedCode === latestInvite.inviteCode ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy Key</>}
                  </button>
                </div>
                <div className="share-key-meta mono">
                  {latestInvite.invitedUsername ? `For @${latestInvite.invitedUsername}` : 'Single-use key'} · {latestInvite.role} · {formatExpiry(latestInvite.expiresAt)}
                </div>
              </div>
            )}

            {shareError && (
              <div id="shareErrorBox" className="home-error-box">
                {shareError}
              </div>
            )}

            <div className="share-section">
              <span className="insp-label">Members ({shareMembers.length})</span>
              {shareLoading ? (
                <div className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Loading...</div>
              ) : (
                <div className="share-list thin-scroll">
                  {shareMembers.map((m) => (
                    <div key={m.userId} className="share-list-row">
                      <div className="share-member-info">
                        <span className="truncate" style={{ fontWeight: 700, fontSize: 12 }}>
                          {m.displayName}{m.isSelf ? ' (you)' : ''}
                        </span>
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>
                          {m.username ? `@${m.username}` : 'no username'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <RoleChip role={m.role} />
                        {shareFolder.role === 'owner' && m.role !== 'owner' && (
                          <button
                            type="button"
                            className="home-mini-icon danger"
                            title="Remove member"
                            onClick={() => void handleRemoveMember(m)}
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                        {shareFolder.role !== 'owner' && m.isSelf && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void handleRemoveMember(m)}
                          >
                            Leave
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {shareFolder.role === 'owner' && shareInvites.length > 0 && (
              <div className="share-section">
                <span className="insp-label">Active Invite Keys ({shareInvites.length})</span>
                <div className="share-list thin-scroll">
                  {shareInvites.map((inv) => (
                    <div key={inv.id} className="share-list-row">
                      <div className="share-member-info">
                        <span className="mono" style={{ fontSize: 11.5, fontWeight: 700 }}>{inv.inviteCode}</span>
                        <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>
                          {inv.invitedUsername ? `@${inv.invitedUsername}` : 'Anyone'} · {formatExpiry(inv.expiresAt)}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <RoleChip role={inv.role} />
                        <button
                          type="button"
                          className="home-mini-icon"
                          title="Copy key"
                          onClick={() => void handleCopyCode(inv.inviteCode)}
                        >
                          {copiedCode === inv.inviteCode ? <Check size={11} /> : <Copy size={11} />}
                        </button>
                        <button
                          type="button"
                          className="home-mini-icon danger"
                          title="Revoke invite"
                          onClick={() => void handleRevokeInvite(inv.id)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {joinModalOpen && (
        <div className="modal-backdrop" onClick={() => setJoinModalOpen(false)}>
          <form id="joinFolderModal" className="modal-card" onClick={(e) => e.stopPropagation()} onSubmit={handleAcceptInvite}>
            <div className="modal-title-row">
              <span className="panel-title">Join Shared Folder</span>
              <button type="button" className="home-mini-icon" onClick={() => setJoinModalOpen(false)}>
                <X size={13} />
              </button>
            </div>
            <label className="mocap-field">
              <span className="insp-label">Invite Key</span>
              <input
                id="joinInviteCodeInput"
                autoFocus
                type="text"
                className="text-input mono"
                style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}
                placeholder="BS2D-XXXX-XXXX"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                required
              />
            </label>
            {!profile && (
              <div className="share-hint-row">
                <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>No @username yet.</span>
                <button
                  type="button"
                  className="reset-link"
                  onClick={() => {
                    setJoinModalOpen(false);
                    openProfileModal();
                  }}
                >
                  Set @username
                </button>
              </div>
            )}
            {joinError && (
              <div id="joinInviteError" className="home-error-box">
                {joinError}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 2 }}>
              <button type="button" className="btn" onClick={() => setJoinModalOpen(false)}>Cancel</button>
              <button id="joinInviteConfirmBtn" type="submit" className="btn btn-yellow" disabled={joinBusy || !joinCodeInput.trim()}>
                {joinBusy ? 'Joining...' : 'Join'}
              </button>
            </div>
          </form>
        </div>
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
                {writableFolders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}{f.role !== 'owner' ? ' (shared)' : ''}
                  </option>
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
              {confirmDelete.kind === 'leave'
                ? 'Leave Shared Folder?'
                : `Delete ${confirmDelete.kind === 'folder' ? 'Folder' : 'Project'}?`}
            </span>
            <div style={{ fontSize: 12.5 }}>
              <strong>{confirmDelete.name}</strong>
              {confirmDelete.kind === 'folder' && (
                <div style={{ marginTop: 4, color: 'var(--muted-foreground)', fontSize: 11.5 }}>
                  Projects inside will move to Uncategorized.
                </div>
              )}
              {confirmDelete.kind === 'leave' && (
                <div style={{ marginTop: 4, color: 'var(--muted-foreground)', fontSize: 11.5 }}>
                  You can rejoin later with a new invite key.
                </div>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
              <button type="button" className="btn" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button id="confirmDeleteBtn" type="button" className="btn btn-danger" onClick={() => void handleConfirmDelete()}>
                {confirmDelete.kind === 'leave' ? 'Leave' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
