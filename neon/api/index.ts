import { attachDatabasePool } from '@neon/functions';
import { Hono } from 'hono';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { Pool } from 'pg';

const MAX_BODY_BYTES = 12 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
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

function mapFolder(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
  };
}

function mapProjectMeta(row: Record<string, unknown>) {
  return {
    id: row.id,
    folderId: row.folder_id ?? null,
    name: row.name,
    thumbnail: row.thumbnail ?? '',
    boneCount: Number(row.bone_count ?? 0),
    sliceCount: Number(row.slice_count ?? 0),
    animCount: Number(row.anim_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function assertFolderOwned(userId: string, folderId: string): Promise<boolean> {
  if (!UUID_RE.test(folderId)) return false;
  const r = await pool.query('SELECT 1 FROM folders WHERE id = $1 AND user_id = $2', [folderId, userId]);
  return (r.rowCount ?? 0) > 0;
}

// ---------- Folders ----------
app.get('/api/folders', async (c) => {
  const userId = c.get('userId');
  const res = await pool.query(
    'SELECT id, name, created_at FROM folders WHERE user_id = $1 ORDER BY created_at ASC',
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

  const res = await pool.query(
    'INSERT INTO folders (user_id, name) VALUES ($1, $2) RETURNING id, name, created_at',
    [userId, name],
  );
  return c.json({ folder: mapFolder(res.rows[0]) }, 201);
});

app.patch('/api/folders/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid folder id' }, 400);

  const parsed = await parseJsonWithLimit<{ name?: string }>(c.req.raw);
  if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);
  const name = String(parsed.body.name ?? '').trim().slice(0, 80);
  if (!name) return c.json({ error: 'Folder name is required' }, 400);

  const res = await pool.query(
    'UPDATE folders SET name = $1 WHERE id = $2 AND user_id = $3 RETURNING id, name, created_at',
    [name, id, userId],
  );
  if (!res.rowCount) return c.json({ error: 'Folder not found' }, 404);
  return c.json({ folder: mapFolder(res.rows[0]) });
});

app.delete('/api/folders/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid folder id' }, 400);

  const res = await pool.query('DELETE FROM folders WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
  if (!res.rowCount) return c.json({ error: 'Folder not found' }, 404);
  return c.json({ deleted: true, id });
});

// ---------- Projects ----------
app.get('/api/projects', async (c) => {
  const userId = c.get('userId');
  const res = await pool.query(
    `SELECT id, folder_id, name, thumbnail, bone_count, slice_count, anim_count, created_at, updated_at
     FROM projects
     WHERE user_id = $1
     ORDER BY updated_at DESC`,
    [userId],
  );
  return c.json({ projects: res.rows.map(mapProjectMeta) });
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
  if (parsed.body.folderId) {
    const owned = await assertFolderOwned(userId, parsed.body.folderId);
    if (!owned) return c.json({ error: 'Folder not found' }, 404);
    folderId = parsed.body.folderId;
  }

  const thumbnail = typeof parsed.body.thumbnail === 'string' ? parsed.body.thumbnail.slice(0, 400_000) : '';
  const boneCount = Math.max(0, Math.round(Number(parsed.body.boneCount) || 0));
  const sliceCount = Math.max(0, Math.round(Number(parsed.body.sliceCount) || 0));
  const animCount = Math.max(0, Math.round(Number(parsed.body.animCount) || 0));

  const res = await pool.query(
    `INSERT INTO projects (user_id, folder_id, name, thumbnail, bone_count, slice_count, anim_count, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     RETURNING id, folder_id, name, thumbnail, bone_count, slice_count, anim_count, created_at, updated_at`,
    [userId, folderId, name, thumbnail, boneCount, sliceCount, animCount, JSON.stringify(parsed.body.data)],
  );
  return c.json({ project: mapProjectMeta(res.rows[0]) }, 201);
});

app.get('/api/projects/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid project id' }, 400);

  const res = await pool.query(
    `SELECT id, folder_id, name, thumbnail, bone_count, slice_count, anim_count, data, created_at, updated_at
     FROM projects
     WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  if (!res.rowCount) return c.json({ error: 'Project not found' }, 404);
  const row = res.rows[0];
  return c.json({
    project: {
      ...mapProjectMeta(row),
      data: row.data,
    },
  });
});

app.patch('/api/projects/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid project id' }, 400);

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
    if (parsed.body.folderId === null || parsed.body.folderId === '') {
      add('folder_id', null);
    } else {
      const owned = await assertFolderOwned(userId, parsed.body.folderId);
      if (!owned) return c.json({ error: 'Folder not found' }, 404);
      add('folder_id', parsed.body.folderId);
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
  params.push(id, userId);

  const res = await pool.query(
    `UPDATE projects
     SET ${sets.join(', ')}
     WHERE id = $${params.length - 1} AND user_id = $${params.length}
     RETURNING id, folder_id, name, thumbnail, bone_count, slice_count, anim_count, created_at, updated_at`,
    params,
  );
  if (!res.rowCount) return c.json({ error: 'Project not found' }, 404);
  return c.json({ project: mapProjectMeta(res.rows[0]) });
});

app.delete('/api/projects/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');
  if (!UUID_RE.test(id)) return c.json({ error: 'Invalid project id' }, 400);

  const res = await pool.query('DELETE FROM projects WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
  if (!res.rowCount) return c.json({ error: 'Project not found' }, 404);
  return c.json({ deleted: true, id });
});

app.onError((err, c) => {
  console.error('[api error]', err);
  return c.json({ error: 'Internal server error' }, 500);
});

export default app;
