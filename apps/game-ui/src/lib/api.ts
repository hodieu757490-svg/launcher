export const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8080';

export interface UserProfile {
  id: number;
  username: string;
  email: string;
  role: string;
  discord_id: string | null;
  discord_username: string | null;
  discord_avatar: string | null;
  is_banned: boolean;
  ban_reason: string | null;
  whitelist_status: 'approved' | 'role_not_configured' | 'missing_role' | 'not_in_guild' | string;
}

export interface DetectedDiscordAccount {
  id: string;
  username: string;
  global_name: string | null;
  avatar_url: string | null;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface ServerInfo {
  id: number;
  slug: string;
  name: string;
  description: string;
  host: string;
  port: number;
  max_players: number;
  current_players: number;
  status: 'online' | 'offline' | 'maintenance' | string;
  require_whitelist: boolean;
  tags: string[];
}

export interface NewsPost {
  id: number;
  title: string;
  category: string;
  summary: string;
  content_md: string;
  image_url: string | null;
  is_pinned: boolean;
  published_at: string;
}

export interface JoinTicketResponse {
  ticket: string;
  expires_at: number;
  connect_address: string;
  server_name: string;
}

async function apiRequest<T>(
  baseUrl: string,
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, {
    ...options,
    headers,
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string; message?: string } | null;
    throw new Error(errObj?.error || errObj?.message || `HTTP ${res.status}`);
  }

  return parsed as T;
}

export async function detectLocalDiscord(
  baseUrl: string
): Promise<DetectedDiscordAccount | null> {
  const res = await apiRequest<{ detected: DetectedDiscordAccount | null }>(
    baseUrl,
    '/api/v1/auth/discord/local-detect'
  );
  return res.detected;
}

export async function confirmLocalDiscord(
  baseUrl: string,
  account: DetectedDiscordAccount
): Promise<AuthResponse> {
  return apiRequest<AuthResponse>(baseUrl, '/api/v1/auth/discord/local-confirm', {
    method: 'POST',
    body: JSON.stringify({
      discord_id: account.id,
      username: account.username,
      global_name: account.global_name,
      avatar_url: account.avatar_url,
      hwid_hash: `wave-client-${account.id}`,
    }),
  });
}

export async function startDiscordBrowserPoll(
  baseUrl: string
): Promise<{ poll_id: string; url: string }> {
  return apiRequest<{ poll_id: string; url: string }>(
    baseUrl,
    '/api/v1/auth/discord/poll-start',
    { method: 'POST' }
  );
}

export async function checkDiscordBrowserPoll(
  baseUrl: string,
  pollId: string
): Promise<{ status: 'pending' | 'completed'; token?: string; user?: UserProfile }> {
  return apiRequest(baseUrl, `/api/v1/auth/discord/poll/${encodeURIComponent(pollId)}`);
}

export async function fetchMe(baseUrl: string, token: string): Promise<UserProfile> {
  return apiRequest<UserProfile>(baseUrl, '/api/v1/auth/me', {}, token);
}

export async function fetchServers(baseUrl: string): Promise<ServerInfo[]> {
  return apiRequest<ServerInfo[]>(baseUrl, '/api/v1/servers');
}

export async function fetchNews(baseUrl: string): Promise<NewsPost[]> {
  return apiRequest<NewsPost[]>(baseUrl, '/api/v1/news');
}

export async function issueJoinTicket(
  baseUrl: string,
  token: string,
  serverSlug: string,
  hwidHash: string
): Promise<JoinTicketResponse> {
  return apiRequest<JoinTicketResponse>(
    baseUrl,
    '/api/v1/tickets/issue',
    {
      method: 'POST',
      body: JSON.stringify({
        server_slug: serverSlug,
        hwid_hash: hwidHash,
      }),
    },
    token
  );
}
