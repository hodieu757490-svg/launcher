const API_BASE = import.meta.env.VITE_API_URL || '';

export interface UserProfile {
  id: number;
  username: string;
  email: string;
  role: 'player' | 'moderator' | 'admin' | 'superadmin';
  discord_id?: string | null;
  discord_username?: string | null;
  discord_avatar?: string | null;
  is_banned: boolean;
  ban_reason?: string | null;
  whitelist_status: 'none' | 'pending' | 'approved' | 'rejected';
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
  status: string;
  require_whitelist: boolean;
  tags: string[];
}

export interface NewsPost {
  id: number;
  title: string;
  category: string;
  summary: string;
  content_md: string;
  image_url?: string | null;
  is_pinned: boolean;
  published_at: string;
}

export interface WhitelistApp {
  id: number;
  user_id: number;
  username: string;
  discord_username?: string | null;
  character_name: string;
  age: number;
  rp_experience: string;
  backstory: string;
  scenario_answer: string;
  status: 'pending' | 'approved' | 'rejected';
  review_note?: string | null;
  created_at: string;
  reviewed_at?: string | null;
}

export interface AdminUserRow {
  id: number;
  username: string;
  email: string;
  role: string;
  discord_id?: string | null;
  discord_username?: string | null;
  hwid_hash?: string | null;
  is_banned: boolean;
  ban_reason?: string | null;
  created_at: string;
}

export interface DashboardStats {
  total_users: number;
  banned_users: number;
  pending_whitelists: number;
  approved_whitelists: number;
  online_players: number;
}

export function getToken(): string | null {
  return localStorage.getItem('wsc_token');
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem('wsc_token', token);
  else localStorage.removeItem('wsc_token');
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Request failed (${res.status})`);
  }
  return data as T;
}
