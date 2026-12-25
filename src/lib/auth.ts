import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';
import { NEON_AUTH_URL } from './neonConfig';

export const authClient = createAuthClient(NEON_AUTH_URL, {
  adapter: BetterAuthReactAdapter(),
});

let cachedToken: { value: string; expiresAt: number } | null = null;

export function clearTokenCache(): void {
  cachedToken = null;
}

export async function getAuthToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.value;
  }
  try {
    const { data, error } = await authClient.token();
    if (error || !data?.token) {
      cachedToken = null;
      return null;
    }
    // Cache short-lived EdDSA JWT (15m TTL) for 4 minutes to avoid redundant /token requests.
    cachedToken = { value: data.token, expiresAt: Date.now() + 4 * 60 * 1000 };
    return data.token;
  } catch {
    cachedToken = null;
    return null;
  }
}
