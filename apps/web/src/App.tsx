import React, { useEffect, useState } from 'react';
import { apiFetch, getToken, NewsPost, ServerInfo, setToken, UserProfile } from './api';
import { WhitelistView } from './components/WhitelistView';
import { AdminDashboard } from './components/AdminDashboard';
import {
  Download,
  FileCheck2,
  Home,
  LogIn,
  LogOut,
  Radio,
  Shield,
  Sparkles,
  UserPlus,
} from 'lucide-react';

type Page = 'home' | 'whitelist' | 'admin' | 'auth';

export default function App() {
  const [page, setPage] = useState<Page>('home');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [servers, setServers] = useState<ServerInfo[]>([]);
  const [news, setNews] = useState<NewsPost[]>([]);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadPublic = async () => {
    try {
      const [s, n] = await Promise.all([
        apiFetch<ServerInfo[]>('/api/v1/servers'),
        apiFetch<NewsPost[]>('/api/v1/news'),
      ]);
      setServers(s);
      setNews(n);
    } catch {
      // backend might still be booting
    }
  };

  const loadMe = async () => {
    if (!getToken()) {
      setUser(null);
      return;
    }
    try {
      const me = await apiFetch<UserProfile>('/api/v1/auth/me');
      setUser(me);
    } catch {
      setToken(null);
      setUser(null);
    }
  };

  useEffect(() => {
    // Capture Discord OAuth2 callback token from URL query string
    const params = new URLSearchParams(window.location.search);
    const tokenParam = params.get('token');
    if (tokenParam) {
      setToken(tokenParam);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    loadPublic();
    loadMe();
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      const path = authMode === 'login' ? '/api/v1/auth/login' : '/api/v1/auth/register';
      const body = authMode === 'login' ? { email, password } : { username, email, password };
      const res = await apiFetch<{ token: string; user: UserProfile }>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setToken(res.token);
      setUser(res.user);
      setPage('whitelist');
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDiscordLogin = async () => {
    setAuthError(null);
    try {
      const redirect = `${window.location.origin}/`;
      const res = await apiFetch<{ url: string }>(
        `/api/v1/auth/discord/url?redirect_after=${encodeURIComponent(redirect)}`
      );
      window.location.href = res.url;
    } catch (err) {
      setAuthError((err as Error).message);
    }
  };

  const isStaff = user && ['moderator', 'admin', 'superadmin'].includes(user.role);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-obsidian/85 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <button onClick={() => setPage('home')} className="flex items-center gap-2.5 text-left">
            <img
              src="/wave-logo.png"
              alt="Wave Roleplay"
              className="w-9 h-9 rounded-lg border border-blue-500/40 shadow-lg shadow-blue-500/30 object-cover"
            />
            <div>
              <p className="font-display font-bold text-lg leading-none tracking-wider">WAVE ROLEPLAY</p>
              <p className="text-[10px] font-mono uppercase tracking-widest text-sky-400">Official GTA V RP</p>
            </div>
          </button>

          <nav className="hidden md:flex items-center gap-1">
            <button
              onClick={() => setPage('home')}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 ${
                page === 'home' ? 'bg-slate-800 text-cyan-300' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Home className="w-4 h-4" /> Trang chủ
            </button>
            <button
              onClick={() => setPage(user ? 'whitelist' : 'auth')}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 ${
                page === 'whitelist' ? 'bg-slate-800 text-cyan-300' : 'text-slate-300 hover:text-white'
              }`}
            >
              <FileCheck2 className="w-4 h-4" /> Whitelist
            </button>
            {isStaff && (
              <button
                onClick={() => setPage('admin')}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 ${
                  page === 'admin' ? 'bg-slate-800 text-amber-300' : 'text-amber-300/80 hover:text-amber-200'
                }`}
              >
                <Shield className="w-4 h-4" /> Quản trị & WSAdmin
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2">
            {user ? (
              <>
                <div className="hidden sm:block text-right mr-1">
                  <p className="text-sm font-semibold leading-tight">{user.username}</p>
                  <p className="text-[11px] font-mono text-cyan-400">
                    WL: {user.whitelist_status.toUpperCase()}
                  </p>
                </div>
                <button
                  onClick={() => {
                    setToken(null);
                    setUser(null);
                    setPage('home');
                  }}
                  className="btn-secondary !px-3 !py-2"
                  title="Đăng xuất"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button onClick={() => setPage('auth')} className="btn-primary !py-2">
                <LogIn className="w-4 h-4" /> Đăng nhập
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto px-4 py-8 flex-1">
        {page === 'home' && (
          <div className="space-y-8">
            <section className="glass-card p-8 md:p-10 relative overflow-hidden">
              <div className="max-w-2xl space-y-4">
                <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider px-3 py-1 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                  <Sparkles className="w-3.5 h-3.5" /> Rust Backend · Ed25519 Ticket · Rust/WASM Lua Runtime
                </span>
                <h1 className="font-display text-4xl md:text-5xl font-bold tracking-tight leading-tight">
                  Chào Mừng Đến Với <span className="text-sky-400">WAVE ROLEPLAY</span>
                </h1>
                <p className="text-slate-400 text-sm md:text-base">
                  Tải bản cài Wave Launcher chính thức tự động cập nhật, đăng nhập Email/Discord, nộp đơn Whitelist và kết nối trực tiếp vào thành phố WAVE ROLEPLAY.
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  <a href="/downloads/Wave-Launcher-Setup.exe" download="Wave-Launcher-Setup.exe" className="btn-primary">
                    <Download className="w-4 h-4" /> Tải Wave Launcher (.exe · 4.2 MB)
                  </a>
                  <button
                    onClick={() => setPage(user ? 'whitelist' : 'auth')}
                    className="btn-secondary"
                  >
                    <FileCheck2 className="w-4 h-4" /> Đăng ký Whitelist ngay
                  </button>
                </div>
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="font-display text-2xl font-bold tracking-wide flex items-center gap-2">
                <Radio className="w-5 h-5 text-emerald-400" /> TRẠNG THÁI MÁY CHỦ
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {servers.map((srv) => (
                  <div key={srv.id} className="glass-card p-5 flex items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-lg shadow-emerald-400/50" />
                        <h3 className="font-semibold text-lg">{srv.name}</h3>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">{srv.description}</p>
                      <div className="flex flex-wrap gap-1.5 mt-3">
                        {srv.tags.map((t) => (
                          <span key={t} className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-display text-2xl font-bold text-cyan-400">
                        {srv.current_players} / {srv.max_players}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">{srv.host}:{srv.port}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="font-display text-2xl font-bold tracking-wide">TIN TỨC & CẬP NHẬT MỚI NHẤT</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {news.map((post) => (
                  <article key={post.id} className="glass-card p-5 flex flex-col justify-between">
                    <div>
                      <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                        {post.category}
                      </span>
                      <h3 className="font-semibold text-base mt-2">{post.title}</h3>
                      <p className="text-xs text-slate-400 mt-2">{post.summary}</p>
                    </div>
                    <p className="text-[11px] font-mono text-slate-500 mt-4">{post.published_at}</p>
                  </article>
                ))}
              </div>
            </section>
          </div>
        )}

        {page === 'auth' && (
          <div className="max-w-md mx-auto glass-card p-7 space-y-5">
            <div className="flex rounded-lg bg-slate-950 p-1 border border-slate-800">
              <button
                onClick={() => setAuthMode('login')}
                className={`flex-1 py-2 text-sm font-semibold rounded-md transition ${
                  authMode === 'login' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
                }`}
              >
                Đăng nhập
              </button>
              <button
                onClick={() => setAuthMode('register')}
                className={`flex-1 py-2 text-sm font-semibold rounded-md transition ${
                  authMode === 'register' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
                }`}
              >
                Tạo tài khoản
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3.5">
              {authMode === 'register' && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Tên tài khoản</label>
                  <input
                    className="input-dark"
                    placeholder="hung_rp"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
              )}
              <div>
                <label className="block text-xs text-slate-400 mb-1">Email</label>
                <input
                  type="email"
                  className="input-dark"
                  placeholder="player@wsc.local"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Mật khẩu</label>
                <input
                  type="password"
                  className="input-dark"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              {authError && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                  {authError}
                </p>
              )}
              <button type="submit" disabled={busy} className="btn-primary w-full">
                {authMode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                {busy ? 'Đang xử lý...' : authMode === 'login' ? 'Đăng nhập bằng Email' : 'Đăng ký tài khoản'}
              </button>
            </form>

            <div className="relative text-center">
              <span className="text-xs text-slate-500 bg-panel px-2 relative z-10">hoặc</span>
              <div className="border-t border-slate-800 absolute inset-x-0 top-1/2" />
            </div>

            <button
              onClick={handleDiscordLogin}
              className="w-full py-2.5 px-4 rounded-lg font-semibold text-sm bg-[#5865F2] hover:bg-[#4752C4] text-white transition"
            >
              Tiếp tục với Discord OAuth2
            </button>
          </div>
        )}

        {page === 'whitelist' && user && <WhitelistView user={user} onRefreshProfile={loadMe} />}
        {page === 'admin' && isStaff && <AdminDashboard />}
      </main>

      <footer className="border-t border-slate-900 py-5 text-center text-xs text-slate-500">
        WAVE ROLEPLAY · Wave Launcher + Rust Backend + WSAdmin + Rust/WASM Lua Runtime
      </footer>
    </div>
  );
}
