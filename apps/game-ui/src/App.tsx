import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Film,
  Gamepad2,
  LogOut,
  Newspaper,
  Play,
  Power,
  RefreshCw,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  AuthResponse,
  DEFAULT_BACKEND_URL,
  DetectedDiscordAccount,
  detectLocalDiscord,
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
  requestPendingWarning,
  syncPlayerNickname,
  WarningMessagePayload,
} from './lib/cfx';
import { BlueDotField } from './components/BlueDotField';
import { ConnectionModalState, ConnectionOverlay } from './components/ConnectionOverlay';
import { DiscordAuthGate } from './components/DiscordAuthGate';
import { DiscordIcon, WaveEmblem } from './components/Icons';

const STORAGE_TOKEN = 'wave_client_jwt';
const STORAGE_NICK = 'wave_client_nickname';

type ActiveTab = 'play' | 'settings';

export function App() {
  const backendUrl = DEFAULT_BACKEND_URL;
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(STORAGE_TOKEN));
  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootstrapping, setBootstrapping] = useState<boolean>(
    Boolean(localStorage.getItem(STORAGE_TOKEN))
  );

  const [tab, setTab] = useState<ActiveTab>('play');
  const [servers, setServers] = useState<ServerInfo[]>([]);
  const [news, setNews] = useState<NewsPost[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [checkingRole, setCheckingRole] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [discordLive, setDiscordLive] = useState<'checking' | 'ok' | 'missing' | 'mismatch'>('checking');
  const [detectedDiscord, setDetectedDiscord] = useState<DetectedDiscordAccount | null>(null);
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
    }, 4200);
  }, []);

  // 1. Initialize CitizenFX Native Bridge + poll `loadWarning` so in-game kicks, bans, timeouts & crashes always surface immediately
  useEffect(() => {
    initWaveNativeBridge();

    const flushWarning = () => requestPendingWarning();
    window.addEventListener('focus', flushWarning);
    document.addEventListener('visibilitychange', flushWarning);
    const warnTimer = window.setInterval(flushWarning, 1500);

    return () => {
      window.removeEventListener('focus', flushWarning);
      document.removeEventListener('visibilitychange', flushWarning);
      window.clearInterval(warnTimer);
    };
  }, []);

  // 2. Listen to CitizenFX NUI connection events
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      switch (msg.type) {
        case 'backfillServerInfo': {
          acknowledgeBackfill();
          break;
        }
        case 'connecting': {
          setConnModal({
            phase: 'connecting',
            serverName: primaryServer?.name || 'WAVE ROLEPLAY',
            message: 'Đang kết nối tới máy chủ WAVE ROLEPLAY...',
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
          const warnMsg =
            (typeof msg.message === 'string' && msg.message) || data.message || '';
          if (warnMsg) {
            setLaunching(false);
            setConnModal({
              phase: 'warning',
              serverName: primaryServer?.name || 'WAVE ROLEPLAY',
              message: warnMsg,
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

  // 4. Live Discord Desktop check (mandatory while using WaveClient.exe)
  const checkDiscordAppLive = useCallback(async (): Promise<'ok' | 'missing' | 'mismatch'> => {
    if (!user) return 'missing';
    try {
      const detected = await detectLocalDiscord(backendUrl);
      setDetectedDiscord(detected);
      if (!detected) {
        setDiscordLive('missing');
        return 'missing';
      }
      if (user.discord_id && detected.id !== user.discord_id) {
        setDiscordLive('mismatch');
        return 'mismatch';
      }
      setDiscordLive('ok');
      return 'ok';
    } catch {
      setDetectedDiscord(null);
      setDiscordLive('missing');
      return 'missing';
    }
  }, [backendUrl, user]);

  useEffect(() => {
    if (!user) return;
    checkDiscordAppLive();
    const timer = window.setInterval(checkDiscordAppLive, 5000);
    return () => window.clearInterval(timer);
  }, [user, checkDiscordAppLive]);

  // 5. Poll live server status & news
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
      // ignore temporary outage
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
          ? 'Tài khoản đã đồng bộ Role Whitelist — sẵn sàng vào thành phố!'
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
    setConnModal({
      phase: 'connecting',
      serverName: primaryServer?.name || 'WAVE ROLEPLAY',
      message: 'Đang kiểm tra ứng dụng Discord & xác thực vé vào thành phố...',
      count: 1,
      total: 10,
      cancelable: true,
    });
    try {
      // Mandatory live Discord Desktop verification right before issuing Join Ticket
      const liveStatus = await checkDiscordAppLive();
      if (liveStatus === 'missing') {
        setConnModal({
          phase: 'warning',
          serverName: primaryServer?.name || 'WAVE ROLEPLAY',
          message:
            'Không phát hiện ứng dụng Discord đang mở trên máy tính!\nVui lòng mở phần mềm Discord rồi bấm "Quét lại" trước khi vào thành phố WAVE ROLEPLAY.',
          count: 0,
          total: 0,
          cancelable: false,
        });
        return;
      }
      if (liveStatus === 'mismatch') {
        setConnModal({
          phase: 'warning',
          serverName: primaryServer?.name || 'WAVE ROLEPLAY',
          message:
            'Tài khoản Discord đang mở trên máy không khớp với tài khoản đã xác minh trong Client!\nVui lòng chuyển về đúng tài khoản Discord hoặc bấm "Đổi Discord" để xác minh lại.',
          count: 0,
          total: 0,
          cancelable: false,
        });
        return;
      }

      const targetSlug = primaryServer?.slug || 'main-rp';
      const hwid = `wave-client-${user.discord_id || user.id}`;
      const ticketRes = await issueJoinTicket(backendUrl, token, targetSlug, hwid);

      const finalNick = nickname.trim() || user.discord_username || user.username;
      syncPlayerNickname(finalNick);

      const connectAddr = ticketRes.connect_address || '127.0.0.1:30120';
      setConnModal({
        phase: 'connecting',
        serverName: ticketRes.server_name || 'WAVE ROLEPLAY',
        message: 'Đã xác thực tài khoản — đang kết nối vào thành phố WAVE ROLEPLAY...',
        count: 2,
        total: 10,
        cancelable: true,
      });

      connectToWaveServer(connectAddr);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể kết nối vào thành phố';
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

  const handleSaveNickname = () => {
    const cleanNick = nickname.trim();
    if (!cleanNick) {
      showToast('err', 'Vui lòng nhập tên hiển thị hợp lệ.');
      return;
    }
    localStorage.setItem(STORAGE_NICK, cleanNick);
    syncPlayerNickname(cleanNick);
    showToast('ok', `Đã lưu tên hiển thị: ${cleanNick}`);
  };

  if (bootstrapping) {
    return (
      <div className="relative w-full h-full smoke-backdrop flex flex-col items-center justify-center gap-4 overflow-hidden">
        <BlueDotField />
        <WaveEmblem className="relative z-10 w-16 h-16" />
        <p className="relative z-10 font-mono text-xs uppercase tracking-[0.28em] text-cobalt-400">
          ĐANG KHỞI TẠO WAVE ROLEPLAY...
        </p>
      </div>
    );
  }

  if (!user) {
    return <DiscordAuthGate backendUrl={backendUrl} onAuthenticated={handleAuthenticated} />;
  }

  const roleReady =
    user.whitelist_status === 'approved' || user.whitelist_status === 'role_not_configured';
  const discordRunningOk = discordLive === 'ok';
  const canJoinServer = roleReady && discordRunningOk;
  const serverOnline = (primaryServer?.status || 'online') === 'online';
  const displayName = user.discord_username || user.username;

  return (
    <div className="relative w-full h-full smoke-backdrop flex flex-col overflow-hidden">
      <BlueDotField />

      {/* Top Navigation Bar — Sharp Architectural Header (safe top offset below FPS telemetry bar) */}
      <header className="relative z-20 smoke-bar flex items-center justify-between gap-4 px-8 pt-6 pb-2 min-h-[82px] border-b">
        {/* Brand Block */}
        <div className="flex items-center gap-3.5">
          <WaveEmblem className="w-10 h-10" />
          <div className="border-l-2 border-cobalt-700 pl-3.5">
            <div className="flex items-center gap-2.5">
              <span className="font-display text-lg tracking-[0.12em] text-white leading-none">
                WAVE ROLEPLAY
              </span>
              <span className="px-2 py-0.5 bg-cobalt-700/25 border border-cobalt-600/50 text-[10px] font-mono uppercase tracking-[0.18em] text-cobalt-400">
                OFFICIAL
              </span>
            </div>
            <p className="mt-1 text-[10px] font-mono uppercase tracking-[0.24em] text-slate-400">
              GTA V ROLEPLAY CLIENT
            </p>
          </div>
        </div>

        {/* Center Sharp Underline Tabs */}
        <nav className="flex items-stretch h-full">
          <button
            type="button"
            onClick={() => setTab('play')}
            className={`px-6 h-full text-xs font-semibold uppercase tracking-[0.18em] flex items-center gap-2 border-b-2 transition cursor-pointer focus:outline-none ${
              tab === 'play'
                ? 'border-cobalt-600 text-white bg-cobalt-700/15'
                : 'border-transparent text-slate-400 hover:text-slate-100 hover:bg-white/[0.03]'
            }`}
          >
            <Gamepad2 className="w-4 h-4 text-cobalt-400" />
            Thành phố
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`px-6 h-full text-xs font-semibold uppercase tracking-[0.18em] flex items-center gap-2 border-b-2 transition cursor-pointer focus:outline-none ${
              tab === 'settings'
                ? 'border-cobalt-600 text-white bg-cobalt-700/15'
                : 'border-transparent text-slate-400 hover:text-slate-100 hover:bg-white/[0.03]'
            }`}
          >
            <Settings className="w-4 h-4 text-cobalt-400" />
            Cài đặt
          </button>
        </nav>

        {/* Right Discord Identity + Exit */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-3 pl-2 pr-2.5 py-1.5 smoke-glass-dark">
            {user.discord_avatar ? (
              <img
                src={user.discord_avatar}
                alt={displayName}
                className="w-8 h-8 object-cover border border-cobalt-600/50"
              />
            ) : (
              <div className="w-8 h-8 bg-cobalt-900/50 border border-cobalt-600/40 flex items-center justify-center text-cobalt-400">
                <DiscordIcon className="w-4 h-4" />
              </div>
            )}
            <div className="leading-tight pr-1">
              <p className="text-xs font-semibold text-white max-w-[140px] truncate">
                {displayName}
              </p>
              <p
                className={`text-[10px] font-mono uppercase tracking-wider flex items-center gap-1.5 mt-0.5 ${
                  roleReady ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 ${roleReady ? 'bg-emerald-400' : 'bg-amber-400'}`}
                />
                {roleReady ? 'WHITELIST OK' : 'CHƯA CÓ ROLE'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Đổi tài khoản Discord"
              aria-label="Đổi tài khoản Discord"
              className="p-1.5 border border-transparent text-slate-400 hover:text-white hover:border-cobalt-600/50 hover:bg-cobalt-700/20 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={exitWaveClient}
            title="Thoát Game"
            className="flex items-center gap-2 px-4 py-2.5 border border-rose-500/35 bg-rose-950/30 text-rose-200 hover:bg-rose-900/45 hover:border-rose-400/60 text-xs font-semibold uppercase tracking-widest transition cursor-pointer"
          >
            <Power className="w-3.5 h-3.5" />
            Thoát
          </button>
        </div>
      </header>

      {/* Sharp Toast Notification */}
      {toast && (
        <div className="fixed top-20 right-8 z-40 animate-enter">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 border border-l-2 backdrop-blur-xl text-xs font-medium shadow-panel ${
              toast.kind === 'ok'
                ? 'bg-smoke-900/95 border-white/10 border-l-emerald-500 text-emerald-200'
                : 'bg-smoke-900/95 border-white/10 border-l-rose-500 text-rose-200'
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

      {/* Main Content Grid */}
      <main className="relative z-10 flex-1 min-h-0 px-8 py-7 overflow-hidden">
        {tab === 'play' ? (
          <div className="h-full max-w-[1440px] mx-auto grid grid-cols-12 gap-6">
            {/* Left Primary Column — Server Showcase Command Deck */}
            <section className="col-span-12 lg:col-span-8 smoke-glass tactical-corners border-t-2 border-t-cobalt-700 p-8 flex flex-col justify-between min-h-0 animate-enter">
              {/* Top Telemetry Row */}
              <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-white/10">
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-[11px] font-mono font-semibold uppercase tracking-[0.2em] border ${
                      serverOnline
                        ? 'bg-emerald-950/50 border-emerald-500/45 text-emerald-300'
                        : 'bg-rose-950/50 border-rose-500/45 text-rose-300'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 ${
                        serverOnline ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                      }`}
                    />
                    {serverOnline ? 'ONLINE' : 'OFFLINE'}
                  </span>

                  <span className="px-3 py-1.5 bg-cobalt-950/60 border border-cobalt-600/40 text-[11px] font-mono uppercase tracking-[0.18em] text-cobalt-400">
                    OFFICIAL ROLEPLAY
                  </span>
                </div>

                <div className="flex items-center gap-2.5 px-4 py-1.5 smoke-glass-dark font-mono text-sm">
                  <Users className="w-4 h-4 text-cobalt-400" />
                  <span className="text-white font-semibold">
                    {primaryServer?.current_players ?? 0}
                  </span>
                  <span className="text-slate-500">/</span>
                  <span className="text-slate-300">{primaryServer?.max_players ?? 128}</span>
                  <span className="text-[11px] text-slate-400 ml-1 uppercase tracking-wider">
                    NGƯỜI CHƠI
                  </span>
                </div>
              </div>

              {/* Center Hero Content */}
              <div className="my-auto py-6">
                <div className="flex items-center gap-3 mb-3">
                  <span className="w-8 h-[2px] bg-cobalt-600" />
                  <span className="text-[11px] font-mono uppercase tracking-[0.26em] text-cobalt-400">
                    THÀNH PHỐ NHẬP VAI CHÍNH THỨC
                  </span>
                </div>

                <h1 className="font-display text-5xl xl:text-6xl tracking-[0.06em] text-white leading-none">
                  {primaryServer?.name || 'WAVE ROLEPLAY'}
                </h1>

                <p className="mt-4 text-base text-slate-300 max-w-2xl leading-relaxed">
                  Trải nghiệm thành phố nhập vai thế hệ mới — đăng nhập trực tiếp bằng Discord, đồng bộ nhân vật tức thì và bảo mật tuyệt đối trên WAVE Client.
                </p>

                <div className="mt-5 flex flex-wrap gap-2">
                  {(primaryServer?.tags?.length
                    ? primaryServer.tags
                    : ['Roleplay', 'Qbox', 'Vietnam', 'Voice']
                  ).map((tag) => (
                    <span
                      key={tag}
                      className="px-3 py-1 bg-smoke-900/80 border border-white/10 text-[11px] font-mono uppercase tracking-wider text-slate-300"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>

              {/* Bottom Controls & Highlights */}
              <div className="space-y-4">
                {/* Mandatory Live Discord Desktop Warning Banner */}
                {discordLive !== 'ok' && discordLive !== 'checking' && (
                  <div className="flex items-center justify-between gap-4 px-4 py-3.5 bg-rose-950/45 border border-rose-500/45 border-l-2 border-l-rose-500 text-rose-200 animate-enter">
                    <div className="flex items-center gap-3 min-w-0">
                      <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-display tracking-wider text-rose-300 uppercase">
                          {discordLive === 'missing'
                            ? 'CHƯA MỞ ỨNG DỤNG DISCORD — KHÔNG THỂ VÀO GAME'
                            : 'TÀI KHOẢN DISCORD KHÔNG TRÙNG KHỚP'}
                        </p>
                        <p className="text-xs text-slate-200 mt-0.5 truncate">
                          {discordLive === 'missing'
                            ? 'Vui lòng mở phần mềm Discord trên máy tính rồi bấm Kiểm tra lại.'
                            : `Discord đang mở (@${detectedDiscord?.username || '?'}) khác với tài khoản đã xác nhận (${displayName}).`}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-2">
                      {discordLive === 'mismatch' && (
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="px-3 py-1.5 bg-smoke-900/90 hover:bg-cobalt-700/30 border border-white/15 text-[11px] font-mono uppercase tracking-wider text-slate-100 transition cursor-pointer"
                        >
                          Đổi Discord
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => checkDiscordAppLive()}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600/30 hover:bg-rose-600/50 border border-rose-400/50 text-[11px] font-mono uppercase tracking-wider text-white transition cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Quét lại
                      </button>
                    </div>
                  </div>
                )}

                {/* Whitelist Role Bar */}
                <div
                  className={`flex items-center justify-between gap-4 px-4 py-3.5 border border-l-2 ${
                    roleReady
                      ? 'bg-emerald-950/30 border-emerald-500/25 border-l-emerald-500 text-emerald-200'
                      : 'bg-amber-950/35 border-amber-500/30 border-l-amber-500 text-amber-200'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {roleReady ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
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
                    className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-smoke-900/90 hover:bg-cobalt-700/25 border border-white/15 hover:border-cobalt-500/60 text-[11px] font-mono uppercase tracking-wider text-slate-200 transition cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingRole ? 'animate-spin' : ''}`} />
                    Check Role
                  </button>
                </div>

                {/* Primary Action Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                  <button
                    type="button"
                    disabled={launching || !canJoinServer}
                    onClick={handlePlayNow}
                    className="cobalt-cta sm:col-span-8 py-4 px-8 font-display text-base tracking-[0.16em] text-white flex items-center justify-center gap-3 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-cobalt-400"
                  >
                    <Play className="w-5 h-5 fill-current" />
                    {launching
                      ? 'ĐANG KẾT NỐI VÀO THÀNH PHỐ...'
                      : !discordRunningOk
                        ? 'VUI LÒNG MỞ DISCORD ĐỂ VÀO GAME'
                        : 'VÀO THÀNH PHỐ NGAY'}
                  </button>

                  <button
                    type="button"
                    onClick={() => openExternalUrl('https://discord.com/app')}
                    className="sm:col-span-4 px-5 py-4 border border-white/15 bg-smoke-900/75 hover:bg-cobalt-900/35 hover:border-cobalt-500/60 text-xs font-semibold uppercase tracking-[0.14em] text-slate-100 flex items-center justify-center gap-2.5 transition cursor-pointer"
                  >
                    <DiscordIcon className="w-4 h-4 text-cobalt-400" />
                    Discord Cộng Đồng
                  </button>
                </div>

                {/* Clean 3-Column Feature Strip */}
                <div className="grid grid-cols-3 gap-3 pt-4 border-t border-white/10">
                  <div className="smoke-glass-dark px-3.5 py-2.5 flex items-center gap-2.5">
                    <UserCheck className="w-4 h-4 text-cobalt-400 shrink-0" />
                    <span className="text-xs text-slate-300 truncate">Xác thực Discord 1 chạm</span>
                  </div>
                  <div className="smoke-glass-dark px-3.5 py-2.5 flex items-center gap-2.5">
                    <Database className="w-4 h-4 text-cobalt-400 shrink-0" />
                    <span className="text-xs text-slate-300 truncate">Đồng bộ nhân vật cố định</span>
                  </div>
                  <div className="smoke-glass-dark px-3.5 py-2.5 flex items-center gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-cobalt-400 shrink-0" />
                    <span className="text-xs text-slate-300 truncate">Hệ thống bảo mật riêng</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Right Column — WAVE NEWS */}
            <aside className="col-span-12 lg:col-span-4 smoke-glass border-t-2 border-t-cobalt-700 p-6 flex flex-col min-h-0 animate-enter">
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <Newspaper className="w-4 h-4 text-cobalt-400" />
                  <h2 className="font-display text-base tracking-[0.12em] text-white">
                    TIN TỨC & CẬP NHẬT
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={refreshDashboard}
                  title="Tải lại tin tức"
                  className="p-2 border border-white/10 text-slate-300 hover:text-white hover:border-cobalt-500/60 hover:bg-cobalt-700/20 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto wave-scroll space-y-3 pr-1">
                {news.length === 0 ? (
                  <div className="smoke-glass-dark p-5 text-center text-xs font-mono text-slate-400">
                    Chưa có bản tin mới từ WAVE ROLEPLAY.
                  </div>
                ) : (
                  news.map((item) => (
                    <article
                      key={item.id}
                      className="smoke-glass-dark border-l-2 border-l-cobalt-700 hover:border-l-cobalt-500 hover:bg-smoke-850/80 p-4 transition"
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="px-2 py-0.5 bg-cobalt-900/50 border border-cobalt-600/40 text-[10px] font-mono uppercase tracking-widest text-cobalt-400">
                          {item.category || 'THÔNG BÁO'}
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

              <div className="mt-4 pt-4 border-t border-white/10 flex items-center gap-3">
                <div className="w-9 h-9 bg-cobalt-900/50 border border-cobalt-600/45 flex items-center justify-center text-cobalt-400 shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="text-xs leading-snug">
                  <p className="font-semibold text-slate-200">WAVE ROLEPLAY OFFICIAL</p>
                  <p className="text-slate-400">
                    Theo dõi thông báo mới nhất và luật thành phố tại Discord chính thức.
                  </p>
                </div>
              </div>
            </aside>
          </div>
        ) : (
          /* Settings Tab — Clean & Focused (NO Backend API field!) */
          <div className="h-full max-w-3xl mx-auto overflow-y-auto wave-scroll pr-1 animate-enter">
            <div className="smoke-glass tactical-corners border-t-2 border-t-cobalt-700 p-8 space-y-7">
              <div className="pb-5 border-b border-white/10">
                <p className="text-[11px] font-mono uppercase tracking-[0.22em] text-cobalt-400 mb-1">
                  TÙY CHỈNH HỆ THỐNG
                </p>
                <h2 className="font-display text-2xl tracking-[0.08em] text-white">
                  CÀI ĐẶT CLIENT
                </h2>
              </div>

              {/* Player Nickname */}
              <div className="space-y-2.5">
                <label className="block text-xs font-mono uppercase tracking-[0.18em] text-slate-300">
                  Tên hiển thị trong game (Nickname)
                </label>
                <div className="flex gap-3">
                  <input
                    type="text"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Nhập tên hiển thị của bạn"
                    className="flex-1 px-4 py-3 smoke-glass-dark text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cobalt-500"
                  />
                  <button
                    type="button"
                    onClick={handleSaveNickname}
                    className="cobalt-cta px-6 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-white cursor-pointer"
                  >
                    Lưu tên
                  </button>
                </div>
              </div>

              {/* Linked Discord Account Card */}
              <div className="smoke-glass-dark border-l-2 border-l-cobalt-600 p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  {user.discord_avatar ? (
                    <img
                      src={user.discord_avatar}
                      alt={displayName}
                      className="w-12 h-12 object-cover border border-cobalt-600/50"
                    />
                  ) : (
                    <div className="w-12 h-12 bg-cobalt-900/50 border border-cobalt-600/45 flex items-center justify-center text-cobalt-400">
                      <DiscordIcon className="w-6 h-6" />
                    </div>
                  )}
                  <div>
                    <p className="text-sm font-semibold text-white">{displayName}</p>
                    <p className="text-xs font-mono text-slate-400 mt-0.5">
                      DISCORD ID: {user.discord_id || 'N/A'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleRefreshRole}
                    className="px-4 py-2 border border-cobalt-600/45 bg-cobalt-900/35 hover:bg-cobalt-700/35 text-xs font-semibold uppercase tracking-wider text-slate-100 cursor-pointer transition"
                  >
                    Check Role
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="px-4 py-2 border border-white/15 bg-smoke-900 hover:border-rose-500/60 text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-rose-300 cursor-pointer transition"
                  >
                    Đổi Discord
                  </button>
                </div>
              </div>

              {/* Extra Game Modes */}
              <div className="pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={launchStoryMode}
                    className="px-4 py-2.5 border border-white/15 bg-smoke-900/80 hover:border-cobalt-500/60 text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-2 transition cursor-pointer"
                  >
                    <Gamepad2 className="w-4 h-4 text-cobalt-400" />
                    Story Mode
                  </button>
                  <button
                    type="button"
                    onClick={launchReplayEditor}
                    className="px-4 py-2.5 border border-white/15 bg-smoke-900/80 hover:border-cobalt-500/60 text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-2 transition cursor-pointer"
                  >
                    <Film className="w-4 h-4 text-cobalt-400" />
                    Replay Editor
                  </button>
                </div>

                <button
                  type="button"
                  onClick={exitWaveClient}
                  className="px-5 py-2.5 border border-rose-500/40 bg-rose-950/35 hover:bg-rose-900/50 text-xs font-semibold uppercase tracking-widest text-rose-200 flex items-center gap-2 transition cursor-pointer"
                >
                  <Power className="w-4 h-4" />
                  Thoát Game
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Clean Minimal Footer — Zero raw server IPs, safe right padding from Ver watermark */}
      <footer className="relative z-20 smoke-bar pl-8 pr-40 py-3 border-t flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.2em] text-slate-400">
        <span className="text-slate-300">
          <span className="text-cobalt-400 font-semibold">WAVE ROLEPLAY</span> • OFFICIAL CLIENT
        </span>
        <span>© 2026 WAVE ROLEPLAY</span>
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
