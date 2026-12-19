import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { check } from '@tauri-apps/plugin-updater';
import { BRANDING } from './branding';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  FolderSearch,
  Globe,
  LogOut,
  Minus,
  Play,
  RefreshCw,
  Settings,
  ShieldCheck,
  Trash2,
  Waves,
  Wifi,
  X,
} from 'lucide-react';

interface UserProfile {
  id: number;
  username: string;
  email: string;
  role: string;
  discord_id?: string | null;
  discord_username?: string | null;
  discord_avatar?: string | null;
  whitelist_status: 'approved' | 'missing_role' | 'not_in_guild' | 'role_not_configured' | string;
}

interface ServerInfo {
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

interface NewsPost {
  id: number;
  title: string;
  category: string;
  summary: string;
  published_at: string;
}

interface SyncProgress {
  stage: string;
  current: number;
  total: number;
  percent: number;
}

interface LocalDiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar_url?: string | null;
}

const isTauriEnv = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const DiscordIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
  </svg>
);

export default function App() {
  const [tab, setTab] = useState<'play' | 'settings'>('play');
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('wave_launcher_token'));
  const [user, setUser] = useState<UserProfile | null>(null);
  const [servers, setServers] = useState<ServerInfo[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string>('');
  const [news, setNews] = useState<NewsPost[]>([]);
  const [directConnect, setDirectConnect] = useState('');
  const [hwid, setHwid] = useState<string>('web-preview-hwid');

  const [statusMsg, setStatusMsg] = useState<string>('Sẵn sàng kết nối');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [detectedDiscord, setDetectedDiscord] = useState<LocalDiscordUser | null>(null);
  const [scanningDiscord, setScanningDiscord] = useState(false);

  const [updateAvailable, setUpdateAvailable] = useState<{ version: string; notes: string } | null>(null);
  const [updatingApp, setUpdatingApp] = useState(false);

  const [gtaPath, setGtaPath] = useState(() => localStorage.getItem('wave_gta_path') || '');
  const [clientExePath, setClientExePath] = useState(
    () => localStorage.getItem('wave_client_exe') || ''
  );
  const [channel, setChannel] = useState(() => localStorage.getItem('wave_channel') || 'stable');
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null);

  const api = async <T,>(path: string, init: RequestInit = {}, authToken?: string | null): Promise<T> => {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const t = authToken !== undefined ? authToken : token;
    if (t) headers.set('Authorization', `Bearer ${t}`);
    const res = await fetch(`${BRANDING.apiBaseUrl}${path}`, { ...init, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    return data as T;
  };

  const refreshProfile = async (tok?: string | null) => {
    const activeToken = tok !== undefined ? tok : token;
    if (!activeToken) {
      setUser(null);
      return;
    }
    try {
      const me = await api<UserProfile>('/api/v1/auth/me', {}, activeToken);
      setUser(me);
      if (me.whitelist_status === 'approved') {
        setStatusMsg('Đã xác thực Role Discord — Sẵn sàng vào game!');
      } else if (me.whitelist_status === 'missing_role') {
        setStatusMsg('Tài khoản Discord chưa có Role Whitelist');
      } else if (me.whitelist_status === 'not_in_guild') {
        setStatusMsg('Bạn chưa tham gia máy chủ Discord WAVE ROLEPLAY');
      }
    } catch {
      localStorage.removeItem('wave_launcher_token');
      setToken(null);
      setUser(null);
    }
  };

  const refreshServers = async () => {
    try {
      const [s, n] = await Promise.all([
        api<ServerInfo[]>('/api/v1/servers', {}, null),
        api<NewsPost[]>('/api/v1/news', {}, null),
      ]);
      setServers(s);
      if (s.length > 0 && !selectedSlug) setSelectedSlug(s[0].slug);
      setNews(n);
    } catch {
      setStatusMsg('Backend offline (kiểm tra kết nối tới :8080)');
    }
  };

  const scanLocalDiscord = async () => {
    if (!isTauriEnv()) return;
    setScanningDiscord(true);
    try {
      const found = await invoke<LocalDiscordUser | null>('detect_local_discord', {
        clientId: BRANDING.discordClientId,
      });
      setDetectedDiscord(found);
      if (found) {
        setStatusMsg(`Phát hiện Discord: ${found.global_name || found.username}`);
      } else {
        setStatusMsg('Chưa phát hiện ứng dụng Discord đang mở');
      }
    } catch {
      setDetectedDiscord(null);
    } finally {
      setScanningDiscord(false);
    }
  };

  const checkLauncherUpdate = async (silent = false) => {
    if (!isTauriEnv()) return;
    try {
      if (!silent) setStatusMsg('Đang kiểm tra cập nhật Wave Launcher...');
      const update = await check();
      if (update) {
        setUpdateAvailable({
          version: update.version,
          notes: update.body || 'Bản cập nhật mới của Wave Launcher đã sẵn sàng.',
        });
        setStatusMsg(`Có bản cập nhật mới v${update.version}`);
      } else if (!silent) {
        setStatusMsg(`Wave Launcher v${BRANDING.launcherVersion} là bản mới nhất`);
      }
    } catch {
      if (!silent) setStatusMsg('Không tìm thấy bản cập nhật mới');
    }
  };

  const installLauncherUpdate = async () => {
    if (!isTauriEnv()) return;
    setUpdatingApp(true);
    setStatusMsg('Đang tải và xác thực chữ ký bản cập nhật...');
    try {
      const update = await check();
      if (update) {
        await update.downloadAndInstall();
        setStatusMsg('Đã cài bản cập nhật! Vui lòng khởi động lại Wave Launcher.');
      }
    } catch (err) {
      setErrorMsg(`Cập nhật thất bại: ${(err as Error).message}`);
    } finally {
      setUpdatingApp(false);
    }
  };

  useEffect(() => {
    (async () => {
      if (isTauriEnv()) {
        try {
          const hw = await invoke<string>('get_hwid_hash');
          setHwid(hw);
          if (!gtaPath) {
            const detected = await invoke<string | null>('detect_gta_path');
            if (detected) {
              setGtaPath(detected);
              localStorage.setItem('wave_gta_path', detected);
            }
          }
          scanLocalDiscord();
          checkLauncherUpdate(true);
        } catch {
          // ignore
        }
      }
      await refreshServers();
    })();

    const poll = setInterval(refreshServers, 15000);
    let unlisten: (() => void) | undefined;
    if (isTauriEnv()) {
      listen<SyncProgress>('sync-progress', (ev) => {
        setSyncProgress(ev.payload);
        setStatusMsg(`${ev.payload.stage} (${ev.payload.percent}%)`);
      }).then((fn) => {
        unlisten = fn;
      });
    }
    return () => {
      clearInterval(poll);
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    refreshProfile();
  }, [token]);

  const handleConfirmLocalDiscord = async () => {
    if (!detectedDiscord) return;
    setErrorMsg(null);
    setBusy(true);
    setStatusMsg('Đang xác nhận Discord & kiểm tra Role máy chủ...');
    try {
      const res = await api<{ token: string; user: UserProfile }>(
        '/api/v1/auth/discord/local-confirm',
        {
          method: 'POST',
          body: JSON.stringify({
            discord_id: detectedDiscord.id,
            username: detectedDiscord.username,
            global_name: detectedDiscord.global_name,
            avatar_url: detectedDiscord.avatar_url,
            hwid_hash: hwid,
          }),
        },
        null
      );
      localStorage.setItem('wave_launcher_token', res.token);
      setToken(res.token);
      setUser(res.user);
      setStatusMsg(`Chào mừng, ${res.user.discord_username || res.user.username}!`);
    } catch (err) {
      setErrorMsg((err as Error).message);
      setStatusMsg('Xác nhận Discord thất bại');
    } finally {
      setBusy(false);
    }
  };

  const handleDiscordLogin = async () => {
    setErrorMsg(null);
    setBusy(true);
    setStatusMsg('Đang mở trình duyệt để xác thực tài khoản Discord...');
    try {
      if (!isTauriEnv()) {
        throw new Error('Đăng nhập Discord hoạt động trong bản Desktop Wave Launcher.');
      }
      const jwt = await invoke<string>('start_discord_loopback_login', {
        apiBaseUrl: BRANDING.apiBaseUrl,
      });
      localStorage.setItem('wave_launcher_token', jwt);
      setToken(jwt);
      setStatusMsg('Đăng nhập Discord thành công!');
    } catch (err) {
      setErrorMsg((err as Error).message);
      setStatusMsg('Đăng nhập Discord thất bại');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncCache = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      if (isTauriEnv()) {
        const msg = await invoke<string>('verify_and_sync_client', {
          apiBaseUrl: BRANDING.apiBaseUrl,
          channel,
        });
        setStatusMsg(msg);
      } else {
        setStatusMsg('Cache verified');
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
      setSyncProgress(null);
    }
  };

  const handlePlay = async () => {
    if (!user) return;
    setErrorMsg(null);
    setBusy(true);
    setStatusMsg('Đang kiểm tra Role Discord & cấp vé Ed25519...');
    try {
      const targetSlug = selectedSlug || servers[0]?.slug || 'main-rp';
      const ticketRes = await api<{
        ticket: string;
        connect_address: string;
        server_name: string;
      }>('/api/v1/tickets/issue', {
        method: 'POST',
        body: JSON.stringify({ server_slug: targetSlug, hwid_hash: hwid }),
      });

      const connectAddr = directConnect.trim() || ticketRes.connect_address;
      setStatusMsg(`Đang khởi chạy ${ticketRes.server_name} (${connectAddr})...`);

      if (isTauriEnv()) {
        const msg = await invoke<string>('launch_game', {
          clientExePath,
          gtaPath,
          connectAddress: connectAddr,
          joinTicket: ticketRes.ticket,
          username: user.discord_username || user.username,
        });
        setStatusMsg(msg);
      } else {
        setStatusMsg(`Đã cấp vé hợp lệ cho ${connectAddr}`);
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
      setStatusMsg('Không thể khởi chạy game');
      refreshProfile();
    } finally {
      setBusy(false);
    }
  };

  const selectedServer = servers.find((s) => s.slug === selectedSlug) || servers[0];
  const displayName = user?.discord_username || user?.username || '';
  const hasDiscordRole =
    user?.whitelist_status === 'approved' || user?.whitelist_status === 'role_not_configured';

  const roleBadgeLabel =
    user?.whitelist_status === 'approved'
      ? 'ROLE WHITELIST: OK'
      : user?.whitelist_status === 'not_in_guild'
      ? 'CHƯA VÀO DISCORD'
      : user?.whitelist_status === 'missing_role'
      ? 'THIẾU ROLE WHITELIST'
      : 'DISCORD OK';

  return (
    <div className="h-screen w-screen flex flex-col border border-blue-900/50 bg-[#040812]/95">
      {/* Custom Frameless Titlebar */}
      <header
        data-tauri-drag-region
        className="h-12 px-4 flex items-center justify-between border-b border-blue-950/90 bg-[#070f20]/95"
      >
        <div className="flex items-center gap-6" data-tauri-drag-region>
          <div className="flex items-center gap-2.5">
            <img
              src="/wave-logo.png"
              alt="Wave Roleplay"
              className="w-8 h-8 rounded-lg shadow-lg shadow-blue-500/30 border border-blue-500/40 object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <div>
              <p className="font-display font-bold text-base leading-none tracking-wider text-white">
                {BRANDING.appName}
              </p>
              <p className="text-[10px] font-mono text-sky-400">{BRANDING.tagline}</p>
            </div>
          </div>

          {user && (
            <div className="flex items-center gap-1">
              <button
                onClick={() => setTab('play')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition ${
                  tab === 'play'
                    ? 'bg-blue-600/25 text-sky-300 border border-blue-500/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Play
              </button>
              <button
                onClick={() => setTab('settings')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition flex items-center gap-1 ${
                  tab === 'settings'
                    ? 'bg-blue-600/25 text-sky-300 border border-blue-500/40'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Settings className="w-3.5 h-3.5" /> Cài đặt
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {user && (
            <div className="flex items-center gap-2.5 mr-2 px-2.5 py-1 rounded-lg bg-[#0b172e] border border-blue-900/60">
              {user.discord_avatar && (
                <img
                  src={user.discord_avatar}
                  alt={displayName}
                  className="w-6 h-6 rounded-full border border-sky-400/50"
                />
              )}
              <div className="text-right">
                <p className="text-xs font-semibold leading-tight text-white">{displayName}</p>
                <p
                  className={`text-[10px] font-mono ${
                    hasDiscordRole ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {roleBadgeLabel}
                </p>
              </div>
              <button
                onClick={() => {
                  localStorage.removeItem('wave_launcher_token');
                  setToken(null);
                  setUser(null);
                }}
                className="text-slate-400 hover:text-rose-400"
                title="Đăng xuất"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <button
            onClick={() => isTauriEnv() && getCurrentWindow().minimize()}
            className="p-1.5 rounded hover:bg-blue-950 text-slate-400 hover:text-white"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            onClick={() => isTauriEnv() && getCurrentWindow().close()}
            className="p-1.5 rounded hover:bg-rose-600 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Auto-Update Banner */}
      {updateAvailable && (
        <div className="px-5 py-2 bg-gradient-to-r from-blue-600/30 via-sky-500/25 to-blue-600/30 border-b border-sky-500/40 flex items-center justify-between text-xs">
          <span className="flex items-center gap-2 text-sky-200 font-medium">
            <ArrowUpCircle className="w-4 h-4 text-sky-400" />
            Phiên bản Wave Launcher <strong>v{updateAvailable.version}</strong> đã sẵn sàng — {updateAvailable.notes}
          </span>
          <button
            onClick={installLauncherUpdate}
            disabled={updatingApp}
            className="px-3 py-1 rounded bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold"
          >
            {updatingApp ? 'Đang cập nhật...' : 'Cập nhật ngay'}
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-6">
        {!user ? (
          /* Instant Discord Desktop Auto-Detect & 1-Click Confirm Screen */
          <div className="h-full flex items-center justify-center">
            <div className="w-full max-w-md bg-gradient-to-b from-[#09162e]/95 to-[#050c1b]/95 border border-blue-800/60 rounded-2xl p-7 text-center space-y-5 shadow-2xl shadow-blue-950/70">
              <div className="flex items-center justify-center gap-2.5">
                <img
                  src="/wave-logo.png"
                  alt="Wave Roleplay"
                  className="w-9 h-9 rounded-xl border border-blue-500/50 shadow-lg shadow-blue-500/30"
                />
                <div className="text-left">
                  <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-sky-400">
                    WAVE ROLEPLAY
                  </p>
                  <h1 className="font-display text-2xl font-bold leading-none text-white">
                    XÁC NHẬN DISCORD
                  </h1>
                </div>
              </div>

              {detectedDiscord ? (
                <div className="p-5 rounded-2xl bg-[#040914]/90 border border-blue-500/40 space-y-4">
                  <p className="text-xs text-sky-300 font-medium">
                    Đây có phải tài khoản Discord của bạn không?
                  </p>
                  <div className="flex flex-col items-center gap-2.5">
                    {detectedDiscord.avatar_url ? (
                      <img
                        src={detectedDiscord.avatar_url}
                        alt={detectedDiscord.username}
                        className="w-20 h-20 rounded-full border-2 border-sky-400 shadow-xl shadow-blue-500/30 object-cover"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-full bg-[#5865F2] flex items-center justify-center">
                        <DiscordIcon className="w-10 h-10 text-white" />
                      </div>
                    )}
                    <div>
                      <p className="font-display text-2xl font-bold text-white leading-tight">
                        {detectedDiscord.global_name || detectedDiscord.username}
                      </p>
                      <p className="text-xs font-mono text-slate-400">
                        @{detectedDiscord.username} · ID {detectedDiscord.id}
                      </p>
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="text-left text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    onClick={handleConfirmLocalDiscord}
                    disabled={busy}
                    className="w-full py-3.5 px-5 rounded-xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 hover:from-blue-500 hover:to-cyan-300 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-xl shadow-blue-600/35 disabled:opacity-60 transition"
                  >
                    <CheckCircle2 className="w-5 h-5" />
                    {busy ? 'Đang kiểm tra Role Discord...' : 'Đúng, xác nhận tài khoản này'}
                  </button>

                  <div className="flex items-center justify-center gap-4 pt-1">
                    <button
                      onClick={scanLocalDiscord}
                      disabled={scanningDiscord}
                      className="text-xs text-slate-400 hover:text-sky-300 inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Quét lại
                    </button>
                    <span className="text-slate-700">|</span>
                    <button
                      onClick={handleDiscordLogin}
                      disabled={busy}
                      className="text-xs text-sky-400 hover:text-sky-300"
                    >
                      Không phải / Đổi tài khoản khác
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-[#040914]/90 border border-blue-900/60 text-xs text-slate-300 space-y-2">
                    <p className="font-semibold text-white">
                      {scanningDiscord
                        ? 'Đang dò tìm ứng dụng Discord trên máy...'
                        : 'Chưa phát hiện ứng dụng Discord đang mở trên máy'}
                    </p>
                    <p className="text-slate-400">
                      Hãy mở app Discord trên máy tính rồi bấm <strong>Quét lại Discord</strong>, hoặc đăng nhập qua trình duyệt bên dưới.
                    </p>
                  </div>

                  {errorMsg && (
                    <div className="text-left text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    onClick={scanLocalDiscord}
                    disabled={scanningDiscord}
                    className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30 transition"
                  >
                    <RefreshCw className={`w-4 h-4 ${scanningDiscord ? 'animate-spin' : ''}`} />
                    Quét lại Discord trên máy
                  </button>

                  <button
                    onClick={handleDiscordLogin}
                    disabled={busy}
                    className="w-full py-2.5 px-5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white font-semibold text-xs flex items-center justify-center gap-2 transition"
                  >
                    <DiscordIcon className="w-4 h-4" />
                    Đăng nhập Discord qua trình duyệt
                  </button>
                </div>
              )}

              <div className="flex items-center justify-center gap-4 text-[11px] font-mono text-slate-500">
                <span className="inline-flex items-center gap-1 text-sky-400/80">
                  <ShieldCheck className="w-3.5 h-3.5" /> Discord Role Check
                </span>
                <span>·</span>
                <span>
                  {selectedServer
                    ? `${selectedServer.current_players}/${selectedServer.max_players} Online`
                    : 'Server Online'}
                </span>
              </div>
            </div>
          </div>
        ) : tab === 'play' ? (
          <div className="grid grid-cols-12 gap-6 h-full">
            {/* Left Play & Server Column */}
            <div className="col-span-7 flex flex-col justify-between gap-4">
              <div className="bg-gradient-to-br from-[#0a1833] via-[#071124] to-[#060d1c] border border-blue-800/50 rounded-2xl p-6 space-y-5 relative overflow-hidden shadow-2xl">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    <Wifi className="w-3 h-3" /> {selectedServer?.status?.toUpperCase() || 'ONLINE'}
                  </span>
                  <span className="text-xs font-mono text-sky-300">
                    {selectedServer
                      ? `${selectedServer.current_players} / ${selectedServer.max_players} Người chơi`
                      : '0 / 48 Người chơi'}
                  </span>
                </div>

                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-mono text-sky-400 mb-1">
                    <Waves className="w-4 h-4" /> OFFICIAL GTA V ROLEPLAY
                  </div>
                  <h2 className="font-display text-4xl font-bold tracking-wide text-white">
                    {selectedServer?.name || BRANDING.serverName}
                  </h2>
                  <p className="text-xs text-slate-300/80 mt-1">
                    {selectedServer?.description || 'Official GTA V Roleplay · Wave Launcher · Discord Role Auth'}
                  </p>
                </div>

                {/* Live Discord Role Status Strip */}
                {!hasDiscordRole ? (
                  <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        {user.whitelist_status === 'not_in_guild'
                          ? 'Bạn chưa tham gia máy chủ Discord WAVE ROLEPLAY.'
                          : 'Tài khoản Discord của bạn chưa có Role Whitelist trong server Discord.'}
                      </span>
                    </div>
                    <button
                      onClick={() => refreshProfile()}
                      className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold shrink-0 flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Kiểm tra lại
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300 flex items-center justify-between">
                    <span className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      {user.whitelist_status === 'approved'
                        ? 'Đã xác thực Role Whitelist Discord thành công!'
                        : 'Tài khoản Discord đã sẵn sàng vào thành phố'}
                    </span>
                    <button
                      onClick={() => refreshProfile()}
                      className="text-[11px] text-sky-300 hover:text-sky-200 flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" /> Check Role
                    </button>
                  </div>
                )}

                {errorMsg && (
                  <div className="text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-lg px-3 py-2">
                    {errorMsg}
                  </div>
                )}

                {syncProgress && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-mono text-sky-300">
                      <span>{syncProgress.stage}</span>
                      <span>{syncProgress.percent}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-900 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-blue-500 to-sky-400 transition-all"
                        style={{ width: `${syncProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-3 pt-2">
                  <button
                    onClick={handlePlay}
                    disabled={busy || !hasDiscordRole}
                    className="flex-1 py-3.5 px-6 rounded-xl bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 hover:from-blue-500 hover:to-cyan-300 text-slate-950 font-display font-bold text-xl tracking-wider flex items-center justify-center gap-2 shadow-xl shadow-blue-600/35 disabled:opacity-45 transition"
                  >
                    <Play className="w-5 h-5 fill-slate-950" /> VÀO GAME NGAY
                  </button>
                  <button
                    onClick={handleSyncCache}
                    disabled={busy}
                    className="py-3.5 px-4 rounded-xl bg-[#0c1c3a] hover:bg-[#122852] border border-blue-700/50 text-xs font-semibold flex items-center gap-2 text-sky-200 transition"
                  >
                    <Download className="w-4 h-4 text-sky-400" /> Đồng bộ Cache
                  </button>
                </div>
              </div>

              <div className="bg-[#071124]/95 border border-blue-900/60 rounded-xl p-4 flex items-center gap-3">
                <Globe className="w-4 h-4 text-sky-400 shrink-0" />
                <input
                  className="flex-1 bg-transparent text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none"
                  placeholder="Direct Connect (mặc định dùng IP server, VD: 127.0.0.1:30120)"
                  value={directConnect}
                  onChange={(e) => setDirectConnect(e.target.value)}
                />
                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-sky-400">
                  <ShieldCheck className="w-3.5 h-3.5" /> Ed25519 Ticket
                </span>
              </div>
            </div>

            {/* Right Latest News Column */}
            <div className="col-span-5 bg-[#071124]/95 border border-blue-900/60 rounded-2xl p-5 flex flex-col overflow-hidden">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-xl font-bold tracking-wide text-white">TIN TỨC & CẬP NHẬT</h3>
                <span className="text-[11px] font-mono text-sky-400/80">WAVE NEWS</span>
              </div>
              <div className="space-y-3 overflow-y-auto pr-1 flex-1">
                {news.map((post) => (
                  <div key={post.id} className="p-3.5 rounded-xl bg-[#050b18]/90 border border-blue-950/90">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-blue-500/20 text-sky-300">
                        {post.category}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">{post.published_at.slice(0, 10)}</span>
                    </div>
                    <h4 className="font-semibold text-sm mt-1.5 text-white">{post.title}</h4>
                    <p className="text-xs text-slate-400 mt-1">{post.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* Settings Tab */
          <div className="max-w-2xl space-y-5">
            <h2 className="font-display text-2xl font-bold text-white">CÀI ĐẶT WAVE LAUNCHER & GAME CLIENT</h2>
            <div className="bg-[#071124] border border-blue-900/60 rounded-2xl p-5 space-y-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Thư mục cài đặt GTA V</label>
                <div className="flex gap-2">
                  <input
                    className="flex-1 px-3 py-2 rounded-lg bg-[#040914] border border-blue-900/70 text-xs font-mono"
                    value={gtaPath}
                    onChange={(e) => {
                      setGtaPath(e.target.value);
                      localStorage.setItem('wave_gta_path', e.target.value);
                    }}
                    placeholder="C:\Program Files (x86)\Steam\steamapps\common\Grand Theft Auto V"
                  />
                  <button
                    onClick={async () => {
                      if (!isTauriEnv()) return;
                      const found = await invoke<string | null>('detect_gta_path');
                      if (found) {
                        setGtaPath(found);
                        localStorage.setItem('wave_gta_path', found);
                        setStatusMsg(`Tìm thấy GTA V: ${found}`);
                      } else {
                        setStatusMsg('Không tự động tìm thấy thư mục GTA V');
                      }
                    }}
                    className="px-3 py-2 rounded-lg bg-blue-600/25 hover:bg-blue-600/40 border border-blue-500/40 text-sky-200 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <FolderSearch className="w-4 h-4" /> Tự dò GTA V
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Đường dẫn Custom Client (.exe — để trống sẽ tự kết nối bằng FiveM cài sẵn)
                </label>
                <input
                  className="w-full px-3 py-2 rounded-lg bg-[#040914] border border-blue-900/70 text-xs font-mono"
                  placeholder="Để trống = dùng FiveM tự động (fivem://connect/...)"
                  value={clientExePath}
                  onChange={(e) => {
                    setClientExePath(e.target.value);
                    localStorage.setItem('wave_client_exe', e.target.value);
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Kênh cập nhật</label>
                  <select
                    className="w-full px-3 py-2 rounded-lg bg-[#040914] border border-blue-900/70 text-xs"
                    value={channel}
                    onChange={(e) => {
                      setChannel(e.target.value);
                      localStorage.setItem('wave_channel', e.target.value);
                    }}
                  >
                    <option value="stable">Stable (Ổn định)</option>
                    <option value="beta">Beta / Thử nghiệm</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">Hardware Fingerprint (HWID)</label>
                  <input
                    readOnly
                    className="w-full px-3 py-2 rounded-lg bg-[#040914]/60 border border-blue-950 text-xs font-mono text-slate-400"
                    value={hwid}
                  />
                </div>
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  onClick={async () => {
                    if (isTauriEnv()) {
                      const msg = await invoke<string>('clear_cache');
                      setStatusMsg(msg);
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Xóa Cache Client
                </button>
                <button
                  onClick={() => checkLauncherUpdate(false)}
                  className="px-4 py-2 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-sky-200 text-xs font-semibold flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Kiểm tra cập nhật Launcher
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Status Strip */}
      <footer className="h-9 px-4 border-t border-blue-950/90 bg-[#070f20]/95 flex items-center justify-between text-[11px] font-mono text-slate-400">
        <div className="flex items-center gap-4">
          <span className="text-sky-300">Wave Launcher v{BRANDING.launcherVersion}</span>
          <span>Client v{BRANDING.clientVersion}</span>
          <span className="inline-flex items-center gap-1 text-emerald-400">
            <CheckCircle2 className="w-3 h-3" /> {statusMsg}
          </span>
        </div>
        <button
          onClick={() => checkLauncherUpdate(false)}
          className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
        >
          <RefreshCw className="w-3 h-3" /> Check Updates
        </button>
      </footer>
    </div>
  );
}
