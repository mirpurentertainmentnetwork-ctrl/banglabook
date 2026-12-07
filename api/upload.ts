export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const idToken = authHeader.replace('Bearer ', '');
    if (!idToken) return Response.json({ error: 'Please sign in first.' }, { status: 401 });

    const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
    const channelId = process.env.TELEGRAM_CHANNEL_ID || '';
    if (!botToken || !channelId) {
      return Response.json({ error: 'TELEGRAM_NOT_CONFIGURED' }, { status: 500 });
    }

    const form = await req.formData();
    const file = form.get('file') as File | null;
    const type = (form.get('type') as string) || 'post';
    if (!file) return Response.json({ error: 'No file' }, { status: 400 });

    const mimeType = file.type || 'application/octet-stream';
    const isImage = mimeType.startsWith('image/');
    const isVideo = mimeType.startsWith('video/');
    const isAudio = mimeType.startsWith('audio/');

    let method = 'sendDocument';
    let fieldName = 'document';
    let mediaType = 'image';
    if (isImage) { method = 'sendPhoto'; fieldName = 'photo'; mediaType = 'image'; }
    else if (isVideo) { method = 'sendVideo'; fieldName = 'video'; mediaType = 'video'; }
    else if (isAudio) { method = 'sendAudio'; fieldName = 'audio'; mediaType = 'audio'; }

    const tgForm = new FormData();
    tgForm.append('chat_id', channelId);
    tgForm.append('caption', JSON.stringify({ type, timestamp: new Date().toISOString() }));
    if (method === 'sendVideo') tgForm.append('supports_streaming', 'true');
    tgForm.append(fieldName, file, file.name);

    const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST', body: tgForm,
    });
    const payload: any = await res.json();
    if (!payload.ok) return Response.json({ error: payload.description || 'Telegram failed' }, { status: 500 });

    const r = payload.result;
    let fileId = '';
    if (r.photo?.length) fileId = r.photo[r.photo.length - 1].file_id;
    else if (r.video) fileId = r.video.file_id;
    else if (r.audio) fileId = r.audio.file_id;
    else if (r.document) fileId = r.document.file_id;

    return Response.json({ fileId, messageId: r.message_id, mediaType, mimeType });
  } catch (e: any) {
    return Response.json({ error: e.message || 'Upload failed' }, { status: 500 });
  }
}
