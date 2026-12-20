import React from 'react';

export function DiscordIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028ZM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418Zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418Z" />
    </svg>
  );
}

export function WaveEmblem({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <img
      src="./wave-logo.png"
      alt="WAVE ROLEPLAY"
      className={`${className} rounded-xl object-cover shadow-glow select-none`}
      draggable={false}
    />
  );
}

export function OceanWaveDecor() {
  return (
    <svg
      className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-56 opacity-25 animate-wave-drift"
      viewBox="0 0 1440 260"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M0 160C220 90 420 220 720 155C1020 90 1240 190 1440 120V260H0V160Z"
        fill="url(#waveGrad1)"
      />
      <path
        d="M0 205C280 145 520 245 820 185C1100 130 1280 215 1440 165V260H0V205Z"
        fill="url(#waveGrad2)"
      />
      <defs>
        <linearGradient id="waveGrad1" x1="0" y1="0" x2="1440" y2="0" gradientUnits="userSpaceOnUse">
          <stop stopColor="#0284c7" stopOpacity="0.32" />
          <stop offset="0.5" stopColor="#0ea5e9" stopOpacity="0.18" />
          <stop offset="1" stopColor="#38bdf8" stopOpacity="0.30" />
        </linearGradient>
        <linearGradient id="waveGrad2" x1="0" y1="0" x2="1440" y2="0" gradientUnits="userSpaceOnUse">
          <stop stopColor="#38bdf8" stopOpacity="0.22" />
          <stop offset="0.5" stopColor="#0284c7" stopOpacity="0.35" />
          <stop offset="1" stopColor="#0ea5e9" stopOpacity="0.14" />
        </linearGradient>
      </defs>
    </svg>
  );
}
