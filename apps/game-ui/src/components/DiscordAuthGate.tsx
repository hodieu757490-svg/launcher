import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  Power,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {
  AuthResponse,
  checkDiscordBrowserPoll,
  startDiscordBrowserPoll,
} from '../lib/api';
import { exitWaveClient, openExternalUrl } from '../lib/cfx';
import { BlueDotField } from './BlueDotField';
import { DiscordIcon, WaveEmblem } from './Icons';

interface Props {
  backendUrl: string;
  onAuthenticated: (auth: AuthResponse) => void;
}

/**
 * 100% Official Discord OAuth2 Authentication Gate (VPS & Cybercafe ready).
 * Never trusts client-supplied Discord IDs; verified server-side with DISCORD_CLIENT_SECRET.
 */
export function DiscordAuthGate({ backendUrl, onAuthenticated }: Props) {
  const [polling, setPolling] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setPolling(false);
  }, []);

  useEffect(() => {
    return () => stopPolling();
  }, [stopPolling]);

  const handleDiscordOAuth = async () => {
    stopPolling();
    setErrorMsg(null);
    setPolling(true);
    try {
      const { poll_id, url } = await startDiscordBrowserPoll(backendUrl);
      openExternalUrl(url);

      let attempts = 0;
      pollTimerRef.current = window.setInterval(async () => {
        attempts += 1;
        if (attempts > 160) {
          stopPolling();
          setErrorMsg('Hết thời gian chờ xác minh Discord trên trình duyệt. Vui lòng bấm thử lại.');
          return;
        }
        try {
          const res = await checkDiscordBrowserPoll(backendUrl, poll_id);
          if (res.status === 'completed' && res.token && res.user) {
            stopPolling();
            onAuthenticated({ token: res.token, user: res.user });
          }
        } catch {
          // Keep polling while user authorizes on Discord
        }
      }, 1500);
    } catch (err) {
      stopPolling();
      setErrorMsg(
        err instanceof Error
          ? `Không thể kết nối máy chủ xác thực: ${err.message}`
          : 'Không thể mở trang xác minh Discord'
      );
    }
  };

  return (
    <div className="relative w-full h-full smoke-backdrop flex flex-col justify-between overflow-hidden">
      <BlueDotField />

      {/* Minimal Sharp Header (safe top offset below FPS telemetry bar) */}
      <header className="relative z-10 smoke-bar flex items-center justify-between px-8 pt-6 pb-3 min-h-[82px] border-b">
        <div className="flex items-center gap-3.5">
          <WaveEmblem className="w-10 h-10" />
          <div className="border-l-2 border-cobalt-700 pl-3.5">
            <h1 className="font-display text-lg tracking-[0.12em] text-white leading-none">
              WAVE ROLEPLAY
            </h1>
            <p className="mt-1 text-[10px] font-mono uppercase tracking-[0.24em] text-slate-400">
              OFFICIAL CLIENT • XÁC MINH DISCORD OAUTH2
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={exitWaveClient}
          className="flex items-center gap-2 px-4 py-2 border border-white/15 bg-smoke-900/80 text-xs font-semibold uppercase tracking-widest text-slate-300 hover:text-rose-300 hover:border-rose-500/60 hover:bg-rose-950/35 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-cobalt-500"
        >
          <Power className="w-3.5 h-3.5" />
          Thoát Game
        </button>
      </header>

      {/* Center Verification Panel */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-6 py-8">
        <div className="smoke-glass tactical-corners w-full max-w-lg p-8 md:p-9 border-t-2 border-t-cobalt-700 animate-enter">
          <div className="flex flex-col items-center text-center mb-7">
            <WaveEmblem className="w-16 h-16 mb-4" />
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-cobalt-900/50 border border-cobalt-600/45 text-[10px] font-mono uppercase tracking-[0.22em] text-cobalt-400 mb-3">
              <ShieldCheck className="w-3.5 h-3.5" />
              XÁC THỰC DISCORD CHÍNH CHỦ
            </span>
            <h2 className="font-display text-2xl md:text-3xl tracking-[0.06em] text-white">
              WAVE ROLEPLAY
            </h2>
            <p className="mt-2.5 text-sm text-slate-300 max-w-sm leading-relaxed">
              Đăng nhập 1 lần qua trang chính thức của Discord để bảo vệ tài khoản, đồng bộ nhân vật và kiểm tra Role Whitelist.
            </p>
          </div>

          {errorMsg && (
            <div className="mb-5 flex items-start gap-3 bg-rose-950/40 border border-rose-500/40 border-l-2 border-l-rose-500 px-4 py-3 text-xs text-rose-200">
              <WifiOff className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed break-words">{errorMsg}</span>
            </div>
          )}

          <div className="space-y-4">
            <button
              type="button"
              onClick={handleDiscordOAuth}
              disabled={polling}
              className="cobalt-cta w-full py-4 px-6 font-display text-sm tracking-[0.14em] text-white flex items-center justify-center gap-3 cursor-pointer disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-cobalt-400"
            >
              {polling ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  ĐANG CHỜ BẤM AUTHORIZE TRÊN DISCORD...
                </>
              ) : (
                <>
                  <DiscordIcon className="w-5 h-5" />
                  XÁC MINH BẰNG DISCORD
                  <ExternalLink className="w-4 h-4 opacity-80" />
                </>
              )}
            </button>

            {polling && (
              <div className="flex items-center justify-between bg-cobalt-950/60 border border-cobalt-600/40 border-l-2 border-l-cobalt-500 px-4 py-3 text-xs text-slate-200">
                <span className="flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cobalt-400 shrink-0" />
                  Trình duyệt đã mở — hãy bấm <strong>Authorize</strong> rồi quay lại cửa sổ game.
                </span>
                <button
                  type="button"
                  onClick={stopPolling}
                  className="ml-3 text-cobalt-400 hover:text-white uppercase font-mono text-[11px] shrink-0 cursor-pointer"
                >
                  Hủy
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="smoke-glass-dark p-3.5 flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-cobalt-400 shrink-0" />
                <span className="text-xs text-slate-300 leading-snug">
                  Chống giả mạo OAuth2 chính chủ
                </span>
              </div>
              <div className="smoke-glass-dark p-3.5 flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-cobalt-400 shrink-0" />
                <span className="text-xs text-slate-300 leading-snug">
                  Tự nhớ phiên cho lần mở sau
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="relative z-10 smoke-bar pl-8 pr-40 py-3 border-t flex items-center justify-between text-[11px] font-mono uppercase tracking-widest text-slate-400">
        <span>WAVE ROLEPLAY • OFFICIAL CLIENT</span>
        <span>© 2026 WAVE ROLEPLAY</span>
      </footer>
    </div>
  );
}
