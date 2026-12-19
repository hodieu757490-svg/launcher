import React, { useEffect, useState } from 'react';
import { apiFetch, UserProfile, WhitelistApp } from '../api';
import { CheckCircle2, Clock, FileCheck2, Send, XCircle } from 'lucide-react';

interface Props {
  user: UserProfile;
  onRefreshProfile: () => void;
}

export const WhitelistView: React.FC<Props> = ({ user, onRefreshProfile }) => {
  const [apps, setApps] = useState<WhitelistApp[]>([]);
  const [characterName, setCharacterName] = useState('');
  const [age, setAge] = useState('24');
  const [experience, setExperience] = useState('1-2 năm GTA V RP (Serious RP)');
  const [backstory, setBackstory] = useState('');
  const [scenario, setScenario] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadMine = async () => {
    try {
      const data = await apiFetch<WhitelistApp[]>('/api/v1/whitelist/me');
      setApps(data);
    } catch {
      // ignore initial load error
    }
  };

  useEffect(() => {
    loadMine();
  }, []);

  const canApply = !apps.some((a) => a.status === 'pending' || a.status === 'approved');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      await apiFetch('/api/v1/whitelist/apply', {
        method: 'POST',
        body: JSON.stringify({
          character_name: characterName,
          age: Number(age),
          rp_experience: experience,
          backstory,
          scenario_answer: scenario,
        }),
      });
      setSuccess('Đã gửi đơn đăng ký Whitelist! Vui lòng chờ Staff xét duyệt.');
      setCharacterName('');
      setBackstory('');
      setScenario('');
      await loadMine();
      onRefreshProfile();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
      <div className="lg:col-span-3 glass-card p-6">
        <div className="flex items-center gap-3 mb-5">
          <div className="p-2.5 rounded-lg bg-cyan-500/15 text-cyan-400">
            <FileCheck2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold tracking-wide">ĐĂNG KÝ WHITELIST</h2>
            <p className="text-xs text-slate-400">
              Hoàn thành hồ sơ nhân vật để được cấp quyền vào máy chủ qua Launcher riêng
            </p>
          </div>
        </div>

        {!canApply ? (
          <div className="p-4 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-sm text-cyan-200">
            {user.whitelist_status === 'approved'
              ? 'Tài khoản của bạn đã được DUYỆT WHITELIST! Bạn có thể mở Launcher để vào game ngay.'
              : 'Bạn đang có một đơn Whitelist chờ xét duyệt. Hãy kiểm tra trạng thái bên phải.'}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-400 mb-1.5">Tên nhân vật (IC)</label>
                <input
                  className="input-dark"
                  placeholder="VD: Marcus Vance"
                  value={characterName}
                  onChange={(e) => setCharacterName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5">Tuổi nhân vật</label>
                <input
                  type="number"
                  min={16}
                  max={99}
                  className="input-dark"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Kinh nghiệm Roleplay</label>
              <input
                className="input-dark"
                value={experience}
                onChange={(e) => setExperience(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Tiểu sử nhân vật (tối thiểu 40 ký tự)
              </label>
              <textarea
                rows={4}
                className="input-dark"
                placeholder="Xuất thân, tính cách, mục tiêu khi đến thành phố..."
                value={backstory}
                onChange={(e) => setBackstory(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Tình huống RP: Khi bị 2 người cầm vũ khí chĩa vào đầu cướp xe, bạn xử lý thế nào?
              </label>
              <textarea
                rows={3}
                className="input-dark"
                placeholder="Trình bày cách tuân thủ luật FearRP / Value of Life..."
                value={scenario}
                onChange={(e) => setScenario(e.target.value)}
                required
              />
            </div>

            {error && <p className="text-sm text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">{error}</p>}
            {success && <p className="text-sm text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">{success}</p>}

            <button type="submit" disabled={loading} className="btn-primary w-full">
              <Send className="w-4 h-4" />
              {loading ? 'Đang gửi đơn...' : 'Nộp đơn Whitelist'}
            </button>
          </form>
        )}
      </div>

      <div className="lg:col-span-2 glass-card p-6">
        <h3 className="font-display text-xl font-bold mb-4">LỊCH SỬ ĐƠN CỦA BẠN</h3>
        {apps.length === 0 ? (
          <p className="text-sm text-slate-500">Bạn chưa nộp đơn Whitelist nào.</p>
        ) : (
          <div className="space-y-3">
            {apps.map((app) => (
              <div key={app.id} className="p-4 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">{app.character_name} ({app.age} tuổi)</span>
                  {app.status === 'approved' && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Đã duyệt
                    </span>
                  )}
                  {app.status === 'pending' && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400">
                      <Clock className="w-3.5 h-3.5" /> Chờ duyệt
                    </span>
                  )}
                  {app.status === 'rejected' && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400">
                      <XCircle className="w-3.5 h-3.5" /> Từ chối
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 line-clamp-3">{app.backstory}</p>
                {app.review_note && (
                  <p className="text-xs text-cyan-300 bg-cyan-500/10 rounded px-2.5 py-1.5">
                    Ghi chú Staff: {app.review_note}
                  </p>
                )}
                <p className="text-[11px] font-mono text-slate-500">#{app.id} · {app.created_at}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
