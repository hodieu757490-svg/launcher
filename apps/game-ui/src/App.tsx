import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Film,
  Gamepad2,
  Globe,
  KeyRound,
  LogOut,
  Newspaper,
  Play,
  Power,
  RefreshCw,
  Server as ServerIcon,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
  Wifi,
} from 'lucide-react';
import {
  AuthResponse,
  DEFAULT_BACKEND_URL,
  fetchMe,
  fetchNews,
  fetchServers,
  issueJoinTicket,
  NewsPost,
  ServerInfo,
  UserProfile,
} from './lib/api';
import {
  acknowledgeBackfill,
  cancelWaveConnection,
  ConnectCardPayload,
  ConnectFailedPayload,
  ConnectStatusPayload,
  connectToWaveServer,
  exitWaveClient,
  initWaveNativeBridge,
  launchReplayEditor,
  launchStoryMode,
  openExternalUrl,
  syncPlayerNickname,
  WarningMessagePayload,
} from './lib/cfx';
import { ConnectionModalState, ConnectionOverlay } from './components/ConnectionOverlay';
import { DiscordAuthGate } from './components/DiscordAuthGate';
import { DiscordIcon, OceanWaveDecor, WaveEmblem } from './components/Icons';

const STORAGE_TOKEN = 'wave_client_jwt';
const STORAGE_BACKEND = 'wave_client_backend_url';
const STORAGE_NICK = 'wave_client_nickname';

type ActiveTab = 'play' | 'settings';

export function App() {
  const [backendUrl, setBackendUrl] = useState<string>(
    () => localStorage.getItem(STORAGE_BACKEND) || DEFAULT_BACKEND_URL
  );
  const [backendDraft, setBackendDraft] = useState<string>(
    () => localStorage.getItem(STORAGE_BACKEND) || DEFAULT_BACKEND_URL
  );
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(STORAGE_TOKEN));
  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootstrapping, setBootstrapping] = useState<boolean>(Boolean(localStorage.getItem(STORAGE_TOKEN)));

  const [tab, setTab] = useState<ActiveTab>('play');
  const [servers, setServers] = useState<ServerInfo[]>([]);
  const [news, setNews] = useState<NewsPost[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [checkingRole, setCheckingRole] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [directAddress, setDirectAddress] = useState('');
  const [nickname, setNickname] = useState<string>(() => localStorage.getItem(STORAGE_NICK) || '');
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [connModal, setConnModal] = useState<ConnectionModalState>({
    phase: 'idle',
    serverName: 'WAVE ROLEPLAY',
    message: '',
    count: 0,
    total: 0,
    cancelable: true,
  });

  const primaryServer = useMemo(() => servers[0] ?? null, [servers]);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  // 1. Initialize CitizenFX Native Bridge immediately so WaveClient displays fullscreen UI
  useEffect(() => {
    initWaveNativeBridge();
  }, []);

  // 2. Listen to CitizenFX NUI connection events (completely replacing default FiveM popups)
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      switch (msg.type) {
        case 'connecting': {
          setConnModal({
            phase: 'connecting',
            serverName: primaryServer?.name || 'WAVE ROLEPLAY',
            message: 'Đang bắt tay với máy chủ WAVE ROLEPLAY...',
            count: 1,
            total: 10,
            cancelable: true,
          });
          break;
        }
        case 'connectStatus': {
          const data = (msg.data || msg) as ConnectStatusPayload;
          setConnModal((prev) => ({
            ...prev,
            phase: 'connecting',
            message: data.message || prev.message || 'Đang tải tài nguyên thành phố...',
            count: typeof data.count === 'number' ? data.count : prev.count,
            total: typeof data.total === 'number' ? data.total : prev.total,
            cancelable: data.cancelable ?? true,
          }));
          break;
        }
        case 'backfillServerInfo': {
          acknowledgeBackfill();
          break;
        }
        case 'connectFailed': {
          const data = (msg.data || msg) as ConnectFailedPayload;
          const failMsg =
            (typeof msg.message === 'string' && msg.message) ||
            data.message ||
            'Kết nối tới máy chủ WAVE ROLEPLAY bị từ chối.';
          setLaunching(false);
          setConnModal({
            phase: 'failed',
            serverName: primaryServer?.name || 'WAVE ROLEPLAY',
            message: failMsg,
            count: 0,
            total: 0,
            cancelable: false,
          });
          break;
        }
        case 'connectCard': {
          const data = (msg.data || msg) as ConnectCardPayload;
          let text = 'Máy chủ đang yêu cầu xác nhận thông tin kết nối.';
          try {
            if (data.data?.card) {
              const parsed = JSON.parse(data.data.card);
              const lines = (parsed.body || [])
                .map((b: { text?: string }) => b.text)
                .filter(Boolean);
              if (lines.length > 0) text = lines.join('\n');
            }
          } catch {
            // fallback text
          }
          setConnModal({
            phase: 'card',
            serverName: primaryServer?.name || 'WAVE ROLEPLAY',
            message: text,
            cardText: text,
            count: 0,
            total: 0,
            cancelable: true,
          });
          break;
        }
        case 'setWarningMessage': {
          const data = (msg.data || msg) as WarningMessagePayload;
          if (data.message) {
            setConnModal({
              phase: 'warning',
              serverName: 'WAVE ROLEPLAY',
              message: data.message,
              count: 0,
              total: 0,
              cancelable: false,
            });
          }
          break;
        }
        default:
          break;
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [primaryServer?.name]);

  // 3. Validate persisted JWT session on startup
  useEffect(() => {
    if (!token) {
      setBootstrapping(false);
      return;
    }
    let active = true;
    fetchMe(backendUrl, token)
      .then((profile) => {
        if (!active) return;
        setUser(profile);
        const preferredName =
          localStorage.getItem(STORAGE_NICK) || profile.discord_username || profile.username;
        setNickname(preferredName);
        syncPlayerNickname(preferredName);
      })
      .catch(() => {
        if (!active) return;
        localStorage.removeItem(STORAGE_TOKEN);
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setBootstrapping(false);
      });

    return () => {
      active = false;
    };
  }, [backendUrl, token]);

  // 4. Fetch live server status & news periodically
  const refreshDashboard = useCallback(async () => {
    setLoadingData(true);
    try {
      const [srvList, newsList] = await Promise.all([
        fetchServers(backendUrl),
        fetchNews(backendUrl),
      ]);
      setServers(srvList);
      setNews(newsList);
    } catch {
      // Backend might be restarting temporarily
    } finally {
      setLoadingData(false);
    }
  }, [backendUrl]);

  useEffect(() => {
    if (!user) return;
    refreshDashboard();
    const timer = window.setInterval(refreshDashboard, 10000);
    return () => window.clearInterval(timer);
  }, [user, refreshDashboard]);

  const handleAuthenticated = (auth: AuthResponse) => {
    localStorage.setItem(STORAGE_TOKEN, auth.token);
    setToken(auth.token);
    setUser(auth.user);
    const displayName = auth.user.discord_username || auth.user.username;
    if (!localStorage.getItem(STORAGE_NICK)) {
      localStorage.setItem(STORAGE_NICK, displayName);
      setNickname(displayName);
    }
    syncPlayerNickname(localStorage.getItem(STORAGE_NICK) || displayName);
    showToast('ok', `Đã xác minh Discord: ${displayName}`);
  };

  const handleLogout = () => {
    localStorage.removeItem(STORAGE_TOKEN);
    setToken(null);
    setUser(null);
  };

  const handleRefreshRole = async () => {
    if (!token) return;
    setCheckingRole(true);
    try {
      const updated = await fetchMe(backendUrl, token);
      setUser(updated);
      showToast(
        updated.whitelist_status === 'approved' || updated.whitelist_status === 'role_not_configured'
          ? 'ok'
          : 'err',
        updated.whitelist_status === 'approved' || updated.whitelist_status === 'role_not_configured'
          ? 'Đã đồng bộ Role Whitelist — sẵn sàng vào thành phố!'
          : 'Tài khoản Discord chưa có Role Whitelist trong máy chủ WAVE ROLEPLAY.'
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Không thể kiểm tra Role');
    } finally {
      setCheckingRole(false);
    }
  };

  const handlePlayNow = async () => {
    if (!token || !user) return;
    setLaunching(true);
    try {
      const targetSlug = primaryServer?.slug || 'main-rp';
      const hwid = `wave-client-${user.discord_id || user.id}`;
      const ticketRes = await issueJoinTicket(backendUrl, token, targetSlug, hwid);

      const finalNick = nickname.trim() || user.discord_username || user.username;
      syncPlayerNickname(finalNick);

      const connectAddr = directAddress.trim() || ticketRes.connect_address || '127.0.0.1:30120';
      setConnModal({
        phase: 'connecting',
        serverName: ticketRes.server_name || 'WAVE ROLEPLAY',
        message: `Đã cấp vé Ed25519 hợp lệ — đang kết nối tới ${connectAddr}...`,
        count: 2,
        total: 10,
        cancelable: true,
      });

      connectToWaveServer(connectAddr);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể xin vé vào game';
      setConnModal({
        phase: 'failed',
        serverName: primaryServer?.name || 'WAVE ROLEPLAY',
        message,
        count: 0,
        total: 0,
        cancelable: false,
      });
    } finally {
      setLaunching(false);
    }
  };

  const handleSaveSettings = () => {
    const cleanUrl = backendDraft.trim().replace(/\/$/, '') || DEFAULT_BACKEND_URL;
    localStorage.setItem(STORAGE_BACKEND, cleanUrl);
    setBackendUrl(cleanUrl);
    const cleanNick = nickname.trim();
    if (cleanNick) {
      localStorage.setItem(STORAGE_NICK, cleanNick);
      syncPlayerNickname(cleanNick);
    }
    showToast('ok', 'Đã lưu cài đặt WAVE ROLEPLAY!');
  };

  if (bootstrapping) {
    return (
      <div className="w-full h-full wave-backdrop flex flex-col items-center justify-center gap-4">
        <WaveEmblem className="w-16 h-16" />
        <p className="font-mono text-xs uppercase tracking-[0.25em] text-sky-300">
          ĐANG KHỞI TẠO WAVE ROLEPLAY CLIENT...
        </p>
      </div>
    );
  }

  if (!user) {
    return <DiscordAuthGate backendUrl={backendUrl} onAuthenticated={handleAuthenticated} />;
  }

  const roleReady =
    user.whitelist_status === 'approved' || user.whitelist_status === 'role_not_configured';
  const serverOnline = (primaryServer?.status || 'online') === 'online';
  const displayName = user.discord_username || user.username;

  return (
    <div className="relative w-full h-full wave-backdrop flex flex-col overflow-hidden">
      <div className="wave-grid pointer-events-none absolute inset-0" />
      <OceanWaveDecor />

      {/* Top Navigation Bar */}
      <header className="relative z-20 flex items-center justify-between gap-4 px-7 py-4 border-b border-sky-400/15 bg-[#040812]/70 backdrop-blur-xl">
        {/* Brand */}
        <div className="flex items-center gap-3.5">
          <WaveEmblem className="w-11 h-11" />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-xl tracking-wider text-white">
                WAVE ROLEPLAY
              </span>
              <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/30 text-[10px] font-mono uppercase tracking-widest text-sky-300">
                OFFICIAL
              </span>
            </div>
            <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-slate-400">
              CUSTOM GTA V RP CLIENT • NO FIVEM REQUIRED
            </p>
          </div>
        </div>

        {/* Center Tabs */}
        <nav className="flex items-center gap-1.5 p-1 rounded-2xl bg-[#071124]/90 border border-sky-400/15">
          <button
            type="button"
            onClick={() => setTab('play')}
            className={`px-5 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400 ${
              tab === 'play'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35 shadow-glow'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Gamepad2 className="w-4 h-4" />
            Thành phố
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`px-5 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400 ${
              tab === 'settings'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35 shadow-glow'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Settings className="w-4 h-4" />
            Cài đặt
          </button>
        </nav>

        {/* Right Profile & Exit */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-3 pl-2.5 pr-3 py-1.5 rounded-2xl bg-[#071124]/90 border border-sky-400/20">
            {user.discord_avatar ? (
              <img
                src={user.discord_avatar}
                alt={displayName}
                className="w-9 h-9 rounded-xl object-cover ring-1 ring-sky-400/50"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-sky-500/20 flex items-center justify-center text-sky-300">
                <DiscordIcon className="w-5 h-5" />
              </div>
            )}
            <div className="leading-tight pr-1">
              <p className="text-sm font-semibold text-white max-w-[140px] truncate">
                {displayName}
              </p>
              <p
                className={`text-[10px] font-mono uppercase tracking-wider flex items-center gap-1 ${
                  roleReady ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    roleReady ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                {roleReady ? 'DISCORD OK' : 'CHƯA CÓ ROLE'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Đổi tài khoản Discord"
              aria-label="Đổi tài khoản Discord"
              className="p-2 rounded-xl text-slate-400 hover:text-sky-200 hover:bg-sky-500/15 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={exitWaveClient}
            title="Thoát Game"
            className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20 hover:border-rose-400/50 text-xs font-semibold uppercase tracking-wider transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-rose-400"
          >
            <Power className="w-4 h-4" />
            Thoát
          </button>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-20 right-7 z-40 animate-enter">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border backdrop-blur-xl text-sm font-medium shadow-panel ${
              toast.kind === 'ok'
                ? 'bg-emerald-950/90 border-emerald-400/40 text-emerald-200'
                : 'bg-rose-950/90 border-rose-400/40 text-rose-200'
            }`}
          >
            {toast.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      {/* Main Content Workspace */}
      <main className="relative z-10 flex-1 min-h-0 px-7 py-6 overflow-hidden">
        {tab === 'play' ? (
          <div className="h-full max-w-[1440px] mx-auto grid grid-cols-12 gap-6">
            {/* Left Primary Column — Server Showcase Hero */}
            <section className="col-span-12 lg:col-span-8 flex flex-col gap-5 min-h-0 animate-enter">
              <div className="wave-glass relative flex-1 rounded-3xl p-8 flex flex-col justify-between overflow-hidden">
                {/* Ambient corner accent */}
                <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-sky-500/15 blur-3xl" />

                {/* Top Server Telemetry */}
                <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-mono font-semibold uppercase tracking-widest border ${
                        serverOnline
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                          : 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          serverOnline ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                        }`}
                      />
                      {serverOnline ? 'ONLINE' : 'OFFLINE'}
                    </span>

                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sky-500/10 border border-sky-400/20 text-xs font-mono text-sky-300">
                      <KeyRound className="w-3.5 h-3.5" />
                      ED25519 TICKET
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#040a18]/85 border border-sky-400/20 font-mono text-sm">
                    <Users className="w-4 h-4 text-sky-400" />
                    <span className="text-white font-semibold">
                      {primaryServer?.current_players ?? 0}
                    </span>
                    <span className="text-slate-500">/</span>
                    <span className="text-slate-300">{primaryServer?.max_players ?? 128}</span>
                    <span className="text-xs text-slate-400 ml-1">NGƯỜI CHƠI</span>
                  </div>
                </div>

                {/* Center Hero Headline */}
                <div className="relative z-10 my-auto py-5">
                  <p className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.26em] text-sky-400 mb-2.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    OFFICIAL GTA V ROLEPLAY SERVER
                  </p>
                  <h1 className="font-display text-4xl xl:text-6xl tracking-wide text-white leading-none">
                    {primaryServer?.name || 'WAVE ROLEPLAY'}
                  </h1>
                  <p className="mt-3.5 text-base text-slate-300 max-w-2xl leading-relaxed">
                    {primaryServer?.description ||
                      'Thành phố nhập vai chuẩn thế hệ mới — vận hành trực tiếp trên WaveClient Custom & Wave Rust/WASM Runtime.'}
                  </p>

                  <div className="mt-5 flex flex-wrap gap-2">
                    {(primaryServer?.tags?.length
                      ? primaryServer.tags
                      : ['Roleplay', 'Qbox', 'Vietnam', 'Custom Client']
                    ).map((tag) => (
                      <span
                        key={tag}
                        className="px-3 py-1 rounded-lg bg-sky-500/10 border border-sky-400/20 text-xs font-mono text-sky-200"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Whitelist Status + Play Action */}
                <div className="relative z-10 space-y-4">
                  <div
                    className={`flex items-center justify-between gap-4 px-4 py-3.5 rounded-2xl border ${
                      roleReady
                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                        : 'bg-amber-500/10 border-amber-400/35 text-amber-200'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {roleReady ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertCircle className="w-5 h-5 text-amber-400 shrink-0" />
                      )}
                      <p className="text-sm font-medium truncate">
                        {roleReady
                          ? `Tài khoản Discord (${displayName}) đã sẵn sàng vào thành phố WAVE ROLEPLAY`
                          : user.whitelist_status === 'not_in_guild'
                            ? 'Bạn chưa tham gia máy chủ Discord WAVE ROLEPLAY để nhận Role Whitelist.'
                            : 'Tài khoản Discord của bạn chưa có Role Whitelist trong máy chủ WAVE ROLEPLAY.'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleRefreshRole}
                      disabled={checkingRole}
                      className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-sky-200 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${checkingRole ? 'animate-spin' : ''}`}
                      />
                      Check Role
                    </button>
                  </div>

                  {/* Primary CTA Row */}
                  <div className="flex flex-col sm:flex-row items-stretch gap-3.5">
                    <button
                      type="button"
                      disabled={launching || !roleReady}
                      onClick={handlePlayNow}
                      className="wave-cta flex-1 py-4 px-8 rounded-2xl font-display text-lg tracking-[0.12em] text-white flex items-center justify-center gap-3 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-sky-300"
                    >
                      <Play className="w-5 h-5 fill-current" />
                      {launching ? 'ĐANG CẤP VÉ & KẾT NỐI...' : 'VÀO THÀNH PHỐ NGAY'}
                    </button>

                    <button
                      type="button"
                      onClick={() => openExternalUrl('https://discord.com/app')}
                      className="px-5 py-4 rounded-2xl border border-sky-400/25 bg-[#071124]/85 hover:bg-sky-500/15 hover:border-sky-400/45 text-sm font-semibold text-sky-200 flex items-center justify-center gap-2.5 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400"
                    >
                      <DiscordIcon className="w-5 h-5 text-sky-400" />
                      Discord Cộng Đồng
                    </button>
                  </div>
                </div>
              </div>

              {/* Bottom Feature & Direct Connect Bar */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-7 wave-glass-subtle rounded-2xl px-4 py-3 flex items-center gap-3">
                  <Globe className="w-4 h-4 text-sky-400 shrink-0" />
                  <input
                    type="text"
                    value={directAddress}
                    onChange={(e) => setDirectAddress(e.target.value)}
                    placeholder={`Direct Connect (mặc định: ${primaryServer ? `${primaryServer.host}:${primaryServer.port}` : '127.0.0.1:30120'})`}
                    className="flex-1 bg-transparent text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none"
                  />
                  <span className="shrink-0 px-2.5 py-1 rounded-lg bg-sky-500/12 border border-sky-400/20 text-[10px] font-mono text-sky-300">
                    WAVE PROTOCOL
                  </span>
                </div>

                <div className="md:col-span-5 wave-glass-subtle rounded-2xl px-4 py-3 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 text-slate-300">
                    <Cpu className="w-4 h-4 text-sky-400" />
                    <span className="font-mono">Rust / WASM Runtime</span>
                  </div>
                  <span className="flex items-center gap-1.5 text-emerald-400 font-mono">
                    <Wifi className="w-3.5 h-3.5" />
                    READY
                  </span>
                </div>
              </div>
            </section>

            {/* Right Column — WAVE NEWS Feed */}
            <aside className="col-span-12 lg:col-span-4 wave-glass rounded-3xl p-6 flex flex-col min-h-0 animate-enter">
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-sky-400/15">
                <div className="flex items-center gap-2.5">
                  <Newspaper className="w-5 h-5 text-sky-400" />
                  <h2 className="font-display text-lg tracking-wider text-white">
                    TIN TỨC & CẬP NHẬT
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={refreshDashboard}
                  title="Tải lại tin tức"
                  className="p-2 rounded-xl text-sky-300 hover:bg-sky-500/15 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto wave-scroll space-y-3.5 pr-1">
                {news.length === 0 ? (
                  <div className="rounded-2xl bg-[#040a18]/75 border border-sky-400/15 p-5 text-center text-sm text-slate-400">
                    Chưa có bản tin nào từ hệ thống WAVE ROLEPLAY.
                  </div>
                ) : (
                  news.map((item) => (
                    <article
                      key={item.id}
                      className="rounded-2xl bg-[#040a18]/80 border border-sky-400/15 hover:border-sky-400/35 p-4 transition"
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="px-2.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/25 text-[10px] font-mono uppercase tracking-wider text-sky-300">
                          {item.category || 'ANNOUNCEMENT'}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">
                          {item.published_at?.slice(0, 10)}
                        </span>
                      </div>
                      <h3 className="font-semibold text-white text-sm leading-snug">
                        {item.title}
                      </h3>
                      <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                        {item.summary}
                      </p>
                    </article>
                  ))
                )}
              </div>

              {/* Compact Security Guarantee Card */}
              <div className="mt-4 pt-4 border-t border-sky-400/15 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/25 flex items-center justify-center text-sky-400 shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="text-xs leading-snug">
                  <p className="font-semibold text-slate-200">Xác thực độc lập WAVE ROLEPLAY</p>
                  <p className="text-slate-400">
                    Mỗi lượt vào game dùng vé Ed25519 dùng 1 lần gắn với Discord ID.
                  </p>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          /* Settings Tab */
          <div className="h-full max-w-4xl mx-auto overflow-y-auto wave-scroll pr-2 animate-enter">
            <div className="wave-glass rounded-3xl p-8 space-y-6">
              <div>
                <h2 className="font-display text-2xl tracking-wide text-white">
                  CÀI ĐẶT WAVE ROLEPLAY CLIENT
                </h2>
                <p className="text-sm text-slate-400 mt-1">
                  Tùy chỉnh tên hiển thị trong thành phố, máy chủ Backend và công cụ GTA V.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <label className="block space-y-2">
                  <span className="text-xs font-mono uppercase tracking-wider text-sky-300">
                    Tên hiển thị trong game (Nickname)
                  </span>
                  <input
                    type="text"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Nhập tên nhân vật / nickname"
                    className="w-full px-4 py-3 rounded-xl bg-[#040a18]/90 border border-sky-400/25 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </label>

                <label className="block space-y-2">
                  <span className="text-xs font-mono uppercase tracking-wider text-sky-300">
                    Địa chỉ Backend API
                  </span>
                  <input
                    type="text"
                    value={backendDraft}
                    onChange={(e) => setBackendDraft(e.target.value)}
                    placeholder="http://127.0.0.1:8080"
                    className="w-full px-4 py-3 rounded-xl bg-[#040a18]/90 border border-sky-400/25 text-sm font-mono text-white focus:outline-none focus:ring-2 focus:ring-sky-400"
                  />
                </label>
              </div>

              <div className="rounded-2xl bg-[#040a18]/80 border border-sky-400/15 p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <ServerIcon className="w-5 h-5 text-sky-400" />
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Discord đã liên kết: {displayName}
                    </p>
                    <p className="text-xs font-mono text-slate-400">
                      Discord ID: {user.discord_id || 'N/A'} • Whitelist: {user.whitelist_status}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleRefreshRole}
                    className="px-3.5 py-2 rounded-xl border border-sky-400/25 bg-sky-500/10 hover:bg-sky-500/20 text-xs font-semibold text-sky-200 cursor-pointer"
                  >
                    Kiểm tra lại Role
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="px-3.5 py-2 rounded-xl border border-slate-700 bg-slate-900 hover:border-rose-500/40 text-xs font-semibold text-slate-300 hover:text-rose-300 cursor-pointer"
                  >
                    Đổi Discord
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-sky-400/15">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={launchStoryMode}
                    className="px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900/80 hover:border-sky-400/40 text-xs font-semibold text-slate-200 flex items-center gap-2 transition cursor-pointer"
                  >
                    <Gamepad2 className="w-4 h-4 text-sky-400" />
                    Story Mode
                  </button>
                  <button
                    type="button"
                    onClick={launchReplayEditor}
                    className="px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900/80 hover:border-sky-400/40 text-xs font-semibold text-slate-200 flex items-center gap-2 transition cursor-pointer"
                  >
                    <Film className="w-4 h-4 text-sky-400" />
                    Replay Editor
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSaveSettings}
                  className="wave-cta px-6 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-300"
                >
                  Lưu cài đặt
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Status Strip */}
      <footer className="relative z-20 px-7 py-3 border-t border-sky-400/15 bg-[#040812]/80 backdrop-blur-md flex items-center justify-between text-[11px] font-mono text-slate-400">
        <div className="flex items-center gap-4">
          <span className="text-sky-400 font-semibold">WAVE ROLEPLAY CLIENT v1.0</span>
          <span>•</span>
          <span>
            MÁY CHỦ:{' '}
            {primaryServer ? `${primaryServer.host}:${primaryServer.port}` : '127.0.0.1:30120'}
          </span>
        </div>
        <div>OFFICIAL WAVE ROLEPLAY BUILD</div>
      </footer>

      {/* Connection / Deferral / Error Modal */}
      <ConnectionOverlay
        state={connModal}
        onCancel={() => {
          cancelWaveConnection();
          setConnModal((prev) => ({ ...prev, phase: 'idle' }));
        }}
        onClose={() => setConnModal((prev) => ({ ...prev, phase: 'idle' }))}
        onRetry={() => {
          setConnModal((prev) => ({ ...prev, phase: 'idle' }));
          handlePlayNow();
        }}
      />
    </div>
  );
}

export default App;
