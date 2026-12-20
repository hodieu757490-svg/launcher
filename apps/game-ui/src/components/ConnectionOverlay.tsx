import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Ban,
  Calendar,
  Clock,
  Hash,
  Loader2,
  RefreshCw,
  Server,
  ShieldAlert,
  UserCheck,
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
    // Match "[txAdmin] You have been kicked: <reason>" or "You have been kicked: <reason>"
    const kickMatch = line.match(/(?:you have been kicked|kicked from this server|bị kick)[:\s-]+(.+)/i);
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
      : 'TÀI KHOẢN ĐANG BỊ TẠM KHÓA (BANNED)';
    subtitle = 'Quyền truy cập vào máy chủ WAVE ROLEPLAY hiện đang bị hạn chế.';
  } else if (isKick) {
    finalHeading = 'BẠN ĐÃ BỊ KICK KHỎI THÀNH PHỐ';
    subtitle = 'Quản trị viên hoặc hệ thống máy chủ đã ngắt kết nối phiên chơi của bạn.';
  } else if (isTimeout) {
    finalHeading = 'MẤT KẾT NỐI TỚI MÁY CHỦ (TIMED OUT)';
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
  const parsed = useMemo(
    () => parseServerNotice(state.cardText || state.message),
    [state.cardText, state.message]
  );

  if (state.phase === 'idle') return null;

  const pct =
    state.total > 0
      ? Math.min(100, Math.max(6, Math.round((state.count / state.total) * 100)))
      : 35;

  const isAlertPhase = state.phase === 'failed' || state.phase === 'warning';
  const topBorderClass =
    isAlertPhase && parsed.kind === 'ban'
      ? 'border-t-rose-600'
      : isAlertPhase && (parsed.kind === 'kick' || parsed.kind === 'timeout')
        ? 'border-t-amber-500'
        : 'border-t-cobalt-700';

  const headerTag =
    isAlertPhase && parsed.kind === 'ban'
      ? 'WAVE ROLEPLAY • THÔNG BÁO XỬ PHẠT (BAN)'
      : isAlertPhase && parsed.kind === 'kick'
        ? 'WAVE ROLEPLAY • THÔNG BÁO KICK'
        : isAlertPhase && parsed.kind === 'timeout'
          ? 'WAVE ROLEPLAY • MẤT KẾT NỐI'
          : 'WAVE ROLEPLAY • KẾT NỐI MÁY CHỦ';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d1015]/88 backdrop-blur-md p-6 animate-enter"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`smoke-glass tactical-corners relative w-full max-w-xl p-7 border-t-2 overflow-hidden ${topBorderClass}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-white/10">
          <div className="flex items-center gap-3.5 min-w-0">
            <WaveEmblem className="w-11 h-11 shrink-0" />
            <div className="min-w-0">
              <p
                className={`text-[10px] font-mono uppercase tracking-[0.22em] ${
                  isAlertPhase && parsed.kind === 'ban'
                    ? 'text-rose-400'
                    : isAlertPhase && (parsed.kind === 'kick' || parsed.kind === 'timeout')
                      ? 'text-amber-400'
                      : 'text-cobalt-400'
                }`}
              >
                {headerTag}
              </p>
              <h2 className="font-display text-xl tracking-wide text-white truncate">
                {state.serverName || 'WAVE ROLEPLAY'}
              </h2>
            </div>
          </div>

          {state.phase !== 'connecting' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng thông báo"
              className="p-2 border border-white/10 text-slate-400 hover:text-white hover:border-cobalt-500/60 hover:bg-cobalt-700/20 transition cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Connecting Progress */}
        {state.phase === 'connecting' && (
          <div className="py-6 space-y-5">
            <div className="flex items-center gap-3.5 text-slate-100">
              <Loader2 className="w-5 h-5 text-cobalt-400 animate-spin shrink-0" />
              <p className="text-sm font-medium leading-relaxed break-words">
                {state.message || 'Đang xác thực tài khoản và kết nối vào thành phố WAVE ROLEPLAY...'}
              </p>
            </div>

            <div className="w-full h-2 bg-smoke-950 border border-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cobalt-800 via-cobalt-600 to-cobalt-400 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-xs font-mono text-slate-400">
              <span>WAVE ROLEPLAY CLIENT</span>
              <span>{state.total > 0 ? `${state.count} / ${state.total}` : 'CONNECTING'}</span>
            </div>

            {state.cancelable && (
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-4 py-2 border border-white/15 bg-smoke-900/90 text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-white hover:border-cobalt-500/60 transition cursor-pointer"
                >
                  Hủy kết nối
                </button>
              </div>
            )}
          </div>
        )}

        {/* Structured Ban / Kick / Timeout / Error Notice */}
        {isAlertPhase && (
          <div className="py-6 space-y-5">
            {parsed.kind === 'ban' && (
              <div className="space-y-4">
                <div className="flex items-center gap-3.5 bg-rose-950/45 border border-rose-500/40 border-l-2 border-l-rose-500 p-4">
                  <div className="w-10 h-10 bg-rose-500/20 border border-rose-500/45 flex items-center justify-center text-rose-400 shrink-0">
                    <Ban className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-sm tracking-[0.08em] text-rose-300">
                      {parsed.heading}
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">{parsed.subtitle}</p>
                  </div>
                </div>

                {parsed.reason && (
                  <div className="smoke-glass-dark border-l-2 border-l-rose-500 p-4">
                    <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-rose-400 mb-1.5">
                      LÝ DO KHÓA TÀI KHOẢN
                    </p>
                    <p className="text-base font-semibold text-white break-words leading-snug">
                      {parsed.reason}
                    </p>
                  </div>
                )}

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

                  {parsed.extraFields.map((f) => (
                    <div key={f.key} className="smoke-glass-dark p-3.5 sm:col-span-2">
                      <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                        {f.label}
                      </p>
                      <p className="text-xs text-slate-200 mt-0.5 break-words">{f.value}</p>
                    </div>
                  ))}
                </div>

                {parsed.notes.length > 0 && (
                  <div className="bg-cobalt-950/40 border border-cobalt-600/35 px-4 py-3 text-xs text-slate-300 leading-relaxed break-words">
                    {parsed.notes.join(' • ')}
                  </div>
                )}
              </div>
            )}

            {parsed.kind === 'kick' && (
              <div className="space-y-4">
                <div className="flex items-center gap-3.5 bg-amber-950/40 border border-amber-500/40 border-l-2 border-l-amber-500 p-4">
                  <div className="w-10 h-10 bg-amber-500/20 border border-amber-500/45 flex items-center justify-center text-amber-400 shrink-0">
                    <UserX className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-sm tracking-[0.08em] text-amber-300">
                      {parsed.heading}
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">{parsed.subtitle}</p>
                  </div>
                </div>

                <div className="smoke-glass-dark border-l-2 border-l-amber-500 p-4">
                  <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-amber-400 mb-1.5">
                    LÝ DO BỊ KICK
                  </p>
                  <p className="text-base font-semibold text-white break-words leading-snug">
                    {parsed.reason || parsed.plainFallback}
                  </p>
                </div>

                {parsed.notes.length > 0 && parsed.reason && (
                  <div className="bg-smoke-900/70 border border-white/10 px-4 py-3 text-xs text-slate-300 break-words">
                    {parsed.notes.join(' • ')}
                  </div>
                )}
              </div>
            )}

            {parsed.kind === 'timeout' && (
              <div className="space-y-4">
                <div className="flex items-center gap-3.5 bg-amber-950/35 border border-amber-500/35 border-l-2 border-l-amber-500 p-4">
                  <div className="w-10 h-10 bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                    <WifiOff className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-sm tracking-[0.08em] text-amber-300">
                      {parsed.heading}
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">{parsed.subtitle}</p>
                  </div>
                </div>

                <div className="smoke-glass-dark border-l-2 border-l-cobalt-600 p-4">
                  <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-cobalt-400 mb-1.5">
                    CHI TIẾT LỖI KẾT NỐI
                  </p>
                  <p className="text-sm text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                    {parsed.plainFallback}
                  </p>
                </div>
              </div>
            )}

            {parsed.kind === 'error' && (
              <>
                <div className="flex items-start gap-3.5 bg-rose-950/35 border border-rose-500/35 border-l-2 border-l-rose-500 p-4 overflow-hidden">
                  <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <h3 className="font-display text-sm tracking-wider text-rose-300">
                      {parsed.heading}
                    </h3>
                    <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                      {parsed.reason || parsed.plainFallback}
                    </p>
                  </div>
                </div>

                {state.phase === 'failed' && (
                  <div className="grid grid-cols-3 items-center gap-2 py-3 px-4 smoke-glass-dark text-center">
                    <div className="flex flex-col items-center gap-1.5">
                      <div className="w-10 h-10 bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                        <UserCheck className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-mono text-slate-300">BẠN</span>
                    </div>
                    <div className="flex flex-col items-center gap-1.5">
                      <WaveEmblem className="w-10 h-10" />
                      <span className="text-[11px] font-mono text-cobalt-400 font-semibold">
                        WAVE ROLEPLAY
                      </span>
                    </div>
                    <div className="flex flex-col items-center gap-1.5">
                      <div className="w-10 h-10 bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
                        <Server className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-mono text-slate-300">MÁY CHỦ</span>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 border border-white/15 bg-smoke-900/90 text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-white hover:border-white/30 transition cursor-pointer"
              >
                Đóng
              </button>
              {parsed.kind !== 'ban' && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="cobalt-cta px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  Vào lại thành phố
                </button>
              )}
            </div>
          </div>
        )}

        {/* Adaptive Card Notice */}
        {state.phase === 'card' && (
          <div className="py-6 space-y-5">
            <div className="flex items-start gap-3.5 bg-amber-950/35 border border-amber-500/35 border-l-2 border-l-amber-500 p-4 overflow-hidden">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5 min-w-0 flex-1">
                <h3 className="font-display text-sm text-amber-300">THÔNG BÁO TỪ MÁY CHỦ</h3>
                <p className="text-sm text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                  {state.cardText || state.message}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2.5 border border-white/15 bg-smoke-900 text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-white transition cursor-pointer"
              >
                Hủy kết nối
              </button>
              <button
                type="button"
                onClick={onClose}
                className="cobalt-cta px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-white cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
