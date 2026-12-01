import { Platform, Share } from 'react-native';

export async function copyOrShareText(text, title = 'EngiBot Content') {
  const payload = String(text || '');
  if (!payload) return { copied: false, shared: false };

  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(payload);
    return { copied: true, shared: false };
  }

  await Share.share({
    title,
    message: payload,
  });
  return { copied: false, shared: true };
}
