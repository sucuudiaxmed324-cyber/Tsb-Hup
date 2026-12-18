function sanitizeAudioDataUrl(raw: string): string {
  const trimmed = raw.trim();
  const base64Idx = trimmed.indexOf(';base64,');
  if (base64Idx === -1 || !trimmed.startsWith('data:audio/')) {
    throw new Error('Codka la duubay qaabkiisu ma saxna.');
  }
  const headerPrefix = trimmed.slice(0, base64Idx).replace(/\s+/g, '');
  const base64Payload = trimmed.slice(base64Idx + 8).replace(/\s+/g, '');
  const clean = `${headerPrefix};base64,${base64Payload}`;
  if (
    clean.length < 20 ||
    clean.length > 650_000 ||
    !/^data:audio\/[a-zA-Z0-9.+\-]+(?:;[a-zA-Z0-9=+\-.]+)*;base64,[A-Za-z0-9+/=]+$/.test(clean)
  ) {
    throw new Error('Codku aad buu u dheer yahay ama lama kaydin karo. Fadlan ka soo gaabi 50 ilbiriqsi.');
  }
  return clean;
}

function mapSupportThreadDoc(id: string, data: Record<string, unknown>): SupportThread {
  return {
    id,
    user_uid: String(data.user_uid ?? id),
    user_name: String(data.user_name ?? 'TSP User'),
    user_email: String(data.user_email ?? ''),
    last_message: String(data.last_message ?? ''),
    last_sender_role: data.last_sender_role === 'admin' ? 'admin' : 'user',
    unread_by_admin: Boolean(data.unread_by_admin),
    unread_by_user: Boolean(data.unread_by_user),
    updated_at: toIsoTimestamp(data.updated_at) || new Date().toISOString(),
    created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
  };
}

export function subscribeMySupportThread(
  uid: string,
  onData: (thread: SupportThread | null) => void,
): () => void {
  return onSnapshot(
    doc(db, 'support_threads', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapSupportThreadDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    () => {
      // Ignore transient listener errors while offline
    },
  );
}

export function subscribeAllSupportThreadsForAdmin(
  onData: (threads: SupportThread[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const q = query(collection(db, 'support_threads'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const threads = snap.docs.map((d) =>
        mapSupportThreadDoc(d.id, d.data() as Record<string, unknown>),
      );
      threads.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      onData(threads);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(error, OperationType.LIST, 'support_threads');
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
        return;
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

export function subscribeSupportMessages(
  threadUid: string,
  onData: (messages: SupportMessage[]) => void,
  onError?: (err: Error) => void,
): () => void {
  if (!threadUid) {
    onData([]);
    return () => undefined;
  }
  const q = query(collection(db, 'support_threads', threadUid, 'messages'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const rows: SupportMessage[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          sender_uid: String(data.sender_uid ?? ''),
          sender_name: String(data.sender_name ?? 'User'),
          sender_role: data.sender_role === 'admin' ? 'admin' : 'user',
          kind: data.kind === 'audio' ? 'audio' : 'text',
          text: typeof data.text === 'string' ? data.text : undefined,
          audio_data: typeof data.audio_data === 'string' ? data.audio_data : undefined,
          audio_duration_sec:
            typeof data.audio_duration_sec === 'number' ? data.audio_duration_sec : undefined,
          created_at: toIsoTimestamp(data.created_at) || new Date().toISOString(),
        };
      });
      rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
      onData(rows);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        try {
          handleFirestoreError(
            error,
            OperationType.LIST,
            `support_threads/${threadUid}/messages`,
          );
        } catch (wrapped) {
          onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
        return;
      }
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

async function sendSupportMessageInternal(params: {
  threadUid: string;
  threadUserName: string;
  threadUserEmail: string;
  senderUid: string;
  senderName: string;
  senderRole: SupportSenderRole;
  kind: 'text' | 'audio';
  text?: string;
  audioDataUrl?: string;
  audioDurationSec?: number;
}): Promise<string> {
  const cleanThreadUid = params.threadUid.trim();
  const cleanThreadUserName = params.threadUserName.trim().slice(0, 100) || 'TSP User';
  const cleanThreadUserEmail = params.threadUserEmail.trim().slice(0, 160) || 'user@tsp.local';
  const cleanSenderName = params.senderName.trim().slice(0, 100) || 'TSP User';
  const msgId = makeDocId('sup');
  const threadRef = doc(db, 'support_threads', cleanThreadUid);
  const msgRef = doc(db, 'support_threads', cleanThreadUid, 'messages', msgId);

  let lastPreview = '';
  let cleanText = '';
  let cleanAudio = '';
  let cleanDuration: number | undefined;

  if (params.kind === 'text') {
    cleanText = (params.text || '').trim().slice(0, 2000);
    if (!cleanText) {
      throw new Error('Fadlan qor fariintaada ka hor intaadan dirin.');
    }
    lastPreview = cleanText.slice(0, 280);
  } else {
    cleanAudio = sanitizeAudioDataUrl(params.audioDataUrl || '');
    if (typeof params.audioDurationSec === 'number' && Number.isFinite(params.audioDurationSec)) {
      cleanDuration = Math.min(180, Math.max(1, Math.round(params.audioDurationSec)));
    }
    lastPreview = cleanDuration
      ? `Fariin cod ah (${cleanDuration} ilbiriqsi)`
      : 'Fariin cod ah';
  }

  try {
    const existingSnap = await getDoc(threadRef);
    const batch = writeBatch(db);
    if (!existingSnap.exists()) {
      batch.set(threadRef, {
        user_uid: cleanThreadUid,
        user_name: cleanThreadUserName,
        user_email: cleanThreadUserEmail.length >= 3 ? cleanThreadUserEmail : 'user@tsp.local',
        last_message: lastPreview,
        last_sender_role: params.senderRole,
        unread_by_admin: params.senderRole === 'user',
        unread_by_user: params.senderRole === 'admin',
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } else {
      batch.update(threadRef, {
        user_name: cleanThreadUserName,
        user_email: cleanThreadUserEmail.length >= 3 ? cleanThreadUserEmail : 'user@tsp.local',
        last_message: lastPreview,
        last_sender_role: params.senderRole,
        unread_by_admin: params.senderRole === 'user',
        unread_by_user: params.senderRole === 'admin',
        updated_at: serverTimestamp(),
      });
    }

    batch.set(msgRef, {
      sender_uid: params.senderUid,
      sender_name: cleanSenderName,
      sender_role: params.senderRole,
      kind: params.kind,
      ...(params.kind === 'text'
        ? { text: cleanText }
        : {
            audio_data: cleanAudio,
            ...(cleanDuration ? { audio_duration_sec: cleanDuration } : {}),
          }),
      created_at: serverTimestamp(),
    });

    await batch.commit();
    return msgId;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      handleFirestoreError(error, OperationType.WRITE, `support_threads/${cleanThreadUid}`);
    }
    throw error;
  }
}

export async function sendSupportTextMessage(params: {
  threadUid: string;
  threadUserName: string;
  threadUserEmail: string;
  senderUid: string;
  senderName: string;
  senderRole: SupportSenderRole;
  text: string;
}): Promise<string> {
  return sendSupportMessageInternal({ ...params, kind: 'text' });
}

export async function sendSupportAudioMessage(params: {
  threadUid: string;
  threadUserName: string;
  threadUserEmail: string;
  senderUid: string;
  senderName: string;
  senderRole: SupportSenderRole;
  audioDataUrl: string;
  audioDurationSec?: number;
}): Promise<string> {
  return sendSupportMessageInternal({ ...params, kind: 'audio' });
}

export async function markSupportThreadRead(
  threadUid: string,
  readerRole: SupportSenderRole,
): Promise<void> {
  if (!threadUid) return;
  try {
    await updateDoc(doc(db, 'support_threads', threadUid), {
      ...(readerRole === 'admin' ? { unread_by_admin: false } : { unread_by_user: false }),
      updated_at: serverTimestamp(),
    });
  } catch {
    // Non-fatal if doc doesn't exist yet or offline
  }
}
