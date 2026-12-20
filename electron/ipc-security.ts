import type { IpcMainInvokeEvent, WebContents } from 'electron';

export function requireTrustedFrame(event: IpcMainInvokeEvent, contents: WebContents | undefined, url: string) {
  if (!contents || contents.isDestroyed() || event.sender !== contents ||
      !event.senderFrame || event.senderFrame !== contents.mainFrame || event.senderFrame.url !== url) {
    throw new Error('This action is restricted to the Rival Shift window.');
  }
}

function steamId(value: unknown) {
  return typeof value === 'string' && /^\d{15,20}$/.test(value);
}

export function validateAction(channel: string, value: unknown) {
  const input = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  let valid = true;
  switch (channel) {
    case 'steam:switch':
      valid = steamId(input.steamId64) && typeof input.launchGame === 'boolean';
      break;
    case 'profiles:remove':
    case 'accounts:hide':
    case 'rivalsvision-live:check':
      valid = steamId(value);
      break;
    case 'accounts:restore-hidden':
      valid = value === undefined || (Array.isArray(value) && value.every(steamId));
      break;
    case 'profiles:save':
      valid = steamId(input.steamId64) && typeof input.uid === 'string' && typeof input.inGameName === 'string';
      break;
    case 'profiles:sync':
      valid = steamId(value) || steamId(input.steamId64);
      break;
    case 'live-match:check':
      valid = steamId(input.steamId64) && typeof input.forceRefresh === 'boolean' &&
        (input.restart === undefined || typeof input.restart === 'boolean');
      break;
    case 'profiles:protect':
    case 'launcher-skip:set':
      valid = typeof value === 'boolean';
      break;
    case 'profiles:import':
    case 'profiles:export':
    case 'players:search':
    case 'profiles:open':
      valid = typeof value === 'string' && value.length <= 4096;
      break;
    case 'preferences:set':
      valid = typeof input.key === 'string' && ['string', 'boolean'].includes(typeof input.value);
      break;
    case 'app-prompt:respond':
      valid = typeof input.id === 'string' && ['tray', 'quit', 'keep', 'restart'].includes(String(input.choice)) &&
        (input.remember === undefined || typeof input.remember === 'boolean');
      break;
  }
  if (!valid) throw new Error('Invalid request for ' + channel);
}
