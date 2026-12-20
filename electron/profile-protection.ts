import { dialog, safeStorage, type BrowserWindow } from 'electron';
import type { ProfileCipher } from './store';

export function profileCipher(): ProfileCipher {
  const requireKeyring = () => {
    if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' &&
        ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend()))) {
      throw new Error('Unlock your operating system keyring to protect local profiles.');
    }
  };
  return {
    encrypt(text) { requireKeyring(); return safeStorage.encryptString(text); },
    decrypt(bytes) { requireKeyring(); return safeStorage.decryptString(bytes); },
  };
}

export async function confirmProtection(window: BrowserWindow, enable: boolean) {
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: enable ? 'Encrypt profiles for this OS account?' : 'Store profiles without encryption?',
    detail: enable
      ? 'Export a password-protected backup first. Losing this OS account or its keyring can lock you out. Turn off encryption before using an older version.'
      : 'Anyone who can read your profile file will be able to see linked accounts and private notes.',
    buttons: ['Cancel', enable ? 'Encrypt' : 'Decrypt'], defaultId: 0, cancelId: 0,
  });
  return response === 1;
}
