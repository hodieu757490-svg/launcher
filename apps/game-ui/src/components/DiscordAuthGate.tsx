import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Power,
  RefreshCw,
  ShieldCheck,
  Sparkles,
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
import { DiscordIcon, OceanWaveDecor, WaveEmblem } from './Icons';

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
          ? `Không thể kết nối Backend (${backendUrl}): ${err.message}`
          : 'Không thể kết nối Backend WAVE ROLEPLAY'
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
          // Keep polling while browser finishes OAuth2 flow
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
    <div className="relative w-full h-full wave-backdrop flex flex-col justify-between overflow-hidden">
      <div className="wave-grid pointer-events-none absolute inset-0" />
      <OceanWaveDecor />

      {/* Minimal Top Bar */}
      <header className="relative z-10 flex items-center justify-between px-8 py-5 border-b border-sky-400/10 bg-[#040812]/55 backdrop-blur-md">
        <div className="flex items-center gap-3.5">
          <WaveEmblem className="w-11 h-11" />
          <div>
            <h1 className="font-display text-lg tracking-wider text-white leading-tight">
              WAVE ROLEPLAY
            </h1>
            <p className="text-[11px] font-mono uppercase tracking-[0.22em] text-sky-400">
              OFFICIAL GTA V CLIENT • DISCORD VERIFICATION
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={exitWaveClient}
          className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-700/80 bg-slate-900/70 text-xs font-semibold uppercase tracking-wider text-slate-300 hover:text-rose-300 hover:border-rose-500/40 hover:bg-rose-500/10 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400"
        >
          <Power className="w-4 h-4" />
          Thoát Game
        </button>
      </header>

      {/* Center Verification Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-6 py-8">
        <div className="wave-glass w-full max-w-lg rounded-3xl p-8 md:p-9 animate-enter">
          <div className="flex flex-col items-center text-center mb-7">
            <div className="relative mb-4">
              <div className="absolute -inset-2 rounded-2xl bg-sky-500/25 blur-xl" />
              <WaveEmblem className="relative w-16 h-16 rounded-2xl" />
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-500/15 border border-sky-400/30 text-[11px] font-mono uppercase tracking-[0.18em] text-sky-300 mb-3">
              <ShieldCheck className="w-3.5 h-3.5" />
              XÁC MINH TÀI KHOẢN DISCORD
            </span>
            <h2 className="font-display text-2xl md:text-3xl tracking-wide text-white">
              CHÀO MỪNG ĐẾN WAVE ROLEPLAY
            </h2>
            <p className="mt-2 text-sm text-slate-300 max-w-md leading-relaxed">
              Không cần đăng ký tài khoản rườm rà — chỉ cần xác nhận Discord để kiểm tra Role Whitelist và vào thẳng thành phố.
            </p>
          </div>

          {errorMsg && (
            <div className="mb-5 flex items-start gap-3 rounded-xl bg-rose-500/12 border border-rose-500/35 px-4 py-3 text-sm text-rose-200">
              <WifiOff className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-snug">{errorMsg}</span>
            </div>
          )}

          {scanning ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-sky-200">
              <Loader2 className="w-8 h-8 text-sky-400 animate-spin" />
              <p className="text-sm font-medium">
                Đang tự động quét ứng dụng Discord trên máy của bạn...
              </p>
            </div>
          ) : detected ? (
            <div className="space-y-5">
              <div className="rounded-2xl bg-[#040a18]/90 border border-sky-400/25 p-5">
                <p className="text-xs font-mono uppercase tracking-[0.18em] text-sky-400 mb-3.5 text-center">
                  Đây có phải tài khoản Discord của bạn không?
                </p>

                <div className="flex items-center gap-4">
                  <div className="relative shrink-0">
                    {detected.avatar_url ? (
                      <img
                        src={detected.avatar_url}
                        alt={detected.global_name || detected.username}
                        className="w-16 h-16 rounded-2xl object-cover ring-2 ring-sky-400/60 shadow-glow"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-2xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300">
                        <DiscordIcon className="w-8 h-8" />
                      </div>
                    )}
                    <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-emerald-400 ring-2 ring-[#040a18]" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xl text-white truncate">
                        {detected.global_name || detected.username}
                      </span>
                      <Sparkles className="w-4 h-4 text-sky-400 shrink-0" />
                    </div>
                    <p className="text-sm text-sky-300 font-medium truncate">
                      @{detected.username}
                    </p>
                    <p className="text-xs font-mono text-slate-400 mt-0.5">
                      ID: {detected.id}
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={confirming}
                onClick={handleConfirmLocal}
                className="wave-cta w-full py-4 px-6 rounded-2xl font-display text-base tracking-wider text-white flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-sky-300"
              >
                {confirming ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    ĐANG XÁC NHẬN...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    ĐÚNG, XÁC NHẬN TÀI KHOẢN NÀY
                  </>
                )}
              </button>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={scanLocalDiscord}
                  className="py-2.5 px-4 rounded-xl border border-sky-400/20 bg-slate-900/70 hover:bg-sky-500/10 hover:border-sky-400/40 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                  Quét lại Discord
                </button>
                <button
                  type="button"
                  onClick={handleBrowserLogin}
                  className="py-2.5 px-4 rounded-xl border border-indigo-400/25 bg-indigo-500/10 hover:bg-indigo-500/20 hover:border-indigo-400/45 text-xs font-semibold text-indigo-200 flex items-center justify-center gap-2 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-400"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Đổi tài khoản (Web)
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#040a18]/85 border border-sky-400/20 p-5 text-center space-y-2">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                  <DiscordIcon className="w-6 h-6" />
                </div>
                <h3 className="font-semibold text-white">
                  Chưa phát hiện ứng dụng Discord đang mở
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Hãy mở phần mềm Discord trên máy tính rồi bấm <strong>Quét lại</strong>, hoặc xác minh trực tiếp qua trình duyệt.
                </p>
              </div>

              <button
                type="button"
                onClick={handleBrowserLogin}
                disabled={browserPolling}
                className="wave-cta w-full py-3.5 px-6 rounded-2xl font-display text-sm tracking-wider text-white flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-65 focus:outline-none focus:ring-2 focus:ring-sky-300"
              >
                {browserPolling ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    ĐANG CHỜ XÁC NHẬN TRÊN TRÌNH DUYỆT...
                  </>
                ) : (
                  <>
                    <DiscordIcon className="w-5 h-5" />
                    XÁC MINH DISCORD QUA TRÌNH DUYỆT
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={scanLocalDiscord}
                className="w-full py-2.5 px-4 rounded-xl border border-sky-400/20 bg-slate-900/70 hover:bg-sky-500/10 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                Quét lại Discord Desktop
              </button>
            </div>
          )}

          {browserPolling && (
            <div className="mt-4 flex items-center justify-between rounded-xl bg-sky-500/10 border border-sky-400/25 px-4 py-2.5 text-xs text-sky-200">
              <span className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                Hãy bấm Authorize trên trình duyệt để hoàn tất...
              </span>
              <button
                type="button"
                onClick={stopPolling}
                className="text-slate-300 hover:text-white underline cursor-pointer"
              >
                Hủy
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Footer Strip */}
      <footer className="relative z-10 px-8 py-3.5 border-t border-sky-400/10 bg-[#040812]/60 flex items-center justify-between text-[11px] font-mono text-slate-400">
        <span>WAVE CLIENT • ED25519 AUTHENTICATION</span>
        <span>BACKEND: {backendUrl}</span>
      </footer>
    </div>
  );
}
