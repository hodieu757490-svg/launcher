declare global {
  interface Window {
    invokeNative?: (nativeName: string, args: string) => void;
  }
}

export interface ConnectStatusPayload {
  message?: string;
  count?: number;
  total?: number;
  cancelable?: boolean;
}

export interface ConnectFailedPayload {
  message?: string;
  extra?: {
    fault?: string;
    action?: string;
    links?: Array<{ label: string; url: string }>;
  };
}

export interface ConnectCardPayload {
  data?: {
    card?: string;
    token?: string;
  };
}

export interface WarningMessagePayload {
  message?: string;
}

export function isCfxRuntime(): boolean {
  return typeof window !== 'undefined' && typeof window.invokeNative === 'function';
}

export function invokeNativeSafe(name: string, payload = ''): void {
  try {
    if (typeof window !== 'undefined' && typeof window.invokeNative === 'function') {
      window.invokeNative(name, payload);
    }
  } catch (err) {
    console.warn(`[WaveClient] invokeNative(${name}) error:`, err);
  }
}

/**
 * Must be called immediately on UI mount so CitizenFX displays the fullscreen mpMenu
 * and flushes any pending kick/ban/timeout/crash warningMessage via `loadWarning`.
 */
export function initWaveNativeBridge(): void {
  invokeNativeSafe('getMinModeInfo', '');
  invokeNativeSafe('getConvars', '');
  invokeNativeSafe('loadWarning', '');
}

export function requestPendingWarning(): void {
  invokeNativeSafe('loadWarning', '');
}

export function acknowledgeBackfill(): void {
  invokeNativeSafe('backfillDone', '');
}

export function connectToWaveServer(address: string): void {
  const clean = address.trim();
  if (!clean) return;
  invokeNativeSafe('connectTo', JSON.stringify([clean, String(Date.now())]));
}

export function cancelWaveConnection(): void {
  invokeNativeSafe('cancelDefer', '');
}

export function exitWaveClient(): void {
  invokeNativeSafe('exit', '');
}

export function openExternalUrl(url: string): void {
  if (isCfxRuntime()) {
    invokeNativeSafe('openUrl', url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function syncPlayerNickname(nickname: string): void {
  const clean = nickname.trim();
  if (!clean) return;
  invokeNativeSafe('checkNickname', clean);
}

export function setWaveConvar(name: string, value: string): void {
  invokeNativeSafe('setConvar', JSON.stringify({ name, value }));
}

export function launchStoryMode(): void {
  invokeNativeSafe('executeCommand', 'storymode');
}

export function launchReplayEditor(): void {
  invokeNativeSafe('openReplayEditor', '');
}

export function submitCardResponse(data: Record<string, unknown>, token?: string): void {
  invokeNativeSafe('submitCardResponse', JSON.stringify({ data, token }));
}
