import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Calendar,
  Clock,
  Hash,
  Loader2,
  RefreshCw,
  ShieldAlert,
  UserX,
  WifiOff,
  X,
} from 'lucide-react';
import { WaveEmblem } from './Icons';

export interface ConnectionModalState {
  phase: 'idle' | 'connecting' | 'failed' | 'card' | 'warning';
  serverName: string;
  message: string;
  count: number;
  total: number;
  cancelable: boolean;
  cardText?: string;
}

interface ParsedField {
  key: string;
  label: string;
  value: string;
}

interface ParsedNotice {
  kind: 'ban' | 'kick' | 'timeout' | 'error';
  heading: string;
  subtitle: string;
  reason: string | null;
  banId: string | null;
  expires: string | null;
  date: string | null;
  extraFields: ParsedField[];
  notes: string[];
  plainFallback: string;
}

const CONNECT_SCENES = [
  { image: './art/hero-city.jpg', tag: 'LOS SANTOS // COASTAL BLVD' },
  { image: './art/news-patrol.jpg', tag: 'LSPD // NIGHT PATROL' },
  { image: './art/news-garage.jpg', tag: 'UNDERGROUND // CUSTOM GARAGE' },
];

const RP_LOADING_TIPS = [
  'Nhấn F1 trong thành phố để mở Menu tương tác nhanh và kho đồ nhân vật.',
  'Mọi dữ liệu nhân vật, xe cộ và tài sản đều được đồng bộ cố định theo tài khoản Discord.',
  'Tuân thủ luật nhập vai (Roleplay) để có trải nghiệm tốt nhất cùng cộng đồng WAVE ROLEPLAY.',
  'Giữ giọng nói rõ ràng với Push-to-Talk khi giao tiếp trong thành phố.',
];

function stripMarkdownNoise(text: string): string {
  return text
    .replace(/^\[md\]\s*/i, '')
    .replace(/\[([^\]]+)\]\(cfx\.re:\/\/[^)]+\)/gi, '')
    .replace(/^\s*---+\s*$/gm, '')
    .trim();
}

function parseServerNotice(rawInput: string): ParsedNotice {
  const cleanedPrefix = stripMarkdownNoise(
    (rawInput || '').replace(/^\s*Connection rejected by server:\s*/i, '').trim()
  );

  const looksHtml = /<\/?(div|p|h[1-6]|br|strong|b|code|span|img)\b/i.test(cleanedPrefix);
  let heading = '';
  const lines: string[] = [];

  if (looksHtml && typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(cleanedPrefix, 'text/html');
      doc.querySelectorAll('img, script, style').forEach((el) => el.remove());

      const hEl = doc.querySelector('h1, h2, h3');
      if (hEl?.textContent) {
        heading = hEl.textContent.trim();
        hEl.remove();
      }

      doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
      doc.querySelectorAll('p, div, li').forEach((block) => block.append('\n'));

      const bodyText = (doc.body.textContent || '')
        .replace(/\r/g, '')
        .split('\n')
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      lines.push(...bodyText);
    } catch {
      lines.push(cleanedPrefix.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    }
  } else {
    const rawLines = cleanedPrefix
      .replace(/\r/g, '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    for (const line of rawLines) {
      if (line.startsWith('#')) {
        if (!heading) {
          heading = line.replace(/^#+\s*/, '').trim();
        }
        continue;
      }
      lines.push(line);
    }
  }

  let reason: string | null = null;
  let banId: string | null = null;
  let expires: string | null = null;
  let date: string | null = null;
  const extraFields: ParsedField[] = [];
  const notes: string[] = [];

  for (const line of lines) {
    const kickMatch = line.match(
      /(?:you have been kicked|kicked from this server|bị kick)[:\s-]+(.+)/i
    );
    if (kickMatch && kickMatch[1]) {
      reason = kickMatch[1].replace(/\.$/, '').trim();
      continue;
    }

    const kv = line.match(/^([^:]{2,42}):\s*(.+)$/);
    if (kv) {
      const rawKey = kv[1].trim();
      const val = kv[2].trim();
      const lower = rawKey.toLowerCase();

      if (lower.includes('ban reason') || lower === 'reason' || lower.includes('lý do')) {
        reason = val;
        continue;
      }
      if (lower.includes('ban id') || lower === 'action id') {
        banId = val;
        continue;
      }
      if (lower.includes('expire') || lower.includes('duration') || lower.includes('thời hạn')) {
        expires = val;
        continue;
      }
      if (lower.includes('ban date') || lower === 'date' || lower.includes('ngày')) {
        date = val;
        continue;
      }
      if (!lower.startsWith('http')) {
        extraFields.push({ key: lower, label: rawKey, value: val });
        continue;
      }
    }
    notes.push(line);
  }

  const fullLower = `${heading} ${lines.join(' ')}`.toLowerCase();
  const isBan =
    fullLower.includes('banned') ||
    Boolean(banId) ||
    fullLower.includes('bị khóa') ||
    fullLower.includes('ban reason');
  const isKick =
    !isBan &&
    (fullLower.includes('kicked') ||
      fullLower.includes('disconnected by server') ||
      fullLower.includes('bị đuổi') ||
      fullLower.includes('bị kick'));
  const isTimeout =
    !isBan &&
    !isKick &&
    (fullLower.includes('timed out') ||
      fullLower.includes('timeout') ||
      fullLower.includes('connection lost') ||
      fullLower.includes('failed to connect'));

  let finalHeading = heading;
  let subtitle = 'Vui lòng kiểm tra thông tin chi tiết bên dưới.';

  if (isBan) {
    finalHeading = fullLower.includes('permanently')
      ? 'TÀI KHOẢN ĐÃ BỊ KHÓA VĨNH VIỄN'
      : 'TÀI KHOẢN ĐANG BỊ TẠM KHÓA';
    subtitle = 'Quyền truy cập vào máy chủ WAVE ROLEPLAY hiện đang bị hạn chế.';
  } else if (isKick) {
    finalHeading = 'BẠN ĐÃ BỊ KICK KHỎI THÀNH PHỐ';
    subtitle = 'Quản trị viên hoặc hệ thống máy chủ đã ngắt kết nối phiên chơi của bạn.';
  } else if (isTimeout) {
    finalHeading = 'MẤT KẾT NỐI TỚI MÁY CHỦ';
    subtitle = 'Đường truyền tới máy chủ WAVE ROLEPLAY bị gián đoạn hoặc server đang khởi động lại.';
  } else if (fullLower.includes('crash') || fullLower.includes('exception')) {
    finalHeading = 'PHÁT HIỆN SỰ CỐ / CRASH GAME';
    subtitle = 'Phiên chơi vừa gặp lỗi đột ngột và đã quay về sảnh chính.';
  } else if (!finalHeading) {
    finalHeading = 'KẾT NỐI KHÔNG THÀNH CÔNG';
  }

  return {
    kind: isBan ? 'ban' : isKick ? 'kick' : isTimeout ? 'timeout' : 'error',
    heading: finalHeading,
    subtitle,
    reason,
    banId,
    expires:
      expires ||
      (isBan && fullLower.includes('permanently') ? 'Vĩnh viễn (Permanent)' : null),
    date,
    extraFields,
    notes,
    plainFallback:
      lines.join('\n') || cleanedPrefix || 'Không thể kết nối tới máy chủ WAVE ROLEPLAY.',
  };
}

interface Props {
  state: ConnectionModalState;
  onCancel: () => void;
  onClose: () => void;
  onRetry: () => void;
}

export function ConnectionOverlay({ state, onCancel, onClose, onRetry }: Props) {
  const [sceneIdx, setSceneIdx] = useState(0);
  const [tipIdx, setTipIdx] = useState(0);

  const parsed = useMemo(
    () => parseServerNotice(state.cardText || state.message),
    [state.cardText, state.message]
  );

  // Rotate atmospheric artwork & RP tips while connecting
  useEffect(() => {
    if (state.phase !== 'connecting') return;
    const t1 = window.setInterval(() => {
      setSceneIdx((prev) => (prev + 1) % CONNECT_SCENES.length);
    }, 5500);
    const t2 = window.setInterval(() => {
      setTipIdx((prev) => (prev + 1) % RP_LOADING_TIPS.length);
    }, 4500);
    return () => {
      window.clearInterval(t1);
      window.clearInterval(t2);
    };
  }, [state.phase]);

  if (state.phase === 'idle') return null;

  const pct =
    state.total > 0
      ? Math.min(100, Math.max(8, Math.round((state.count / state.total) * 100)))
      : 28;

  const currentStage = pct >= 85 ? 3 : pct >= 35 ? 2 : 1;

  const isAlertPhase = state.phase === 'failed' || state.phase === 'warning';
  const accentMode: 'cobalt' | 'rose' | 'amber' =
    isAlertPhase && parsed.kind === 'ban'
      ? 'rose'
      : isAlertPhase && (parsed.kind === 'kick' || parsed.kind === 'timeout')
        ? 'amber'
        : state.phase === 'card'
          ? 'amber'
          : 'cobalt';

  const bannerImage =
    state.phase === 'connecting'
      ? CONNECT_SCENES[sceneIdx].image
      : accentMode === 'rose' || accentMode === 'amber'
        ? './art/news-patrol.jpg'
        : './art/hero-city.jpg';

  const bannerBadge =
    state.phase === 'connecting'
      ? CONNECT_SCENES[sceneIdx].tag
      : parsed.kind === 'ban'
        ? 'SYSTEM // BAN DOSSIER'
        : parsed.kind === 'kick'
          ? 'SYSTEM // DISCONNECTED'
          : parsed.kind === 'timeout'
            ? 'NETWORK // TIMED OUT'
            : 'WAVE ROLEPLAY // NOTICE';

  const topBorderClass =
    accentMode === 'rose'
      ? 'border-t-rose-600'
      : accentMode === 'amber'
        ? 'border-t-amber-500'
        : 'border-t-cobalt-600';

  const badgeBgClass =
    accentMode === 'rose'
      ? 'bg-rose-600 text-white'
      : accentMode === 'amber'
        ? 'bg-amber-600 text-black font-bold'
        : 'bg-cobalt-700 text-white';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0e14]/82 backdrop-blur-md p-6 animate-enter"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`smoke-glass tactical-corners relative w-full max-w-[660px] border-t-2 overflow-hidden ${topBorderClass}`}
      >
        {/* Top Cinematic Artwork Banner Header */}
        <div className="relative h-40 overflow-hidden border-b border-white/10">
          <img
            key={bannerImage}
            src={bannerImage}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover object-center animate-ken-burns"
          />
          <div
            className={`absolute inset-0 ${
              accentMode === 'rose'
                ? 'bg-gradient-to-t from-[#161920] via-rose-950/55 to-black/40'
                : accentMode === 'amber'
                  ? 'bg-gradient-to-t from-[#161920] via-amber-950/45 to-black/40'
                  : 'bg-gradient-to-t from-[#161920] via-[#131822]/55 to-black/35'
            }`}
          />
          <div className="absolute inset-0 film-grain pointer-events-none" />

          {/* Top Banner Strip: Tag + Close / Percentage */}
          <div className="absolute top-4 left-5 right-5 flex items-center justify-between gap-3">
            <span
              className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-[0.22em] ${badgeBgClass}`}
            >
              {bannerBadge}
            </span>

            {state.phase === 'connecting' ? (
              <span className="px-3 py-1 bg-black/65 border border-white/15 font-mono text-xs tabular-nums text-cobalt-400 font-semibold">
                {pct}%
              </span>
            ) : (
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng thông báo"
                className="p-2 bg-black/65 border border-white/15 text-slate-300 hover:text-white hover:border-cobalt-500 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Bottom-Left Banner Identity */}
          <div className="absolute bottom-4 left-5 right-5 flex items-end justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <WaveEmblem className="w-12 h-12 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] font-mono uppercase tracking-[0.24em] text-slate-300">
                  {state.phase === 'connecting'
                    ? 'ĐANG KẾT NỐI MÁY CHỦ'
                    : parsed.kind === 'ban'
                      ? 'LỆNH KHÓA TÀI KHOẢN'
                      : parsed.kind === 'kick'
                        ? 'THÔNG BÁO NGẮT KẾT NỐI'
                        : 'THÔNG BÁO HỆ THỐNG'}
                </p>
                <h2 className="font-display text-2xl tracking-[0.08em] text-white leading-tight truncate">
                  {state.serverName || 'WAVE ROLEPLAY'}
                </h2>
              </div>
            </div>

            {state.phase === 'connecting' && (
              <div className="hidden sm:flex items-center gap-1.5">
                {CONNECT_SCENES.map((s, idx) => (
                  <span
                    key={s.tag}
                    className={`h-1 transition-all duration-300 ${
                      idx === sceneIdx ? 'w-6 bg-cobalt-500' : 'w-2 bg-white/25'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Body Content */}
        <div className="p-6 bg-[#151921]/92">
          {/* CONNECTING PHASE */}
          {state.phase === 'connecting' && (
            <div className="space-y-5">
              {/* 3-Step Tactical Stage Indicator */}
              <div className="grid grid-cols-3 gap-2">
                {[
                  { step: 1, code: '01', label: 'XÁC THỰC' },
                  { step: 2, code: '02', label: 'TẢI TÀI NGUYÊN' },
                  { step: 3, code: '03', label: 'VÀO THÀNH PHỐ' },
                ].map((item) => {
                  const done = currentStage > item.step;
                  const active = currentStage === item.step;
                  return (
                    <div
                      key={item.code}
                      className={`px-3 py-2 border text-[10px] font-mono uppercase tracking-[0.16em] flex items-center justify-between ${
                        active
                          ? 'bg-cobalt-900/40 border-cobalt-500/70 text-white'
                          : done
                            ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                            : 'bg-smoke-950/60 border-white/10 text-slate-500'
                      }`}
                    >
                      <span>
                        {item.code} {item.label}
                      </span>
                      <span
                        className={`w-1.5 h-1.5 ${
                          active
                            ? 'bg-cobalt-400 animate-pulse'
                            : done
                              ? 'bg-emerald-400'
                              : 'bg-slate-600'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Live Status Message */}
              <div className="smoke-glass-dark border-l-2 border-l-cobalt-600 px-4 py-3.5 flex items-center gap-3.5">
                <Loader2 className="w-4 h-4 text-cobalt-400 animate-spin shrink-0" />
                <p className="text-sm font-medium text-slate-100 leading-relaxed break-words flex-1">
                  {state.message || 'Đang tải tài nguyên thành phố WAVE ROLEPLAY...'}
                </p>
                {state.total > 0 && (
                  <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                    {state.count}/{state.total}
                  </span>
                )}
              </div>

              {/* Sharp Kinetic Progress Track */}
              <div className="space-y-2">
                <div className="relative w-full h-2.5 bg-smoke-950 border border-white/10 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-cobalt-800 via-cobalt-600 to-cobalt-400 transition-all duration-300 shadow-cobalt"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              {/* Bottom Tip + Cancel Button */}
              <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-4">
                <p className="text-xs text-slate-400 leading-snug flex-1">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-cobalt-400 mr-2">
                    TIP //
                  </span>
                  {RP_LOADING_TIPS[tipIdx]}
                </p>

                {state.cancelable && (
                  <button
                    type="button"
                    onClick={onCancel}
                    className="shrink-0 px-4 py-2.5 border border-white/15 bg-smoke-900/90 hover:border-rose-500/60 hover:bg-rose-950/35 text-xs font-semibold uppercase tracking-widest text-slate-200 hover:text-rose-200 transition cursor-pointer"
                  >
                    Hủy kết nối
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ALERT / BAN / KICK / TIMEOUT / ERROR PHASES */}
          {isAlertPhase && (
            <div className="space-y-5">
              {/* Alert Title Strip */}
              <div
                className={`flex items-center gap-3.5 p-4 border border-l-2 ${
                  parsed.kind === 'ban'
                    ? 'bg-rose-950/40 border-rose-500/35 border-l-rose-500'
                    : parsed.kind === 'kick' || parsed.kind === 'timeout'
                      ? 'bg-amber-950/35 border-amber-500/35 border-l-amber-500'
                      : 'bg-rose-950/35 border-rose-500/35 border-l-rose-500'
                }`}
              >
                <div
                  className={`w-10 h-10 flex items-center justify-center shrink-0 border ${
                    parsed.kind === 'ban'
                      ? 'bg-rose-500/20 border-rose-500/45 text-rose-400'
                      : parsed.kind === 'kick'
                        ? 'bg-amber-500/20 border-amber-500/45 text-amber-400'
                        : parsed.kind === 'timeout'
                          ? 'bg-amber-500/20 border-amber-500/45 text-amber-400'
                          : 'bg-rose-500/20 border-rose-500/45 text-rose-400'
                  }`}
                >
                  {parsed.kind === 'ban' ? (
                    <Ban className="w-5 h-5" />
                  ) : parsed.kind === 'kick' ? (
                    <UserX className="w-5 h-5" />
                  ) : parsed.kind === 'timeout' ? (
                    <WifiOff className="w-5 h-5" />
                  ) : (
                    <ShieldAlert className="w-5 h-5" />
                  )}
                </div>

                <div className="min-w-0">
                  <h3
                    className={`font-display text-sm tracking-[0.08em] ${
                      parsed.kind === 'ban' || parsed.kind === 'error'
                        ? 'text-rose-300'
                        : 'text-amber-300'
                    }`}
                  >
                    {parsed.heading}
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5">{parsed.subtitle}</p>
                </div>
              </div>

              {/* Reason / Detail Box */}
              <div
                className={`smoke-glass-dark border-l-2 p-4 ${
                  parsed.kind === 'ban'
                    ? 'border-l-rose-500'
                    : parsed.kind === 'kick'
                      ? 'border-l-amber-500'
                      : 'border-l-cobalt-600'
                }`}
              >
                <p
                  className={`text-[10px] font-mono uppercase tracking-[0.22em] mb-1.5 ${
                    parsed.kind === 'ban'
                      ? 'text-rose-400'
                      : parsed.kind === 'kick'
                        ? 'text-amber-400'
                        : 'text-cobalt-400'
                  }`}
                >
                  {parsed.kind === 'ban'
                    ? 'LÝ DO KHÓA TÀI KHOẢN'
                    : parsed.kind === 'kick'
                      ? 'LÝ DO BỊ KICK'
                      : 'CHI TIẾT THÔNG BÁO'}
                </p>
                <p className="text-sm font-semibold text-white whitespace-pre-wrap break-words leading-relaxed">
                  {parsed.reason || parsed.plainFallback}
                </p>
              </div>

              {/* Structured Ban Metadata Grid */}
              {parsed.kind === 'ban' && (parsed.banId || parsed.expires || parsed.date) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {parsed.banId && (
                    <div className="smoke-glass-dark p-3.5 flex items-center gap-3">
                      <Hash className="w-4 h-4 text-cobalt-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                          MÃ BAN (BAN ID)
                        </p>
                        <p className="text-sm font-mono font-semibold text-cobalt-400 tracking-widest">
                          {parsed.banId}
                        </p>
                      </div>
                    </div>
                  )}

                  {parsed.expires && (
                    <div className="smoke-glass-dark p-3.5 flex items-center gap-3">
                      <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                          THỜI HẠN CÒN LẠI
                        </p>
                        <p className="text-sm font-semibold text-white truncate">
                          {parsed.expires}
                        </p>
                      </div>
                    </div>
                  )}

                  {parsed.date && (
                    <div className="smoke-glass-dark p-3.5 flex items-center gap-3 sm:col-span-2">
                      <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                          THỜI ĐIỂM KHÓA
                        </p>
                        <p className="text-xs font-mono text-slate-200">{parsed.date}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {parsed.notes.length > 0 && parsed.reason && (
                <div className="bg-cobalt-950/40 border border-cobalt-600/35 px-4 py-3 text-xs text-slate-300 leading-relaxed break-words">
                  {parsed.notes.join(' • ')}
                </div>
              )}

              {/* Action Footer */}
              <div className="pt-3 border-t border-white/10 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 border border-white/15 bg-smoke-900/90 text-xs font-semibold uppercase tracking-widest text-slate-300 hover:text-white hover:border-white/35 transition cursor-pointer"
                >
                  Đóng
                </button>
                {parsed.kind !== 'ban' && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="cobalt-cta px-6 py-2.5 text-xs font-semibold uppercase tracking-widest text-white flex items-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Vào lại thành phố
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ADAPTIVE CARD PHASE */}
          {state.phase === 'card' && (
            <div className="space-y-5">
              <div className="flex items-start gap-3.5 bg-amber-950/35 border border-amber-500/35 border-l-2 border-l-amber-500 p-4 overflow-hidden">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1.5 min-w-0 flex-1">
                  <h3 className="font-display text-sm text-amber-300">THÔNG BÁO TỪ MÁY CHỦ</h3>
                  <p className="text-sm text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                    {state.cardText || state.message}
                  </p>
                </div>
              </div>
              <div className="pt-3 border-t border-white/10 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-4 py-2.5 border border-white/15 bg-smoke-900 text-xs font-semibold uppercase tracking-widest text-slate-300 hover:text-white transition cursor-pointer"
                >
                  Hủy kết nối
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="cobalt-cta px-6 py-2.5 text-xs font-semibold uppercase tracking-widest text-white cursor-pointer"
                >
                  Đã hiểu
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
