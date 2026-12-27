const TEXT_EXTENSIONS = [
  '.txt', '.py', '.c', '.cpp', '.cc', '.h', '.hpp', '.java',
  '.js', '.jsx', '.ts', '.tsx', '.html', '.css', '.md',
  '.json', '.csv', '.sql', '.xml', '.yaml', '.yml', '.log',
];

const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'];
const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov', '.m4v', '.avi', '.mkv'];

export async function extractVideoKeyframes(file, maxFrames = 3) {
  if (!file || typeof document === 'undefined' || typeof URL === 'undefined') return [];
  const objUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = objUrl;

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 4000);
      video.onloadedmetadata = () => { clearTimeout(timer); resolve(); };
      video.onerror = () => { clearTimeout(timer); reject(new Error('video error')); };
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1.0;
    const fractions = [0.12, 0.5, 0.85].slice(0, maxFrames);
    const frames = [];
    const canvas = document.createElement('canvas');
    const maxDim = 800;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth || 640, video.videoHeight || 480, 1));
    canvas.width = Math.max(160, Math.round((video.videoWidth || 640) * scale));
    canvas.height = Math.max(120, Math.round((video.videoHeight || 480) * scale));
    const ctx = canvas.getContext('2d');

    for (const frac of fractions) {
      const targetT = Math.min(Math.max(0.05, duration * frac), Math.max(0.05, duration - 0.05));
      await new Promise((resolve) => {
        const tmr = setTimeout(resolve, 1500);
        video.onseeked = () => { clearTimeout(tmr); resolve(); };
        try { video.currentTime = targetT; } catch { clearTimeout(tmr); resolve(); }
      });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push(canvas.toDataURL('image/jpeg', 0.78));
      }
    }
    return frames;
  } catch {
    return [];
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export function detectAttachmentType(file) {
  const lowName = (file?.name || '').toLowerCase();
  const mime = file?.type || '';
  if (mime.startsWith('image/') || IMAGE_EXTENSIONS.some((ext) => lowName.endsWith(ext))) {
    return 'image';
  }
  if (mime.startsWith('video/') || VIDEO_EXTENSIONS.some((ext) => lowName.endsWith(ext))) {
    return 'video';
  }
  return 'file';
}

export function isTextAttachment(file) {
  const lowName = (file?.name || '').toLowerCase();
  const mime = file?.type || '';
  return mime.startsWith('text/') || TEXT_EXTENSIONS.some((ext) => lowName.endsWith(ext));
}

export function prepareAttachmentFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No file provided.'));
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      reject(new Error('File size exceeds 25MB limit.'));
      return;
    }

    const detectedType = detectAttachmentType(file);
    const reader = new FileReader();

    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.onload = async () => {
      const base64Data = reader.result;
      const videoFrames = detectedType === 'video' ? await extractVideoKeyframes(file, 3) : null;
      const basePayload = {
        file,
        name: file.name,
        size: file.size,
        type: detectedType,
        mimeType: file.type || (isTextAttachment(file) ? 'text/plain' : 'application/octet-stream'),
        previewUrl: detectedType === 'image' || detectedType === 'video' ? base64Data : null,
        dataBase64: base64Data,
        textContent: '',
        videoFrames,
      };

      if (isTextAttachment(file)) {
        const textReader = new FileReader();
        textReader.onload = () => {
          resolve({
            ...basePayload,
            textContent: String(textReader.result || '').slice(0, 16000),
          });
        };
        textReader.onerror = () => resolve(basePayload);
        textReader.readAsText(file);
      } else {
        resolve(basePayload);
      }
    };

    reader.readAsDataURL(file);
  });
}
