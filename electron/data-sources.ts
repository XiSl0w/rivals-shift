export type PlayerProfileSource = 'rivalsdata' | 'rivalsvision' | 'rivalsvision-live';
export type RivalsVisionLiveReply =
  | { status: 'ok'; payload: unknown }
  | { status: 'retry'; message: string; retryAfterMs?: number }
  | { status: 'unavailable'; message: string };

export function buildPlayerProfileUrl(uid: string, source: PlayerProfileSource = 'rivalsdata'): string {
  const cleanUid = uid.trim();
  if (source === 'rivalsvision-live') {
    if (!/^\d+$/.test(cleanUid)) throw new Error('Enter a valid Marvel Rivals UID to open the RivalsVision live preview.');
    return `https://rivalsvision.com/player/${cleanUid}/live`;
  }
  if (source === 'rivalsvision') {
    return /^\d+$/.test(cleanUid) ? `https://rivalsvision.com/player/${cleanUid}` : 'https://rivalsvision.com/';
  }
  if (source !== 'rivalsdata') throw new Error('Unknown player profile source.');
  if (!cleanUid) throw new Error('Rivals Data requires a Marvel Rivals UID.');
  return `https://rivalsdata.com/player/${encodeURIComponent(cleanUid)}`;
}
