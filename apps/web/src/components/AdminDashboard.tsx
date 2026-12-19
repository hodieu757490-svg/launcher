import React, { useEffect, useState } from 'react';
import { AdminUserRow, apiFetch, DashboardStats, NewsPost, WhitelistApp } from '../api';
import {
  Ban,
  Check,
  ExternalLink,
  Megaphone,
  ShieldAlert,
  Terminal,
  Trash2,
  Users,
  X,
} from 'lucide-react';

export const AdminDashboard: React.FC = () => {
  const [tab, setTab] = useState<'whitelist' | 'users' | 'news' | 'wsadmin'>('whitelist');
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [queue, setQueue] = useState<WhitelistApp[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [news, setNews] = useState<NewsPost[]>([]);
  const [noteById, setNoteById] = useState<Record<number, string>>({});
  const [newsTitle, setNewsTitle] = useState('');
  const [newsCategory, setNewsCategory] = useState('announcement');
  const [newsSummary, setNewsSummary] = useState('');
  const [newsContent, setNewsContent] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [s, q, u, n] = await Promise.all([
        apiFetch<DashboardStats>('/api/v1/admin/stats'),
        apiFetch<WhitelistApp[]>('/api/v1/whitelist/admin/queue'),
        apiFetch<AdminUserRow[]>('/api/v1/admin/users'),
        apiFetch<NewsPost[]>('/api/v1/news'),
      ]);
      setStats(s);
      setQueue(q);
      setUsers(u);
      setNews(n);
    } catch (err) {
      setToast((err as Error).message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const reviewWl = async (id: number, decision: 'approved' | 'rejected') => {
    await apiFetch(`/api/v1/whitelist/admin/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, note: noteById[id] || '' }),
    });
    setToast(`Đã ${decision === 'approved' ? 'DUYỆT' : 'TỪ CHỐI'} đơn #${id}`);
    loadAll();
  };

  const toggleBan = async (u: AdminUserRow) => {
    if (u.is_banned) {
      await apiFetch(`/api/v1/admin/users/${u.id}/unban`, { method: 'POST' });
      setToast(`Đã gỡ ban ${u.username}`);
    } else {
      const reason = prompt(`Nhập lý do ban ${u.username}:`, 'Vi phạm nội quy máy chủ') || 'Banned by staff';
      await apiFetch(`/api/v1/admin/users/${u.id}/ban`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setToast(`Đã ban ${u.username}`);
    }
    loadAll();
  };

  const publishNews = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/v1/news/admin', {
      method: 'POST',
      body: JSON.stringify({
        title: newsTitle,
        category: newsCategory,
        summary: newsSummary,
        content_md: newsContent,
        is_pinned: false,
      }),
    });
    setNewsTitle('');
    setNewsSummary('');
    setNewsContent('');
    setToast('Đã đăng tin tức mới lên Website & Desktop Launcher!');
    loadAll();
  };

  const removeNews = async (id: number) => {
    await apiFetch(`/api/v1/news/admin/${id}`, { method: 'DELETE' });
    loadAll();
  };

  return (
    <div className="space-y-6">
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: 'Tổng tài khoản', value: stats.total_users, color: 'text-cyan-400' },
            { label: 'Chờ duyệt WL', value: stats.pending_whitelists, color: 'text-amber-400' },
            { label: 'Đã duyệt WL', value: stats.approved_whitelists, color: 'text-emerald-400' },
            { label: 'Online hiện tại', value: stats.online_players, color: 'text-sky-400' },
            { label: 'Tài khoản bị ban', value: stats.banned_users, color: 'text-rose-400' },
          ].map((k) => (
            <div key={k.label} className="glass-card p-4">
              <p className="text-xs text-slate-400">{k.label}</p>
              <p className={`font-display text-3xl font-bold mt-1 ${k.color}`}>{k.value}</p>
            </div>
          ))}
        </div>
      )}

      {toast && (
        <div className="px-4 py-2.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-sm text-cyan-200 flex justify-between items-center">
          <span>{toast}</span>
          <button onClick={() => setToast(null)} className="text-xs opacity-70 hover:opacity-100">Đóng</button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'whitelist', label: 'Duyệt Whitelist', icon: ShieldAlert },
          { id: 'users', label: 'Quản lý User & Ban', icon: Users },
          { id: 'news', label: 'Tin tức Launcher', icon: Megaphone },
          { id: 'wsadmin', label: 'WSAdmin Console', icon: Terminal },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id as typeof tab)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border transition ${
              tab === item.id
                ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                : 'bg-panel border-slate-800 text-slate-300 hover:border-slate-700'
            }`}
          >
            <item.icon className="w-4 h-4" />
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'whitelist' && (
        <div className="space-y-4">
          {queue.length === 0 && (
            <div className="glass-card p-8 text-center text-slate-400 text-sm">Chưa có đơn Whitelist nào.</div>
          )}
          {queue.map((app) => (
            <div key={app.id} className="glass-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-semibold text-base">
                    #{app.id} · {app.character_name} ({app.age}t) — <span className="text-cyan-400">@{app.username}</span>
                  </h4>
                  <p className="text-xs text-slate-400">
                    Kinh nghiệm: {app.rp_experience} · Discord: {app.discord_username || 'Chưa liên kết'}
                  </p>
                </div>
                <span className="text-xs font-mono uppercase px-2.5 py-1 rounded bg-slate-800 text-slate-200">
                  {app.status}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-300">
                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800">
                  <p className="text-slate-500 font-semibold mb-1">Tiểu sử nhân vật</p>
                  <p className="whitespace-pre-wrap">{app.backstory}</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800">
                  <p className="text-slate-500 font-semibold mb-1">Xử lý tình huống RP</p>
                  <p className="whitespace-pre-wrap">{app.scenario_answer}</p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <input
                  className="input-dark flex-1"
                  placeholder="Ghi chú xét duyệt gửi kèm thông báo Discord..."
                  value={noteById[app.id] || ''}
                  onChange={(e) => setNoteById({ ...noteById, [app.id]: e.target.value })}
                />
                <button
                  onClick={() => reviewWl(app.id, 'approved')}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm"
                >
                  <Check className="w-4 h-4" /> Duyệt
                </button>
                <button
                  onClick={() => reviewWl(app.id, 'rejected')}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold text-sm"
                >
                  <X className="w-4 h-4" /> Từ chối
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'users' && (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-900/80 text-xs uppercase text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">ID / User</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Discord</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-900/40">
                  <td className="px-4 py-3 font-medium">#{u.id} {u.username}</td>
                  <td className="px-4 py-3 text-slate-400">{u.email}</td>
                  <td className="px-4 py-3 text-slate-400">{u.discord_username || '—'}</td>
                  <td className="px-4 py-3 font-mono text-xs text-cyan-400">{u.role}</td>
                  <td className="px-4 py-3">
                    {u.is_banned ? (
                      <span className="text-xs px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">Banned</span>
                    ) : (
                      <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">Active</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => toggleBan(u)}
                      className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded border border-slate-700 hover:bg-slate-800"
                    >
                      <Ban className="w-3.5 h-3.5" /> {u.is_banned ? 'Gỡ Ban' : 'Ban'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'news' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={publishNews} className="glass-card p-5 space-y-3">
            <h3 className="font-display text-xl font-bold">ĐĂNG TIN MỚI (HIỆN TRÊN LAUNCHER)</h3>
            <input
              className="input-dark"
              placeholder="Tiêu đề bài viết"
              value={newsTitle}
              onChange={(e) => setNewsTitle(e.target.value)}
              required
            />
            <select
              className="input-dark"
              value={newsCategory}
              onChange={(e) => setNewsCategory(e.target.value)}
            >
              <option value="announcement">Announcement</option>
              <option value="changelog">Changelog</option>
              <option value="event">Event</option>
            </select>
            <input
              className="input-dark"
              placeholder="Tóm tắt ngắn hiển thị ở thẻ Launcher"
              value={newsSummary}
              onChange={(e) => setNewsSummary(e.target.value)}
              required
            />
            <textarea
              rows={4}
              className="input-dark"
              placeholder="Nội dung chi tiết (Markdown)..."
              value={newsContent}
              onChange={(e) => setNewsContent(e.target.value)}
              required
            />
            <button type="submit" className="btn-primary w-full">Đăng bài</button>
          </form>

          <div className="glass-card p-5 space-y-3">
            <h3 className="font-display text-xl font-bold">DANH SÁCH TIN TỨC</h3>
            {news.map((n) => (
              <div key={n.id} className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 flex justify-between gap-3">
                <div>
                  <span className="text-[10px] uppercase font-mono text-cyan-400">{n.category}</span>
                  <p className="font-semibold text-sm">{n.title}</p>
                  <p className="text-xs text-slate-400">{n.summary}</p>
                </div>
                <button onClick={() => removeNews(n.id)} className="text-rose-400 hover:text-rose-300 self-start">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'wsadmin' && (
        <div className="glass-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-2xl font-bold">WSADMIN SERVER CONTROL (DỰA TRÊN TXADMIN)</h3>
              <p className="text-xs text-slate-400">
                Quản lý Live Console, Resources, Player List & Lịch Restart tự động tại cổng 40120.
              </p>
            </div>
            <a
              href="http://localhost:40120"
              target="_blank"
              rel="noreferrer"
              className="btn-primary"
            >
              Mở WSAdmin Toàn Màn Hình <ExternalLink className="w-4 h-4" />
            </a>
          </div>
          <iframe
            title="WSAdmin Console"
            src="http://localhost:40120"
            className="w-full h-[540px] rounded-lg border border-slate-800 bg-slate-950"
          />
        </div>
      )}
    </div>
  );
};
