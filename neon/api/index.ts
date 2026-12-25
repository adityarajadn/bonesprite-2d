import { randomBytes } from 'node:crypto';
import { attachDatabasePool } from '@neon/functions';
import { Hono } from 'hono';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { Pool } from 'pg';

const MAX_BODY_BYTES = 12 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USERNAME_RE = /^[a-z0-9_]{3,24}$/;
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

type FolderRole = 'owner' | 'editor' | 'viewer';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is not configured');
}

const pool = new Pool({ connectionString: databaseUrl, max: 5 });
attachDatabasePool(pool);

const jwksUrl = process.env.NEON_AUTH_JWKS_URL;
const authBaseUrl = process.env.NEON_AUTH_BASE_URL;
const jwks = jwksUrl ? createRemoteJWKSet(new URL(jwksUrl)) : null;
const issuer = authBaseUrl ? new URL(authBaseUrl).origin : undefined;

const extraAllowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

function isAllowedOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  if (extraAllowedOrigins.has(origin)) return origin;
  try {
    const u = new URL(origin);
    if ((u.hostname === 'localhost' || u.hostname === '127.0.0.1') && (u.protocol === 'http:' || u.protocol === 'https:')) {
      return origin;
    }
    if (u.protocol === 'https:' && u.hostname.endsWith('.vercel.app')) {
      return origin;
    }
  } catch {
    return null;
  }
  return null;
}

function corsHeaders(origin: string | undefined): Record<string, string> {
  const allowed = isAllowedOrigin(origin);
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowed) {
    headers['Access-Control-Allow-Origin'] = allowed;
  }
  return headers;
}

type Variables = {
  userId: string;
};

const app = new Hono<{ Variables: Variables }>();

// Apply CORS headers to every response and short-circuit preflight requests.
app.use('*', async (c, next) => {
  const origin = c.req.header('origin');
  const ch = corsHeaders(origin);
  if (c.req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: ch });
  }
  await next();
  for (const [k, v] of Object.entries(ch)) {
    c.res.headers.set(k, v);
  }
});

app.get('/health', (c) => c.json({ ok: true }));

// Verify short-lived Neon Auth JWT on every protected route.
app.use('/api/*', async (c, next) => {
  if (!jwks || !issuer) {
    return c.json({ error: 'Auth is not configured on this branch' }, 500);
  }
  const authHeader = c.req.header('authorization');
  if (!authHeader?.toLowerCase().startsWith('bearer ')) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer });
    if (!payload.sub || typeof payload.sub !== 'string') {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    c.set('userId', payload.sub);
  } catch {
    return c.json({ error: 'Invalid or expired token' }, 401);
  }
  await next();
});

async function parseJsonWithLimit<T>(req: Request): Promise<{ ok: true; body: T } | { ok: false; status: 400 | 413; error: string }> {
  const lenHeader = req.headers.get('content-length');
  if (lenHeader && Number(lenHeader) > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Payload too large' };
  }
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Payload too large' };
  }
  try {
    return { ok: true, body: JSON.parse(raw) as T };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON' };
  }
}

function normalizeUsername(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase().replace(/^@/, '');
}

function generateInviteCode(): string {
  const bytes = randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i++) {
    chars += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return `BS2D-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

function mapProfile(row: Record<string, unknown>) {
  return {
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name ?? '',
    updatedAt: row.updated_at,
  };
}

function mapFolder(row: Record<string, unknown>) {
  const role = (row.role as FolderRole) || 'owner';
  const memberCount = Number(row.member_count ?? 1);
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    role,
    isShared: role !== 'owner' || memberCount > 1,
    ownerUserId: row.owner_user_id,
    ownerUsername: (row.owner_username as string | null) ?? null,
    ownerDisplayName: (row.owner_display_name as string | null) ?? null,
    memberCount,
  };
}

function mapProjectMeta(row: Record<string, unknown>, userId: string) {
  const folderId = (row.folder_id as string | null) ?? null;
  const ownerUserId = String(row.owner_user_id ?? '');
  const folderOwnerUserId = (row.folder_owner_user_id as string | null) ?? null;
  const role = (row.role as FolderRole) || 'viewer';
  const canDelete =
    folderOwnerUserId === userId ||
    (folderId === null && ownerUserId === userId) ||
    (ownerUserId === userId && role !== 'viewer');
  const canMove = folderOwnerUserId === userId || (folderId === null && ownerUserId === userId);
  return {
    id: row.id,
    folderId,
    folderName: (row.folder_name as string | null) ?? null,
    name: row.name,
    thumbnail: row.thumbnail ?? '',
    boneCount: Number(row.bone_count ?? 0),
    sliceCount: Number(row.slice_count ?? 0),
    animCount: Number(row.anim_count ?? 0),
    role,
    isReadOnly: role === 'viewer',
    canDelete,
    canMove,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapInvite(row: Record<string, unknown>) {
  return {
    id: row.id,
    folderId: row.folder_id,
    inviteCode: row.invite_code,
    invitedUsername: (row.invited_username as string | null) ?? null,
    role: row.role as 'editor' | 'viewer',
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

async function getFolderAccess(
  userId: string,
  folderId: string,
): Promise<{ role: FolderRole; ownerUserId: string; name: string } | null> {
  if (!UUID_RE.test(folderId)) return null;
  const r = await pool.query(
    `SELECT f.name, f.user_id AS owner_user_id,
       CASE WHEN f.user_id = $2 THEN 'owner' ELSE fm.role END AS role
     FROM folders f
     LEFT JOIN folder_members fm ON fm.folder_id = f.id AND fm.user_id = $2
     WHERE f.id = $1`,
    [folderId, userId],
  );
  if (!r.rowCount || !r.rows[0].role) return null;
  return {
    role: r.rows[0].role as FolderRole,
    ownerUserId: String(r.rows[0].owner_user_id),
    name: String(r.rows[0].name),
  };
}

async function getProjectAccess(
  userId: string,
  projectId: string,
): Promise<{
  role: FolderRole;
  ownerUserId: string;
  folderId: string | null;
  folderOwnerUserId: string | null;
  updatedAt: Date;
} | null> {
  if (!UUID_RE.test(projectId)) return null;
  const r = await pool.query(
    `SELECT p.user_id AS owner_user_id,
       p.folder_id,
       p.updated_at,
       f.user_id AS folder_owner_user_id,
       CASE
         WHEN p.folder_id IS NULL AND p.user_id = $2 THEN 'owner'
         WHEN f.user_id = $2 THEN 'owner'
         ELSE fm.role
       END AS role
     FROM projects p
     LEFT JOIN folders f ON f.id = p.folder_id
     LEFT JOIN folder_members fm ON fm.folder_id = p.folder_id AND fm.user_id = $2
     WHERE p.id = $1`,
    [projectId, userId],
  );
  if (!r.rowCount || !r.rows[0].role) return null;
  return {
    role: r.rows[0].role as FolderRole,
    ownerUserId: String(r.rows[0].owner_user_id),
    folderId: (r.rows[0].folder_id as string | null) ?? null,
    folderOwnerUserId: (r.rows[0].folder_owner_user_id as string | null) ?? null,
    updatedAt: new Date(r.rows[0].updated_at as string),
  };
}

// ---------- Profile ----------
app.get('/api/profile', async (c) => {
  const userId = c.get('userId');
  const res = await pool.query(
    'SELECT user_id, username, display_name, updated_at FROM user_profiles WHERE user_id = $1',
    [userId],
  );
  return c.json({ profile: res.rowCount ? mapProfile(res.rows[0]) : null });
});

app.put('/api/profile', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonWithLimit<{ username?: string; displayName?: string }>(c.req.raw);
  if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

  const username = normalizeUsername(parsed.body.username);
  if (!USERNAME_RE.test(username)) {
    return c.json({ error: 'Username must be 3-24 chars (lowercase letters, numbers, underscore)' }, 400);
  }
  const displayName = String(parsed.body.displayName ?? '').trim().slice(0, 60);

  try {
    const res = await pool.query(
      `INSERT INTO user_profiles (user_id, username, display_name, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (user_id) DO UPDATE
         SET username = EXCLUDED.username,
             display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE user_profiles.display_name END,
             updated_at = now()
       RETURNING user_id, username, display_name, updated_at`,
      [userId, username, displayName],
    );
    return c.json({ profile: mapProfile(res.rows[0]) });
  } catch (err) {
    const pgErr = err as { code?: string };
    if (pgErr?.code === '23505') {
      return c.json({ error: `Username @${username} is already taken` }, 409);
    }
    throw err;
  }
});

// ---------- Folders ----------
app.get('/api/folders', async (c) => {
  const userId = c.get('userId');
  const res = await pool.query(
    `SELECT
       f.id, f.name, f.created_at, f.user_id AS owner_user_id,
       up.username AS owner_username,
       COALESCE(NULLIF(up.display_name, ''), u.name) AS owner_display_name,
       CASE WHEN f.user_id = $1 THEN 'owner' ELSE fm.role END AS role,
       (SELECT COUNT(*)::int FROM folder_members m2 WHERE m2.folder_id = f.id) AS member_count
     FROM folders f
     LEFT JOIN folder_members fm ON fm.folder_id = f.id AND fm.user_id = $1
     LEFT JOIN user_profiles up ON up.user_id = f.user_id
     LEFT JOIN neon_auth."user" u ON u.id::text = f.user_id
     WHERE f.user_id = $1 OR fm.user_id = $1
     ORDER BY f.created_at ASC`,
    [userId],
  );
  return c.json({ folders: res.rows.map(mapFolder) });
});

app.post('/api/folders', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonWithLimit<{ name?: string }>(c.req.raw);
  if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);
  const name = String(parsed.body.name ?? '').trim().slice(0, 80);
  if (!name) return c.json({ error: 'Folder name is required' }, 400);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ins = await client.query(
      'INSERT INTO folders (user_id, name) VALUES ($1, $2) RETURNING id, name, created_at, user_id AS owner_user_id',
      [userId, name],
    );
    const folder = ins.rows[0];
    await client.query(
      `INSERT INTO folder_members (folder_id, user_id, role)
       VALUES ($1, $2, 'owner')
       ON CONFLICT (folder_id, user_id) DO NOTHING`,
      [folder.id, userId],
    );
    await client.query('COMMIT');
    return c.json(
      {
        folder: mapFolder({
          ...folder,
          role: 'owner',
          member_count: 1,
          owner_username: null,
          owner_display_name: null,
        }),
      },
      201,
    );
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

app.patch('/api/folders/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid folder id' }, 400);

  const access = await getFolderAccess(userId, id);
  if (!access) return c.json({ error: 'Folder not found' }, 404);
  if (access.role !== 'owner') return c.json({ error: 'Only the folder owner can rename it' }, 403);

  const parsed = await parseJsonWithLimit<{ name?: string }>(c.req.raw);
  if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);
  const name = String(parsed.body.name ?? '').trim().slice(0, 80);
  if (!name) return c.json({ error: 'Folder name is required' }, 400);

  const res = await pool.query(
    `UPDATE folders f
     SET name = $1
     WHERE f.id = $2 AND f.user_id = $3
     RETURNING f.id, f.name, f.created_at, f.user_id AS owner_user_id,
       (SELECT COUNT(*)::int FROM folder_members m2 WHERE m2.folder_id = f.id) AS member_count`,
    [name, id, userId],
  );
  if (!res.rowCount) return c.json({ error: 'Folder not found' }, 404);
  return c.json({ folder: mapFolder({ ...res.rows[0], role: 'owner' }) });
});

app.delete('/api/folders/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid folder id' }, 400);

  const access = await getFolderAccess(userId, id);
  if (!access) return c.json({ error: 'Folder not found' }, 404);
  if (access.role !== 'owner') return c.json({ error: 'Only the folder owner can delete it' }, 403);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Transfer collaborator-created projects inside this folder to owner before uncategorizing them.
    await client.query('UPDATE projects SET user_id = $2 WHERE folder_id = $1 AND user_id <> $2', [id, userId]);
    const res = await client.query('DELETE FROM folders WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
    await client.query('COMMIT');
    if (!res.rowCount) return c.json({ error: 'Folder not found' }, 404);
    return c.json({ deleted: true, id });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// ---------- Folder Sharing & Invites ----------
app.get('/api/folders/:id/members', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid folder id' }, 400);

  const access = await getFolderAccess(userId, id);
  if (!access) return c.json({ error: 'Folder not found' }, 404);

  const membersRes = await pool.query(
    `SELECT fm.user_id, fm.role, fm.joined_at,
       up.username,
       COALESCE(NULLIF(up.display_name, ''), u.name, 'Creator') AS display_name
     FROM folder_members fm
     LEFT JOIN user_profiles up ON up.user_id = fm.user_id
     LEFT JOIN neon_auth."user" u ON u.id::text = fm.user_id
     WHERE fm.folder_id = $1
     ORDER BY CASE fm.role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, fm.joined_at ASC`,
    [id],
  );

  let invites: ReturnType<typeof mapInvite>[] = [];
  if (access.role === 'owner') {
    const invRes = await pool.query(
      `SELECT id, folder_id, invite_code, invited_username, role, expires_at, created_at
       FROM folder_invites
       WHERE folder_id = $1 AND used_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC`,
      [id],
    );
    invites = invRes.rows.map(mapInvite);
  }

  return c.json({
    role: access.role,
    members: membersRes.rows.map((r) => ({
      userId: r.user_id,
      username: (r.username as string | null) ?? null,
      displayName: String(r.display_name ?? 'Creator'),
      role: r.role as FolderRole,
      joinedAt: r.joined_at,
      isSelf: r.user_id === userId,
    })),
    invites,
  });
});

app.post('/api/folders/:id/invites', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid folder id' }, 400);

  const access = await getFolderAccess(userId, id);
  if (!access) return c.json({ error: 'Folder not found' }, 404);
  if (access.role !== 'owner') return c.json({ error: 'Only the folder owner can invite collaborators' }, 403);

  const parsed = await parseJsonWithLimit<{ username?: string; role?: string; expiresInDays?: number }>(c.req.raw);
  if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

  const role: 'editor' | 'viewer' = parsed.body.role === 'viewer' ? 'viewer' : 'editor';
  const days = Math.max(1, Math.min(30, Math.round(Number(parsed.body.expiresInDays) || 7)));

  let invitedUsername: string | null = null;
  if (parsed.body.username && String(parsed.body.username).trim() !== '') {
    const uname = normalizeUsername(parsed.body.username);
    if (!USERNAME_RE.test(uname)) {
      return c.json({ error: 'Username must be 3-24 chars (lowercase letters, numbers, underscore)' }, 400);
    }
    const target = await pool.query('SELECT user_id FROM user_profiles WHERE username = $1', [uname]);
    if (!target.rowCount) {
      return c.json({ error: `Username @${uname} not found. Ask them to set a username in Projects first.` }, 404);
    }
    if (String(target.rows[0].user_id) === userId) {
      return c.json({ error: 'You already own this folder' }, 400);
    }
    invitedUsername = uname;
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateInviteCode();
    try {
      const ins = await pool.query(
        `INSERT INTO folder_invites (folder_id, invite_code, invited_username, role, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + ($6::int * interval '1 day'))
         RETURNING id, folder_id, invite_code, invited_username, role, expires_at, created_at`,
        [id, code, invitedUsername, role, userId, days],
      );
      return c.json({ invite: mapInvite(ins.rows[0]) }, 201);
    } catch (err) {
      const pgErr = err as { code?: string };
      if (pgErr?.code !== '23505') throw err;
    }
  }
  return c.json({ error: 'Failed to generate unique invite code' }, 500);
});

app.delete('/api/folders/:id/invites/:inviteId', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const inviteId = c.req.param('inviteId');
  if (!UUID_RE.test(id) || !UUID_RE.test(inviteId)) return c.json({ error: 'Invalid id' }, 400);

  const access = await getFolderAccess(userId, id);
  if (!access) return c.json({ error: 'Folder not found' }, 404);
  if (access.role !== 'owner') return c.json({ error: 'Only the folder owner can revoke invites' }, 403);

  const res = await pool.query(
    'DELETE FROM folder_invites WHERE id = $1 AND folder_id = $2 AND used_at IS NULL RETURNING id',
    [inviteId, id],
  );
  if (!res.rowCount) return c.json({ error: 'Invite not found' }, 404);
  return c.json({ revoked: true, id: inviteId });
});

app.delete('/api/folders/:id/members/:targetUserId', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  const targetUserId = decodeURIComponent(c.req.param('targetUserId'));
  if (!UUID_RE.test(id) || !targetUserId) return c.json({ error: 'Invalid parameters' }, 400);

  const access = await getFolderAccess(userId, id);
  if (!access) return c.json({ error: 'Folder not found' }, 404);

  const isOwner = access.role === 'owner';
  const isSelf = targetUserId === userId;

  if (targetUserId === access.ownerUserId) {
    return c.json({ error: 'The folder owner cannot be removed' }, 400);
  }
  if (!isOwner && !isSelf) {
    return c.json({ error: 'Only the folder owner can remove other members' }, 403);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('UPDATE projects SET user_id = $3 WHERE folder_id = $1 AND user_id = $2', [
      id,
      targetUserId,
      access.ownerUserId,
    ]);
    const del = await client.query('DELETE FROM folder_members WHERE folder_id = $1 AND user_id = $2 RETURNING user_id', [
      id,
      targetUserId,
    ]);
    await client.query('COMMIT');
    if (!del.rowCount) return c.json({ error: 'Member not found' }, 404);
    return c.json({ removed: true, folderId: id, userId: targetUserId });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

app.post('/api/invites/accept', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonWithLimit<{ code?: string }>(c.req.raw);
  if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

  const code = String(parsed.body.code ?? '').trim().toUpperCase();
  if (!code || code.length < 6) return c.json({ error: 'Invite key is required' }, 400);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invRes = await client.query(
      `SELECT i.id, i.folder_id, i.invited_username, i.role, i.expires_at, i.used_at,
         f.name AS folder_name, f.user_id AS owner_user_id
       FROM folder_invites i
       JOIN folders f ON f.id = i.folder_id
       WHERE i.invite_code = $1
       FOR UPDATE`,
      [code],
    );
    if (!invRes.rowCount) {
      await client.query('ROLLBACK');
      return c.json({ error: 'Invalid invite key' }, 404);
    }
    const inv = invRes.rows[0];
    if (inv.used_at) {
      await client.query('ROLLBACK');
      return c.json({ error: 'Invite key has already been used' }, 409);
    }
    if (new Date(inv.expires_at as string).getTime() <= Date.now()) {
      await client.query('ROLLBACK');
      return c.json({ error: 'Invite key has expired' }, 410);
    }
    if (String(inv.owner_user_id) === userId) {
      await client.query('ROLLBACK');
      return c.json({ error: 'You already own this folder' }, 400);
    }
    if (inv.invited_username) {
      const prof = await client.query('SELECT username FROM user_profiles WHERE user_id = $1', [userId]);
      const myUsername = prof.rowCount ? String(prof.rows[0].username) : '';
      if (!myUsername) {
        await client.query('ROLLBACK');
        return c.json({ error: `Set your username to @${inv.invited_username} before accepting this invite` }, 403);
      }
      if (myUsername !== String(inv.invited_username)) {
        await client.query('ROLLBACK');
        return c.json({ error: `This invite key is reserved for @${inv.invited_username}` }, 403);
      }
    }

    await client.query(
      `INSERT INTO folder_members (folder_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (folder_id, user_id) DO UPDATE
         SET role = CASE WHEN folder_members.role = 'owner' THEN 'owner' ELSE EXCLUDED.role END`,
      [inv.folder_id, userId, inv.role],
    );
    await client.query('UPDATE folder_invites SET used_at = now(), used_by = $2 WHERE id = $1', [inv.id, userId]);
    await client.query('COMMIT');
    return c.json({
      folderId: inv.folder_id,
      folderName: inv.folder_name,
      role: inv.role as 'editor' | 'viewer',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

// ---------- Projects ----------
app.get('/api/projects', async (c) => {
  const userId = c.get('userId');
  const res = await pool.query(
    `SELECT
       p.id, p.folder_id, p.name, p.thumbnail, p.bone_count, p.slice_count, p.anim_count,
       p.created_at, p.updated_at, p.user_id AS owner_user_id,
       f.name AS folder_name,
       f.user_id AS folder_owner_user_id,
       CASE
         WHEN p.folder_id IS NULL AND p.user_id = $1 THEN 'owner'
         WHEN f.user_id = $1 THEN 'owner'
         ELSE fm.role
       END AS role
     FROM projects p
     LEFT JOIN folders f ON f.id = p.folder_id
     LEFT JOIN folder_members fm ON fm.folder_id = p.folder_id AND fm.user_id = $1
     WHERE (p.folder_id IS NULL AND p.user_id = $1)
        OR f.user_id = $1
        OR fm.user_id = $1
     ORDER BY p.updated_at DESC`,
    [userId],
  );
  return c.json({ projects: res.rows.map((row) => mapProjectMeta(row, userId)) });
});

app.post('/api/projects', async (c) => {
  const userId = c.get('userId');
  const parsed = await parseJsonWithLimit<{
    name?: string;
    folderId?: string | null;
    thumbnail?: string;
    boneCount?: number;
    sliceCount?: number;
    animCount?: number;
    data?: Record<string, unknown>;
  }>(c.req.raw);
  if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

  const name = String(parsed.body.name ?? '').trim().slice(0, 120);
  if (!name) return c.json({ error: 'Project name is required' }, 400);
  if (!parsed.body.data || typeof parsed.body.data !== 'object') {
    return c.json({ error: 'Project data is required' }, 400);
  }

  let folderId: string | null = null;
  let folderName: string | null = null;
  let folderOwnerUserId: string | null = null;
  let role: FolderRole = 'owner';

  if (parsed.body.folderId) {
    const access = await getFolderAccess(userId, parsed.body.folderId);
    if (!access) return c.json({ error: 'Folder not found' }, 404);
    if (access.role === 'viewer') return c.json({ error: 'Viewers cannot create projects in this folder' }, 403);
    folderId = parsed.body.folderId;
    folderName = access.name;
    folderOwnerUserId = access.ownerUserId;
    role = access.role;
  }

  const thumbnail = typeof parsed.body.thumbnail === 'string' ? parsed.body.thumbnail.slice(0, 400_000) : '';
  const boneCount = Math.max(0, Math.round(Number(parsed.body.boneCount) || 0));
  const sliceCount = Math.max(0, Math.round(Number(parsed.body.sliceCount) || 0));
  const animCount = Math.max(0, Math.round(Number(parsed.body.animCount) || 0));

  const res = await pool.query(
    `INSERT INTO projects (user_id, folder_id, name, thumbnail, bone_count, slice_count, anim_count, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     RETURNING id, folder_id, name, thumbnail, bone_count, slice_count, anim_count, created_at, updated_at, user_id AS owner_user_id`,
    [userId, folderId, name, thumbnail, boneCount, sliceCount, animCount, JSON.stringify(parsed.body.data)],
  );
  return c.json(
    {
      project: mapProjectMeta(
        {
          ...res.rows[0],
          folder_name: folderName,
          folder_owner_user_id: folderOwnerUserId,
          role,
        },
        userId,
      ),
    },
    201,
  );
});

app.get('/api/projects/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid project id' }, 400);

  const res = await pool.query(
    `SELECT
       p.id, p.folder_id, p.name, p.thumbnail, p.bone_count, p.slice_count, p.anim_count,
       p.data, p.created_at, p.updated_at, p.user_id AS owner_user_id,
       f.name AS folder_name,
       f.user_id AS folder_owner_user_id,
       CASE
         WHEN p.folder_id IS NULL AND p.user_id = $2 THEN 'owner'
         WHEN f.user_id = $2 THEN 'owner'
         ELSE fm.role
       END AS role
     FROM projects p
     LEFT JOIN folders f ON f.id = p.folder_id
     LEFT JOIN folder_members fm ON fm.folder_id = p.folder_id AND fm.user_id = $2
     WHERE p.id = $1
       AND ((p.folder_id IS NULL AND p.user_id = $2) OR f.user_id = $2 OR fm.user_id = $2)`,
    [id, userId],
  );
  if (!res.rowCount) return c.json({ error: 'Project not found' }, 404);
  const row = res.rows[0];
  return c.json({
    project: {
      ...mapProjectMeta(row, userId),
      data: row.data,
    },
  });
});

app.patch('/api/projects/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid project id' }, 400);

  const access = await getProjectAccess(userId, id);
  if (!access) return c.json({ error: 'Project not found' }, 404);
  if (access.role === 'viewer') return c.json({ error: 'Read-only project (viewer)' }, 403);

  const parsed = await parseJsonWithLimit<{
    name?: string;
    folderId?: string | null;
    thumbnail?: string;
    boneCount?: number;
    sliceCount?: number;
    animCount?: number;
    data?: Record<string, unknown>;
    expectedUpdatedAt?: string;
  }>(c.req.raw);
  if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);

  const sets: string[] = [];
  const params: unknown[] = [];
  const add = (col: string, val: unknown, cast = '') => {
    params.push(val);
    sets.push(`${col} = $${params.length}${cast}`);
  };

  if (parsed.body.name !== undefined) {
    const name = String(parsed.body.name).trim().slice(0, 120);
    if (!name) return c.json({ error: 'Project name cannot be empty' }, 400);
    add('name', name);
  }
  if (parsed.body.folderId !== undefined) {
    const targetFolderId = parsed.body.folderId === null || parsed.body.folderId === '' ? null : parsed.body.folderId;
    if (targetFolderId !== access.folderId) {
      const canMove =
        access.folderOwnerUserId === userId || (access.folderId === null && access.ownerUserId === userId);
      if (!canMove) {
        return c.json({ error: 'Only the folder owner can move this project' }, 403);
      }
      if (targetFolderId === null) {
        add('folder_id', null);
      } else {
        const targetAccess = await getFolderAccess(userId, targetFolderId);
        if (!targetAccess) return c.json({ error: 'Target folder not found' }, 404);
        if (targetAccess.role === 'viewer') {
          return c.json({ error: 'Cannot move project into a view-only folder' }, 403);
        }
        add('folder_id', targetFolderId);
      }
    }
  }
  if (parsed.body.thumbnail !== undefined && typeof parsed.body.thumbnail === 'string') {
    add('thumbnail', parsed.body.thumbnail.slice(0, 400_000));
  }
  if (parsed.body.boneCount !== undefined) {
    add('bone_count', Math.max(0, Math.round(Number(parsed.body.boneCount) || 0)));
  }
  if (parsed.body.sliceCount !== undefined) {
    add('slice_count', Math.max(0, Math.round(Number(parsed.body.sliceCount) || 0)));
  }
  if (parsed.body.animCount !== undefined) {
    add('anim_count', Math.max(0, Math.round(Number(parsed.body.animCount) || 0)));
  }
  if (parsed.body.data !== undefined) {
    if (!parsed.body.data || typeof parsed.body.data !== 'object') {
      return c.json({ error: 'Invalid project data' }, 400);
    }
    add('data', JSON.stringify(parsed.body.data), '::jsonb');
  }

  if (!sets.length) {
    return c.json({ error: 'No fields to update' }, 400);
  }

  sets.push('updated_at = now()');
  params.push(id);
  let whereSql = `WHERE id = $${params.length}`;

  if (parsed.body.expectedUpdatedAt) {
    const d = new Date(parsed.body.expectedUpdatedAt);
    if (Number.isNaN(d.getTime())) {
      return c.json({ error: 'Invalid expectedUpdatedAt timestamp' }, 400);
    }
    params.push(d.toISOString());
    whereSql += ` AND date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', $${params.length}::timestamptz)`;
  }

  const res = await pool.query(
    `WITH updated AS (
       UPDATE projects
       SET ${sets.join(', ')}
       ${whereSql}
       RETURNING id, folder_id, name, thumbnail, bone_count, slice_count, anim_count, created_at, updated_at, user_id AS owner_user_id
     )
     SELECT u.*,
       f.name AS folder_name,
       f.user_id AS folder_owner_user_id,
       CASE
         WHEN u.folder_id IS NULL AND u.owner_user_id = $${params.length + 1} THEN 'owner'
         WHEN f.user_id = $${params.length + 1} THEN 'owner'
         ELSE fm.role
       END AS role
     FROM updated u
     LEFT JOIN folders f ON f.id = u.folder_id
     LEFT JOIN folder_members fm ON fm.folder_id = u.folder_id AND fm.user_id = $${params.length + 1}`,
    [...params, userId],
  );

  if (!res.rowCount) {
    const check = await pool.query('SELECT updated_at FROM projects WHERE id = $1', [id]);
    if (!check.rowCount) return c.json({ error: 'Project not found' }, 404);
    return c.json(
      {
        error: 'Project was modified by another collaborator. Reload to get the latest version.',
        updatedAt: check.rows[0].updated_at,
      },
      409,
    );
  }
  return c.json({ project: mapProjectMeta(res.rows[0], userId) });
});

app.delete('/api/projects/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid project id' }, 400);

  const access = await getProjectAccess(userId, id);
  if (!access) return c.json({ error: 'Project not found' }, 404);

  const canDelete =
    access.folderOwnerUserId === userId ||
    (access.folderId === null && access.ownerUserId === userId) ||
    (access.ownerUserId === userId && access.role !== 'viewer');
  if (!canDelete) {
    return c.json({ error: 'Only the owner can delete this project' }, 403);
  }

  const res = await pool.query('DELETE FROM projects WHERE id = $1 RETURNING id', [id]);
  if (!res.rowCount) return c.json({ error: 'Project not found' }, 404);
  return c.json({ deleted: true, id });
});

app.onError((err, c) => {
  console.error('[api error]', err);
  return c.json({ error: 'Internal server error' }, 500);
});

export default app;
