import React from 'react';
import {
  AlertTriangle,
  Loader2,
  RefreshCw,
  Server,
  ShieldAlert,
  UserCheck,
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

interface Props {
  state: ConnectionModalState;
  onCancel: () => void;
  onClose: () => void;
  onRetry: () => void;
}

export function ConnectionOverlay({ state, onCancel, onClose, onRetry }: Props) {
  if (state.phase === 'idle') return null;

  const pct =
    state.total > 0
      ? Math.min(100, Math.max(6, Math.round((state.count / state.total) * 100)))
      : 35;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d1015]/85 backdrop-blur-md p-6 animate-enter"
      role="dialog"
      aria-modal="true"
    >
      <div className="smoke-glass tactical-corners relative w-full max-w-xl p-7 border-t-2 border-t-cobalt-700">
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-white/10">
          <div className="flex items-center gap-3.5">
            <WaveEmblem className="w-11 h-11" />
            <div>
              <p className="text-[11px] font-mono uppercase tracking-[0.22em] text-cobalt-400">
                WAVE ROLEPLAY • KẾT NỐI MÁY CHỦ
              </p>
              <h2 className="font-display text-xl tracking-wide text-white">
                {state.serverName || 'WAVE ROLEPLAY'}
              </h2>
            </div>
          </div>

          {state.phase !== 'connecting' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng thông báo"
              className="p-2 border border-white/10 text-slate-400 hover:text-white hover:border-cobalt-500/60 hover:bg-cobalt-700/20 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-cobalt-500"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {state.phase === 'connecting' && (
          <div className="py-6 space-y-5">
            <div className="flex items-center gap-3.5 text-slate-100">
              <Loader2 className="w-5 h-5 text-cobalt-400 animate-spin shrink-0" />
              <p className="text-sm font-medium leading-relaxed">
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
                  className="px-4 py-2 border border-white/15 bg-smoke-900/90 text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-white hover:border-cobalt-500/60 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-cobalt-500"
                >
                  Hủy kết nối
                </button>
              </div>
            )}
          </div>
        )}

        {state.phase === 'failed' && (
          <div className="py-6 space-y-6">
            <div className="flex items-start gap-3.5 bg-rose-950/35 border border-rose-500/35 border-l-2 border-l-rose-500 p-4">
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="font-display text-sm tracking-wider text-rose-300">
                  KẾT NỐI KHÔNG THÀNH CÔNG
                </h3>
                <p className="text-sm text-slate-200 leading-relaxed break-words">
                  {state.message || 'Không thể kết nối tới máy chủ WAVE ROLEPLAY.'}
                </p>
              </div>
            </div>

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

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 border border-white/15 bg-smoke-900/90 text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-white hover:border-white/30 transition cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={onRetry}
                className="cobalt-cta px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Thử kết nối lại
              </button>
            </div>
          </div>
        )}

        {(state.phase === 'warning' || state.phase === 'card') && (
          <div className="py-6 space-y-5">
            <div className="flex items-start gap-3.5 bg-amber-950/35 border border-amber-500/35 border-l-2 border-l-amber-500 p-4">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h3 className="font-display text-sm text-amber-300">
                  {state.phase === 'card' ? 'THÔNG BÁO TỪ MÁY CHỦ' : 'CẢNH BÁO HỆ THỐNG'}
                </h3>
                <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {state.cardText || state.message}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-3">
              {state.phase === 'card' && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-4 py-2.5 border border-white/15 bg-smoke-900 text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-white transition cursor-pointer"
                >
                  Hủy kết nối
                </button>
              )}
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
