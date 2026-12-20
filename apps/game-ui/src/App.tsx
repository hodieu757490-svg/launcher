import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Film,
  Gamepad2,
  LogOut,
  Newspaper,
  Play,
  Power,
  RefreshCw,
  Settings,
  Users,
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

type ActiveTab = 'play' | 'news' | 'settings';

interface ScenePreset {
  id: string;
  code: string;
  label: string;
  caption: string;
  image: string;
}

const SCENES: ScenePreset[] = [
  {
    id: 'city',
    code: '01',
    label: 'ĐẠI LỘ VEN BIỂN',
    caption: 'Los Santos trung tâm • Khung giờ đêm',
    image: './art/hero-city.jpg',
  },
  {
    id: 'patrol',
    code: '02',
    label: 'TRUY QUÉT ĐÊM',
    caption: 'Lực lượng LSPD tuần tra nội đô',
    image: './art/news-patrol.jpg',
  },
  {
    id: 'garage',
    code: '03',
    label: 'XƯỞNG ĐỘ NGẦM',
    caption: 'Độ xe & đường đua đường phố',
    image: './art/news-garage.jpg',
  },
];

const NEWS_ARTWORKS = ['./art/news-patrol.jpg', './art/news-garage.jpg', './art/hero-city.jpg'];

export function App() {
  const backendUrl = DEFAULT_BACKEND_URL;
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(STORAGE_TOKEN));
  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootstrapping, setBootstrapping] = useState<boolean>(
    Boolean(localStorage.getItem(STORAGE_TOKEN))
  );

  const [tab, setTab] = useState<ActiveTab>('play');
  const [activeSceneIdx, setActiveSceneIdx] = useState<number>(0);
  const [servers, setServers] = useState<ServerInfo[]>([]);
  const [news, setNews] = useState<NewsPost[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [checkingRole, setCheckingRole] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [nickname, setNickname] = useState<string>(() => localStorage.getItem(STORAGE_NICK) || '');
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [connModal, setConnModal] = useState<ConnectionModalState>(() => {
    if (typeof window !== 'undefined' && typeof window.invokeNative !== 'function') {
      const preview = new URLSearchParams(window.location.search).get('preview');
      if (preview === 'connect') {
        return {
          phase: 'connecting',
          serverName: 'WAVE ROLEPLAY',
          message: 'Đã cấp quyền vào thành phố — đang tải tài nguyên...',
          count: 42,
          total: 100,
          cancelable: true,
        };
      }
      if (preview === 'ban') {
        return {
          phase: 'failed',
          serverName: 'WAVE ROLEPLAY',
          message:
            '<h2>You have been temporarily banned from this server.</h2><strong>Your ban will expire in:</strong> 1 hour, 59 minutes<br><strong>Ban Date:</strong> Dec 20, 2026, 4:21:34 PM<br><strong>Ban Reason:</strong> Vi phạm luật Roleplay (RDM)<br><strong>Ban ID:</strong> <code>B62W-422D</code><br>Liên hệ Discord WAVE ROLEPLAY để kháng cáo.',
          count: 0,
          total: 0,
          cancelable: false,
        };
      }
      if (preview === 'kick') {
        return {
          phase: 'warning',
          serverName: 'WAVE ROLEPLAY',
          message: '[md]# Disconnected by server\n[txAdmin] You have been kicked: Bảo trì nhanh máy chủ, vui lòng vào lại sau 1 phút.',
          count: 0,
          total: 0,
          cancelable: false,
        };
      }
    }
    return {
      phase: 'idle',
      serverName: 'WAVE ROLEPLAY',
      message: '',
      count: 0,
      total: 0,
      cancelable: true,
    };
  });

  const primaryServer = useMemo(() => servers[0] ?? null, [servers]);
  const activeScene = SCENES[activeSceneIdx] || SCENES[0];

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4200);
  }, []);

  // 1. Initialize CitizenFX Native Bridge + poll `loadWarning` for Kick/Ban/Timeout/Crash alerts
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

  // 4. Poll live server status & news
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
    setConnModal({
      phase: 'connecting',
      serverName: primaryServer?.name || 'WAVE ROLEPLAY',
      message: 'Đang xác thực tài khoản & kết nối vào thành phố WAVE ROLEPLAY...',
      count: 1,
      total: 10,
      cancelable: true,
    });
    try {
      const targetSlug = primaryServer?.slug || 'main-rp';
      const hwid = `wave-client-${user.discord_id || user.id}`;
      const finalNick = nickname.trim() || user.discord_username || user.username;
      syncPlayerNickname(finalNick);

      const ticketRes = await issueJoinTicket(backendUrl, token, targetSlug, hwid, finalNick);
      const connectAddr = ticketRes.connect_address || '127.0.0.1:30120';

      setConnModal({
        phase: 'connecting',
        serverName: ticketRes.server_name || 'WAVE ROLEPLAY',
        message: 'Đã cấp quyền vào thành phố — đang tải tài nguyên...',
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
        <img
          src="./art/hero-city.jpg"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div className="pointer-events-none absolute inset-0 hero-scrim" />
        <BlueDotField />
        <WaveEmblem className="relative z-10 w-16 h-16" />
        <p className="relative z-10 font-mono text-xs uppercase tracking-[0.28em] text-cobalt-400">
          WAVE ROLEPLAY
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

  // Merge backend news with rich visual spotlights so the launcher always looks editorial & alive
  const displayNews: Array<{
    id: string;
    category: string;
    date: string;
    title: string;
    summary: string;
    image: string;
  }> = [
    ...news.map((n, idx) => ({
      id: `live-${n.id}`,
      category: n.category || 'THÔNG BÁO',
      date: n.published_at?.slice(0, 10) || '2026-12-20',
      title: n.title,
      summary: n.summary,
      image: n.image_url || NEWS_ARTWORKS[idx % NEWS_ARTWORKS.length],
    })),
    {
      id: 'spotlight-tuning',
      category: 'GARAGE & ĐỘ XE',
      date: 'SEASON 01',
      title: 'Hệ thống xưởng độ ngầm & xe Custom Los Santos',
      summary:
        'Hơn 120 mẫu xe tinh chỉnh vật lý, động cơ, phanh và bodykit riêng tại hệ thống xưởng độ trong thành phố.',
      image: './art/news-garage.jpg',
    },
    {
      id: 'spotlight-lspd',
      category: 'CẢNH SÁT • LSPD',
      date: 'TUYỂN DỤNG',
      title: 'Chiến dịch tuần tra đêm & mở tuyển nhân sự Ngành',
      summary:
        'Tuyển dụng Cảnh sát, Bác sĩ EMS và Thợ máy với hệ thống điều phối hiện đại ngay trong thành phố.',
      image: './art/news-patrol.jpg',
    },
  ];

  const featuredNews = displayNews[0];
  const secondaryNews = displayNews[1];

  return (
    <div className="relative w-full h-full smoke-backdrop flex overflow-hidden">
      {/* Layer 0: Full-Bleed Dynamic Los Santos Key Art */}
      <img
        key={activeScene.image}
        src={activeScene.image}
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full object-cover object-center animate-ken-burns transition-opacity duration-500"
      />
      {/* Layer 1: Directional Smoky Charcoal Scrim + Subtle Analog Grain */}
      <div className="pointer-events-none absolute inset-0 hero-scrim" />
      <div className="pointer-events-none absolute inset-0 film-grain" />
      {/* Layer 2: Deep Cobalt Blue Floating Dots */}
      <BlueDotField />

      {/* Left Vertical Tactical Navigation Rail */}
      <aside className="relative z-30 w-[76px] h-full smoke-rail border-r border-white/10 flex flex-col items-center justify-between pt-9 pb-5 shrink-0">
        {/* Top Emblem */}
        <button
          type="button"
          onClick={() => setTab('play')}
          title="WAVE ROLEPLAY"
          className="cursor-pointer focus:outline-none focus:ring-2 focus:ring-cobalt-500"
        >
          <WaveEmblem className="w-11 h-11" />
        </button>

        {/* Center Icon Nav */}
        <nav className="w-full flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('play')}
            title="Thành phố"
            aria-label="Thành phố"
            className={`relative w-full h-14 flex items-center justify-center transition cursor-pointer focus:outline-none ${
              tab === 'play'
                ? 'bg-cobalt-700/20 text-white'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            {tab === 'play' && (
              <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-cobalt-500" />
            )}
            <Gamepad2 className={`w-5 h-5 ${tab === 'play' ? 'text-cobalt-400' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setTab('news')}
            title="Tin tức & Sự kiện"
            aria-label="Tin tức & Sự kiện"
            className={`relative w-full h-14 flex items-center justify-center transition cursor-pointer focus:outline-none ${
              tab === 'news'
                ? 'bg-cobalt-700/20 text-white'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            {tab === 'news' && (
              <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-cobalt-500" />
            )}
            <Newspaper className={`w-5 h-5 ${tab === 'news' ? 'text-cobalt-400' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setTab('settings')}
            title="Cài đặt"
            aria-label="Cài đặt"
            className={`relative w-full h-14 flex items-center justify-center transition cursor-pointer focus:outline-none ${
              tab === 'settings'
                ? 'bg-cobalt-700/20 text-white'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            {tab === 'settings' && (
              <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-cobalt-500" />
            )}
            <Settings className={`w-5 h-5 ${tab === 'settings' ? 'text-cobalt-400' : ''}`} />
          </button>
        </nav>

        {/* Bottom Community & Exit */}
        <div className="w-full flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => openExternalUrl('https://discord.com/app')}
            title="Discord Cộng Đồng"
            aria-label="Discord Cộng Đồng"
            className="w-11 h-11 border border-white/10 bg-smoke-900/70 hover:border-cobalt-500/60 hover:bg-cobalt-900/35 text-slate-300 hover:text-cobalt-400 flex items-center justify-center transition cursor-pointer"
          >
            <DiscordIcon className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={exitWaveClient}
            title="Thoát Game"
            aria-label="Thoát Game"
            className="w-11 h-11 border border-rose-500/30 bg-rose-950/30 hover:border-rose-400/70 hover:bg-rose-900/45 text-rose-300 flex items-center justify-center transition cursor-pointer"
          >
            <Power className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Right Stage */}
      <div className="relative z-20 flex-1 flex flex-col min-w-0 h-full">
        {/* Minimal Floating Top Telemetry Bar (safe offset below CitizenFX FPS bar) */}
        <header className="flex items-center justify-between gap-4 px-9 pt-8 pb-3">
          {/* Minimal Server Status Telemetry */}
          <div className="flex items-center gap-4">
            <div className="smoke-glass-dark px-3.5 py-2 flex items-center gap-2.5">
              <span
                className={`w-2 h-2 ${
                  serverOnline ? 'bg-emerald-400 animate-pulse' : 'bg-rose-500'
                }`}
              />
              <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-slate-200">
                {serverOnline ? 'ONLINE' : 'OFFLINE'}
              </span>
              <span className="text-white/15">|</span>
              <Users className="w-3.5 h-3.5 text-cobalt-400" />
              <span className="text-xs font-mono tabular-nums text-white font-semibold">
                {primaryServer?.current_players ?? 0}
                <span className="text-slate-400 font-normal">
                  /{primaryServer?.max_players ?? 128}
                </span>
              </span>
            </div>

            <span className="hidden md:inline-block text-[11px] font-mono uppercase tracking-[0.26em] text-slate-300/80">
              SEASON 01 // {activeScene.label}
            </span>
          </div>

          {/* Right Compact Discord Profile Dock */}
          <div className="flex items-center gap-2.5">
            <div className="smoke-glass-dark flex items-center gap-3 pl-2 pr-2.5 py-1.5">
              {user.discord_avatar ? (
                <img
                  src={user.discord_avatar}
                  alt={displayName}
                  className="w-8 h-8 object-cover border border-cobalt-600/60"
                />
              ) : (
                <div className="w-8 h-8 bg-cobalt-900/60 border border-cobalt-600/50 flex items-center justify-center text-cobalt-400">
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
                className="p-1.5 border border-transparent text-slate-400 hover:text-white hover:border-cobalt-500/60 hover:bg-cobalt-700/20 transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Toast Notification */}
        {toast && (
          <div className="fixed top-24 right-9 z-40 animate-enter">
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

        {/* Active View Stage */}
        <main className="flex-1 min-h-0 px-9 pb-8 pt-2 overflow-hidden">
          {tab === 'play' && (
            <div className="h-full flex flex-col lg:flex-row items-end justify-between gap-8 animate-enter">
              {/* Bottom-Left Editorial Hero Anchor (Direct over Key Art — Zero Boxed SaaS Clutter!) */}
              <section className="w-full lg:max-w-[600px] space-y-6 pb-2">
                <div>
                  <div className="flex items-center gap-3 mb-3">
                    <span className="w-8 h-[2px] bg-cobalt-500" />
                    <span className="text-[11px] font-mono uppercase tracking-[0.3em] text-cobalt-400">
                      OFFICIAL GTA V ROLEPLAY
                    </span>
                  </div>

                  <h1 className="font-display text-6xl xl:text-7xl tracking-[0.04em] text-white leading-[0.94] drop-shadow-[0_6px_28px_rgba(0,0,0,0.85)]">
                    WAVE
                    <span className="block text-cobalt-500">ROLEPLAY</span>
                  </h1>

                  <p className="mt-4 text-sm xl:text-base text-slate-200/90 max-w-lg leading-relaxed drop-shadow">
                    Thành phố nhập vai Los Santos mở cửa 24/7 — nơi mọi lựa chọn, tổ chức và câu chuyện của bạn đều để lại dấu ấn.
                  </p>
                </div>

                {/* Whitelist Warning or Subtle Ready Strip */}
                {!roleReady ? (
                  <div className="smoke-glass-dark border-l-2 border-l-amber-500 px-4 py-3 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5 text-amber-200 text-xs">
                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        {user.whitelist_status === 'not_in_guild'
                          ? 'Bạn chưa tham gia máy chủ Discord WAVE ROLEPLAY.'
                          : 'Tài khoản Discord của bạn chưa có Role Whitelist.'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRefreshRole}
                      disabled={checkingRole}
                      className="shrink-0 px-3 py-1.5 border border-amber-400/40 bg-amber-950/50 hover:bg-amber-900/50 text-[10px] font-mono uppercase tracking-wider text-amber-200 flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${checkingRole ? 'animate-spin' : ''}`} />
                      Check Role
                    </button>
                  </div>
                ) : null}

                {/* Primary Play Action Bar */}
                <div className="flex flex-wrap items-stretch gap-3">
                  <button
                    type="button"
                    disabled={launching || !roleReady}
                    onClick={handlePlayNow}
                    className="cobalt-cta min-w-[290px] flex-1 sm:flex-none px-9 py-4 font-display text-base tracking-[0.16em] text-white flex items-center justify-center gap-3 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-cobalt-400"
                  >
                    <Play className="w-5 h-5 fill-current" />
                    {launching ? 'ĐANG KẾT NỐI...' : 'VÀO THÀNH PHỐ'}
                  </button>

                  <button
                    type="button"
                    onClick={() => openExternalUrl('https://discord.com/app')}
                    className="smoke-glass px-6 py-4 hover:border-cobalt-500/70 hover:bg-cobalt-900/35 text-xs font-semibold uppercase tracking-[0.18em] text-slate-100 flex items-center gap-2.5 transition cursor-pointer"
                  >
                    <DiscordIcon className="w-4 h-4 text-cobalt-400" />
                    DISCORD
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>

                  <button
                    type="button"
                    onClick={handleRefreshRole}
                    disabled={checkingRole}
                    title="Kiểm tra lại Role Whitelist"
                    className="smoke-glass-dark px-4 py-4 hover:border-cobalt-500/60 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${checkingRole ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {/* Interactive Backdrop Scene Strip (Real Art Asset Selector) */}
                <div className="pt-2">
                  <p className="text-[10px] font-mono uppercase tracking-[0.24em] text-slate-400 mb-2.5">
                    KHUNG CẢNH THÀNH PHỐ // {activeScene.caption}
                  </p>
                  <div className="grid grid-cols-3 gap-2.5 max-w-[440px]">
                    {SCENES.map((scene, idx) => {
                      const active = idx === activeSceneIdx;
                      return (
                        <button
                          key={scene.id}
                          type="button"
                          onClick={() => setActiveSceneIdx(idx)}
                          className={`group relative h-[64px] overflow-hidden border transition cursor-pointer focus:outline-none ${
                            active
                              ? 'border-cobalt-500 shadow-cobalt'
                              : 'border-white/15 opacity-70 hover:opacity-100 hover:border-white/40'
                          }`}
                        >
                          <img
                            src={scene.image}
                            alt={scene.label}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                          {active && (
                            <span className="absolute top-0 inset-x-0 h-[2px] bg-cobalt-500" />
                          )}
                          <span className="absolute bottom-1.5 left-2 text-[9px] font-mono uppercase tracking-wider text-white">
                            {scene.code} {scene.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Right Docked Visual News & Spotlight Column */}
              <aside className="hidden lg:flex w-[355px] xl:w-[390px] flex-col gap-3.5 shrink-0 pb-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono uppercase tracking-[0.26em] text-slate-300">
                    NỔI BẬT // WAVE NEWS
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab('news')}
                    className="text-[10px] font-mono uppercase tracking-[0.2em] text-cobalt-400 hover:text-white flex items-center gap-1 transition cursor-pointer"
                  >
                    Tất cả
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Featured Visual News Card */}
                {featuredNews && (
                  <button
                    type="button"
                    onClick={() => setTab('news')}
                    className="group smoke-glass tactical-corners text-left overflow-hidden hover:border-cobalt-500/70 transition cursor-pointer"
                  >
                    <div className="relative h-40 overflow-hidden">
                      <img
                        src={featuredNews.image}
                        alt={featuredNews.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#141820] via-black/25 to-transparent" />
                      <span className="absolute top-3 left-3 px-2.5 py-1 bg-cobalt-700 text-[9px] font-mono uppercase tracking-[0.2em] text-white">
                        {featuredNews.category}
                      </span>
                    </div>
                    <div className="p-4">
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1.5">
                        <span>WAVE ROLEPLAY</span>
                        <span>{featuredNews.date}</span>
                      </div>
                      <h3 className="font-display text-sm tracking-wide text-white group-hover:text-cobalt-400 transition line-clamp-1">
                        {featuredNews.title}
                      </h3>
                      <p className="mt-1.5 text-xs text-slate-300/90 leading-relaxed line-clamp-2">
                        {featuredNews.summary}
                      </p>
                    </div>
                  </button>
                )}

                {/* Secondary Compact Visual Card */}
                {secondaryNews && (
                  <button
                    type="button"
                    onClick={() => setTab('news')}
                    className="group smoke-glass text-left flex items-stretch overflow-hidden hover:border-cobalt-500/70 transition cursor-pointer"
                  >
                    <div className="relative w-28 shrink-0 overflow-hidden">
                      <img
                        src={secondaryNews.image}
                        alt={secondaryNews.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    </div>
                    <div className="p-3.5 min-w-0 flex-1">
                      <span className="text-[9px] font-mono uppercase tracking-[0.2em] text-cobalt-400">
                        {secondaryNews.category}
                      </span>
                      <h4 className="mt-1 font-semibold text-xs text-white group-hover:text-cobalt-400 transition line-clamp-2 leading-snug">
                        {secondaryNews.title}
                      </h4>
                    </div>
                  </button>
                )}
              </aside>
            </div>
          )}

          {/* Full News & Events Visual Hub */}
          {tab === 'news' && (
            <div className="h-full flex flex-col animate-enter">
              <div className="flex items-center justify-between pb-5 mb-5 border-b border-white/10">
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-[0.26em] text-cobalt-400">
                    BẢN TIN THÀNH PHỐ
                  </p>
                  <h2 className="font-display text-2xl tracking-[0.08em] text-white mt-1">
                    TIN TỨC & SỰ KIỆN WAVE ROLEPLAY
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={refreshDashboard}
                  className="smoke-glass-dark px-4 py-2 hover:border-cobalt-500/60 text-xs font-mono uppercase tracking-wider text-slate-200 flex items-center gap-2 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                  Làm mới
                </button>
              </div>

              <div className="flex-1 overflow-y-auto wave-scroll grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 pr-2 content-start">
                {displayNews.map((item) => (
                  <article
                    key={item.id}
                    className="smoke-glass tactical-corners overflow-hidden flex flex-col border-t-2 border-t-cobalt-700"
                  >
                    <div className="relative h-44 overflow-hidden">
                      <img
                        src={item.image}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#161a22] via-transparent to-transparent" />
                      <span className="absolute top-3 left-3 px-2.5 py-1 bg-cobalt-700 text-[10px] font-mono uppercase tracking-[0.18em] text-white">
                        {item.category}
                      </span>
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between">
                      <div>
                        <p className="text-[10px] font-mono text-slate-400 mb-2">{item.date}</p>
                        <h3 className="font-display text-base tracking-wide text-white leading-snug">
                          {item.title}
                        </h3>
                        <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                          {item.summary}
                        </p>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* Clean Settings Sheet */}
          {tab === 'settings' && (
            <div className="h-full max-w-2xl overflow-y-auto wave-scroll pr-2 animate-enter">
              <div className="smoke-glass tactical-corners border-t-2 border-t-cobalt-700 p-8 space-y-7">
                <div className="pb-5 border-b border-white/10">
                  <p className="text-[10px] font-mono uppercase tracking-[0.24em] text-cobalt-400">
                    TÙY CHỈNH CLIENT
                  </p>
                  <h2 className="font-display text-2xl tracking-[0.08em] text-white mt-1">
                    CÀI ĐẶT WAVE ROLEPLAY
                  </h2>
                </div>

                {/* Nickname */}
                <div className="space-y-2.5">
                  <label className="block text-xs font-mono uppercase tracking-[0.18em] text-slate-300">
                    Tên hiển thị trong game (Nickname)
                  </label>
                  <div className="flex gap-3">
                    <input
                      type="text"
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      placeholder="Nhập tên hiển thị"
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

                {/* Linked Discord */}
                <div className="smoke-glass-dark border-l-2 border-l-cobalt-600 p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    {user.discord_avatar ? (
                      <img
                        src={user.discord_avatar}
                        alt={displayName}
                        className="w-12 h-12 object-cover border border-cobalt-600/60"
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

                {/* Extra Modes */}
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
      </div>

      {/* Connection / Ban / Kick / Timeout Modal */}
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
