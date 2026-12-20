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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020611]/85 backdrop-blur-md p-6 animate-enter"
      role="dialog"
      aria-modal="true"
    >
      <div className="wave-glass relative w-full max-w-xl rounded-2xl p-7 border border-sky-400/25">
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-sky-400/15">
          <div className="flex items-center gap-3.5">
            <WaveEmblem className="w-11 h-11" />
            <div>
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-sky-400">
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
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-sky-500/15 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {state.phase === 'connecting' && (
          <div className="py-6 space-y-5">
            <div className="flex items-center gap-3.5 text-sky-200">
              <Loader2 className="w-6 h-6 text-sky-400 animate-spin shrink-0" />
              <p className="text-base font-medium leading-relaxed">
                {state.message || 'Đang xác thực vé Ed25519 và kết nối vào thành phố WAVE ROLEPLAY...'}
              </p>
            </div>

            <div className="w-full h-2.5 rounded-full bg-slate-900/90 border border-sky-500/20 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-600 via-sky-400 to-cyan-300 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-xs font-mono text-slate-400">
              <span>WAVE CLIENT PROTOCOL</span>
              <span>{state.total > 0 ? `${state.count} / ${state.total}` : 'HANDSHAKING'}</span>
            </div>

            {state.cancelable && (
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-4 py-2 rounded-xl border border-slate-700 bg-slate-900/80 text-sm font-medium text-slate-300 hover:text-white hover:border-sky-400/40 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  Hủy kết nối
                </button>
              </div>
            )}
          </div>
        )}

        {state.phase === 'failed' && (
          <div className="py-6 space-y-6">
            <div className="flex items-start gap-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 p-4">
              <ShieldAlert className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="font-display text-base tracking-wide text-rose-300">
                  KẾT NỐI KHÔNG THÀNH CÔNG
                </h3>
                <p className="text-sm text-slate-200 leading-relaxed break-words">
                  {state.message || 'Không thể kết nối tới máy chủ WAVE ROLEPLAY.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 items-center gap-2 py-2 px-3 rounded-xl bg-[#040a18]/90 border border-sky-500/15 text-center">
              <div className="flex flex-col items-center gap-1.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                  <UserCheck className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-mono text-slate-300">BẠN</span>
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <WaveEmblem className="w-10 h-10" />
                <span className="text-[11px] font-mono text-sky-400 font-semibold">
                  WAVE ROLEPLAY
                </span>
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
                  <Server className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-mono text-slate-300">MÁY CHỦ</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900/80 text-sm font-medium text-slate-300 hover:text-white hover:border-slate-500 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={onRetry}
                className="wave-cta px-5 py-2.5 rounded-xl text-sm font-semibold text-white flex items-center gap-2 cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-300"
              >
                <RefreshCw className="w-4 h-4" />
                Thử kết nối lại
              </button>
            </div>
          </div>
        )}

        {(state.phase === 'warning' || state.phase === 'card') && (
          <div className="py-6 space-y-5">
            <div className="flex items-start gap-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 p-4">
              <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h3 className="font-display text-base text-amber-300">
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
                  className="px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-900/80 text-sm font-medium text-slate-300 hover:text-white transition cursor-pointer"
                >
                  Hủy kết nối
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="wave-cta px-5 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer"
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
