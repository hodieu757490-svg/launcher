import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Loader2,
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
 * Riot / AAA Game Client Split-Screen Auth Gate:
 * Left smoky translucent glass dock + Full-bleed Los Santos twilight key art + subtle deep-blue dots.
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
          setErrorMsg('Hết thời gian chờ xác minh trên trình duyệt. Vui lòng bấm thử lại.');
          return;
        }
        try {
          const res = await checkDiscordBrowserPoll(backendUrl, poll_id);
          if (res.status === 'completed' && res.token && res.user) {
            stopPolling();
            onAuthenticated({ token: res.token, user: res.user });
          }
        } catch {
          // Wait for user OAuth2 callback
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
    <div className="relative w-full h-full smoke-backdrop overflow-hidden flex">
      {/* Full-bleed Los Santos Key Art */}
      <img
        src="./art/hero-city.jpg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full object-cover object-center animate-ken-burns"
      />
      <div className="pointer-events-none absolute inset-0 hero-scrim" />
      <div className="pointer-events-none absolute inset-0 film-grain" />
      <BlueDotField />

      {/* Left Tactical Smoky-Glass Auth Dock (AAA Client Pattern) */}
      <aside className="relative z-10 w-full max-w-[460px] h-full smoke-rail border-r border-white/10 flex flex-col justify-between px-10 pt-10 pb-8 animate-enter">
        {/* Top Brand Identity */}
        <div className="flex items-center justify-between pt-3">
          <div className="flex items-center gap-3.5">
            <WaveEmblem className="w-11 h-11" />
            <div>
              <p className="text-[10px] font-mono uppercase tracking-[0.26em] text-cobalt-400">
                SEASON 01 // LOS SANTOS
              </p>
              <h1 className="font-display text-lg tracking-[0.12em] text-white leading-none mt-1">
                WAVE ROLEPLAY
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={exitWaveClient}
            title="Thoát Game"
            aria-label="Thoát Game"
            className="p-2.5 border border-white/15 bg-smoke-900/70 text-slate-400 hover:text-rose-300 hover:border-rose-500/60 hover:bg-rose-950/35 transition cursor-pointer"
          >
            <Power className="w-4 h-4" />
          </button>
        </div>

        {/* Center Sign-In Action */}
        <div className="my-auto py-8 space-y-6">
          <div>
            <div className="flex items-center gap-2.5 mb-3">
              <span className="w-6 h-[2px] bg-cobalt-600" />
              <span className="text-[10px] font-mono uppercase tracking-[0.24em] text-slate-300">
                XÁC MINH TÀI KHOẢN
              </span>
            </div>

            <h2 className="font-display text-4xl tracking-[0.04em] text-white leading-[1.06]">
              ĐĂNG NHẬP
              <span className="block text-cobalt-500">DISCORD</span>
            </h2>

            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Liên kết tài khoản Discord chính chủ để đồng bộ nhân vật và kiểm tra quyền truy cập thành phố.
            </p>
          </div>

          {/* Mini Visual Preview Strip */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="relative h-20 overflow-hidden border border-white/10">
              <img
                src="./art/news-patrol.jpg"
                alt="Los Santos Night Patrol"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
              <span className="absolute bottom-1.5 left-2 text-[9px] font-mono uppercase tracking-widest text-slate-200">
                LSPD • NIGHT OPS
              </span>
            </div>
            <div className="relative h-20 overflow-hidden border border-white/10">
              <img
                src="./art/news-garage.jpg"
                alt="Custom Tuning Garage"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
              <span className="absolute bottom-1.5 left-2 text-[9px] font-mono uppercase tracking-widest text-slate-200">
                UNDERGROUND TUNING
              </span>
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-3 bg-rose-950/45 border border-rose-500/45 border-l-2 border-l-rose-500 px-4 py-3 text-xs text-rose-200">
              <WifiOff className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed break-words">{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleDiscordOAuth}
            disabled={polling}
            className="cobalt-cta w-full py-4 px-6 font-display text-sm tracking-[0.14em] text-white flex items-center justify-between cursor-pointer disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-cobalt-400"
          >
            <span className="flex items-center gap-3">
              {polling ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <DiscordIcon className="w-5 h-5" />
              )}
              {polling ? 'ĐANG CHỜ AUTHORIZE...' : 'XÁC MINH BẰNG DISCORD'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>

          {polling && (
            <div className="flex items-center justify-between bg-cobalt-950/65 border border-cobalt-600/45 border-l-2 border-l-cobalt-500 px-4 py-3 text-xs text-slate-200">
              <span className="leading-snug">
                Bấm <strong>Authorize</strong> trên trình duyệt vừa mở để vào sảnh.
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
        </div>

        {/* Bottom Legal / Status */}
        <div className="pt-4 border-t border-white/10 flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.2em] text-slate-400">
          <span className="flex items-center gap-1.5 text-slate-300">
            <ShieldCheck className="w-3.5 h-3.5 text-cobalt-400" />
            OAUTH2 VERIFIED
          </span>
          <span>WAVE ROLEPLAY</span>
        </div>
      </aside>

      {/* Right Cinematic Breathing Showcase (Desktop wide screens) */}
      <div className="relative z-10 hidden lg:flex flex-1 flex-col justify-end items-end p-12 pb-14 pointer-events-none">
        <div className="text-right max-w-md">
          <p className="text-[11px] font-mono uppercase tracking-[0.3em] text-cobalt-400 mb-2">
            OFFICIAL GTA V ROLEPLAY
          </p>
          <p className="font-display text-3xl tracking-[0.08em] text-white/95 leading-tight">
            LOS SANTOS SAU MÀN MƯA
          </p>
          <p className="mt-2 text-xs text-slate-300/90 leading-relaxed">
            Thành phố mở 24/7 — đồng bộ dữ liệu nhân vật cố định theo tài khoản Discord của bạn.
          </p>
        </div>
      </div>
    </div>
  );
}
