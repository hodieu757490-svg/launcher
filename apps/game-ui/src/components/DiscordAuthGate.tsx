import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Power,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {
  AuthResponse,
  checkDiscordBrowserPoll,
  confirmLocalDiscord,
  DetectedDiscordAccount,
  detectLocalDiscord,
  startDiscordBrowserPoll,
} from '../lib/api';
import { exitWaveClient, openExternalUrl } from '../lib/cfx';
import { BlueDotField } from './BlueDotField';
import { DiscordIcon, WaveEmblem } from './Icons';

interface Props {
  backendUrl: string;
  onAuthenticated: (auth: AuthResponse) => void;
}

export function DiscordAuthGate({ backendUrl, onAuthenticated }: Props) {
  const [scanning, setScanning] = useState(true);
  const [detected, setDetected] = useState<DetectedDiscordAccount | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [browserPolling, setBrowserPolling] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setBrowserPolling(false);
  }, []);

  const scanLocalDiscord = useCallback(async () => {
    setScanning(true);
    setErrorMsg(null);
    try {
      const account = await detectLocalDiscord(backendUrl);
      setDetected(account);
    } catch (err) {
      setDetected(null);
      setErrorMsg(
        err instanceof Error
          ? `Không thể kết nối máy chủ xác thực: ${err.message}`
          : 'Không thể kết nối máy chủ xác thực WAVE ROLEPLAY'
      );
    } finally {
      setScanning(false);
    }
  }, [backendUrl]);

  useEffect(() => {
    scanLocalDiscord();
    return () => stopPolling();
  }, [scanLocalDiscord, stopPolling]);

  const handleConfirmLocal = async () => {
    if (!detected) return;
    setConfirming(true);
    setErrorMsg(null);
    try {
      const auth = await confirmLocalDiscord(backendUrl, detected);
      onAuthenticated(auth);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Xác nhận Discord thất bại');
    } finally {
      setConfirming(false);
    }
  };

  const handleBrowserLogin = async () => {
    stopPolling();
    setErrorMsg(null);
    setBrowserPolling(true);
    try {
      const { poll_id, url } = await startDiscordBrowserPoll(backendUrl);
      openExternalUrl(url);

      let attempts = 0;
      pollTimerRef.current = window.setInterval(async () => {
        attempts += 1;
        if (attempts > 160) {
          stopPolling();
          setErrorMsg('Hết thời gian chờ xác minh Discord trên trình duyệt. Vui lòng thử lại.');
          return;
        }
        try {
          const res = await checkDiscordBrowserPoll(backendUrl, poll_id);
          if (res.status === 'completed' && res.token && res.user) {
            stopPolling();
            onAuthenticated({ token: res.token, user: res.user });
          }
        } catch {
          // Keep polling while browser completes OAuth2
        }
      }, 1500);
    } catch (err) {
      stopPolling();
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể mở trang xác minh Discord'
      );
    }
  };

  return (
    <div className="relative w-full h-full smoke-backdrop flex flex-col justify-between overflow-hidden">
      <BlueDotField />

      {/* Minimal Sharp Header */}
      <header className="relative z-10 smoke-bar flex items-center justify-between px-8 py-4 border-b">
        <div className="flex items-center gap-3.5">
          <WaveEmblem className="w-10 h-10" />
          <div className="border-l-2 border-cobalt-700 pl-3.5">
            <h1 className="font-display text-lg tracking-[0.12em] text-white leading-none">
              WAVE ROLEPLAY
            </h1>
            <p className="mt-1 text-[10px] font-mono uppercase tracking-[0.24em] text-slate-400">
              OFFICIAL CLIENT • XÁC MINH DISCORD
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
              XÁC MINH TÀI KHOẢN DISCORD
            </span>
            <h2 className="font-display text-2xl md:text-3xl tracking-[0.06em] text-white">
              WAVE ROLEPLAY
            </h2>
            <p className="mt-2 text-sm text-slate-300 max-w-sm leading-relaxed">
              Xác nhận tài khoản Discord để đồng bộ nhân vật, Role Whitelist và vào thẳng thành phố.
            </p>
          </div>

          {errorMsg && (
            <div className="mb-5 flex items-start gap-3 bg-rose-950/40 border border-rose-500/40 border-l-2 border-l-rose-500 px-4 py-3 text-xs text-rose-200">
              <WifiOff className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {scanning ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-200">
              <Loader2 className="w-7 h-7 text-cobalt-400 animate-spin" />
              <p className="text-xs font-mono uppercase tracking-widest text-slate-300">
                Đang quét ứng dụng Discord trên máy...
              </p>
            </div>
          ) : detected ? (
            <div className="space-y-5">
              <div className="smoke-glass-dark border-l-2 border-l-cobalt-600 p-5">
                <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-cobalt-400 mb-4">
                  Đây có phải tài khoản Discord của bạn không?
                </p>

                <div className="flex items-center gap-4">
                  <div className="relative shrink-0">
                    {detected.avatar_url ? (
                      <img
                        src={detected.avatar_url}
                        alt={detected.global_name || detected.username}
                        className="w-16 h-16 object-cover border border-cobalt-600/60"
                      />
                    ) : (
                      <div className="w-16 h-16 bg-cobalt-900/50 border border-cobalt-600/50 flex items-center justify-center text-cobalt-400">
                        <DiscordIcon className="w-8 h-8" />
                      </div>
                    )}
                    <span className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-emerald-500 border-2 border-smoke-950" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="font-display text-xl text-white truncate">
                      {detected.global_name || detected.username}
                    </p>
                    <p className="text-sm text-cobalt-400 font-medium truncate">
                      @{detected.username}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 mt-1">
                      DISCORD ID: {detected.id}
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={confirming}
                onClick={handleConfirmLocal}
                className="cobalt-cta w-full py-4 px-6 font-display text-sm tracking-[0.14em] text-white flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-cobalt-400"
              >
                {confirming ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    ĐANG XÁC NHẬN...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    ĐÚNG, XÁC NHẬN TÀI KHOẢN NÀY
                  </>
                )}
              </button>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={scanLocalDiscord}
                  className="py-2.5 px-4 border border-white/15 bg-smoke-900/80 hover:border-cobalt-500/60 hover:bg-cobalt-900/25 text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-cobalt-400" />
                  Quét lại
                </button>
                <button
                  type="button"
                  onClick={handleBrowserLogin}
                  className="py-2.5 px-4 border border-white/15 bg-smoke-900/80 hover:border-cobalt-500/60 hover:bg-cobalt-900/25 text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-cobalt-400" />
                  Đổi tài khoản
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="smoke-glass-dark border-l-2 border-l-cobalt-700 p-5 text-center space-y-2">
                <div className="mx-auto w-12 h-12 bg-cobalt-900/40 border border-cobalt-600/40 flex items-center justify-center text-cobalt-400">
                  <DiscordIcon className="w-6 h-6" />
                </div>
                <h3 className="font-semibold text-sm text-white">
                  Chưa phát hiện ứng dụng Discord đang mở
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Hãy mở phần mềm Discord trên máy rồi bấm <strong>Quét lại</strong>, hoặc xác minh trực tiếp qua trình duyệt.
                </p>
              </div>

              <button
                type="button"
                onClick={handleBrowserLogin}
                disabled={browserPolling}
                className="cobalt-cta w-full py-3.5 px-6 font-display text-sm tracking-[0.12em] text-white flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-65"
              >
                {browserPolling ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    ĐANG CHỜ XÁC NHẬN TRÊN TRÌNH DUYỆT...
                  </>
                ) : (
                  <>
                    <DiscordIcon className="w-4 h-4" />
                    XÁC MINH DISCORD QUA TRÌNH DUYỆT
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={scanLocalDiscord}
                className="w-full py-2.5 px-4 border border-white/15 bg-smoke-900/80 hover:border-cobalt-500/60 text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-cobalt-400" />
                Quét lại Discord Desktop
              </button>
            </div>
          )}

          {browserPolling && (
            <div className="mt-4 flex items-center justify-between bg-cobalt-950/60 border border-cobalt-600/40 px-4 py-2.5 text-xs text-slate-200">
              <span className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cobalt-400" />
                Hãy bấm Authorize trên trình duyệt để hoàn tất...
              </span>
              <button
                type="button"
                onClick={stopPolling}
                className="text-cobalt-400 hover:text-white uppercase font-mono text-[11px] cursor-pointer"
              >
                Hủy
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Clean Minimal Footer (Zero technical URLs/IPs) */}
      <footer className="relative z-10 smoke-bar px-8 py-3 border-t flex items-center justify-between text-[11px] font-mono uppercase tracking-widest text-slate-400">
        <span>WAVE ROLEPLAY • OFFICIAL CLIENT</span>
        <span>© 2026 WAVE ROLEPLAY</span>
      </footer>
    </div>
  );
}
