import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Film,
  ImagePlus,
  Loader2,
  Mic,
  Pause,
  Play,
  Send,
  ShieldCheck,
  Trash2,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import {
  fetchSupportVideoBlobUrl,
  formatAuthError,
  markSupportThreadRead,
  sendSupportAudioMessage,
  sendSupportImageMessage,
  sendSupportTextMessage,
  sendSupportVideoMessage,
  subscribeSupportMessages,
} from '../lib/firebase';
import {
  compressImageForSupport,
  formatBytesCompact,
  prepareVideoForSupport,
  type PreparedSupportVideo,
} from '../lib/support-media';
import { requestMicrophonePermission } from '../lib/tsp-notifications';
import type { SupportMessage, SupportSenderRole } from '../lib/tsp-types';
import { ImageZoomModal } from './ImageZoomModal';

const MAX_RECORDING_SECONDS = 55;

function formatDurationClock(sec?: number): string {
  const safe = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatMessageTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Codka lama akhriyi karin.'));
      }
    };
    reader.onerror = () => reject(new Error('Codka lama akhriyi karin.'));
    reader.readAsDataURL(blob);
  });
}

interface VoiceNoteBubbleProps {
  message: SupportMessage;
  isOwn: boolean;
  playingId: string | null;
  onTogglePlay: (msg: SupportMessage) => void;
}

const VoiceNoteBubble: React.FC<VoiceNoteBubbleProps> = ({
  message,
  isOwn,
  playingId,
  onTogglePlay,
}) => {
  const isPlaying = playingId === message.id;
  return (
    <button
      type="button"
      onClick={() => onTogglePlay(message)}
      className={`flex min-w-[190px] items-center gap-2.5 rounded-xl px-2 py-1 text-left transition ${
        isOwn
          ? 'bg-white/15 text-white hover:bg-white/20'
          : 'bg-[var(--tsp-surface-subtle)] text-[var(--tsp-text)] hover:opacity-90'
      }`}
    >
      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
          isOwn
            ? 'bg-white text-[#063CA4]'
            : 'bg-[#063CA4] text-white dark:bg-[#12C9F3] dark:text-[#06143D]'
        }`}
      >
        {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 text-xs font-bold">
          <span className="inline-flex items-center gap-1">
            <Volume2 className="h-3.5 w-3.5 shrink-0" />
            <span>{isPlaying ? 'Waa la dhagaysanayaa' : 'Fariin Cod ah'}</span>
          </span>
          <span className="font-mono text-[11px] tabular-nums opacity-90">
            {formatDurationClock(message.audio_duration_sec || 1)}
          </span>
        </div>
        <div
          className={`mt-1.5 h-1.5 w-full overflow-hidden rounded-full ${
            isOwn ? 'bg-white/30' : 'bg-[var(--tsp-border)]'
          }`}
        >
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              isPlaying
                ? isOwn
                  ? 'w-full animate-pulse bg-white'
                  : 'w-full animate-pulse bg-[#063CA4] dark:bg-[#12C9F3]'
                : isOwn
                  ? 'w-2/5 bg-white/75'
                  : 'w-2/5 bg-[#063CA4]/65 dark:bg-[#12C9F3]/75'
            }`}
          />
        </div>
      </div>
    </button>
  );
};

interface VideoBubbleProps {
  threadUid: string;
  message: SupportMessage;
  isOwn: boolean;
  cachedUrl?: string;
  onCacheUrl: (msgId: string, url: string) => void;
}

const VideoBubble: React.FC<VideoBubbleProps> = ({
  threadUid,
  message,
  isOwn,
  cachedUrl,
  onCacheUrl,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoadAndPlay = async () => {
    if (cachedUrl || loading) return;
    setLoading(true);
    setError(null);
    try {
      const url = await fetchSupportVideoBlobUrl(threadUid, message);
      onCacheUrl(message.id, url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Muuqaalka lama daari karin.');
    } finally {
      setLoading(false);
    }
  };

  if (cachedUrl) {
    return (
      <div className="space-y-1.5">
        <video
          src={cachedUrl}
          controls
          playsInline
          autoPlay
          className="max-h-[300px] w-full min-w-[210px] rounded-xl bg-black object-contain"
        />
        {message.text && (
          <p className="whitespace-pre-wrap break-words leading-relaxed">{message.text}</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => void handleLoadAndPlay()}
        disabled={loading}
        className={`group relative flex h-[170px] w-full min-w-[220px] max-w-[280px] flex-col items-center justify-center overflow-hidden rounded-xl border ${
          isOwn ? 'border-white/25 bg-black/35' : 'border-[var(--tsp-border)] bg-black/80'
        }`}
      >
        {message.video_thumbnail ? (
          <img
            src={message.video_thumbnail}
            alt="Horudhaca muuqaalka"
            className="h-full w-full object-cover opacity-85 transition group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex flex-col items-center gap-2 text-white/80">
            <Film className="h-9 w-9" />
            <span className="text-xs font-bold">Muuqaal (Video)</span>
          </div>
        )}

        <div className="absolute inset-0 flex items-center justify-center bg-black/25 transition group-hover:bg-black/35">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/95 text-[#063CA4] shadow-lg">
            {loading ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : (
              <Play className="h-6 w-6 translate-x-0.5 fill-current" />
            )}
          </span>
        </div>

        <div className="absolute right-2 bottom-2 left-2 flex items-center justify-between gap-2 text-[10px] font-bold text-white">
          <span className="rounded-md bg-black/65 px-2 py-0.5 tabular-nums">
            {message.video_duration_sec
              ? formatDurationClock(message.video_duration_sec)
              : 'Video'}
          </span>
          {message.video_size_bytes && (
            <span className="rounded-md bg-black/65 px-2 py-0.5 tabular-nums">
              {formatBytesCompact(message.video_size_bytes)}
            </span>
          )}
        </div>
      </button>

      {error && (
        <div
          className={`text-[11px] font-semibold ${
            isOwn ? 'text-amber-200' : 'text-[#E53935]'
          }`}
        >
          {error}
        </div>
      )}

      {message.text && (
        <p className="whitespace-pre-wrap break-words leading-relaxed">{message.text}</p>
      )}
    </div>
  );
};

type PendingAttachment =
  | { kind: 'image'; imageDataUrl: string; previewUrl: string; label: string }
  | { kind: 'video'; video: PreparedSupportVideo; previewUrl: string; label: string };

interface SupportChatViewProps {
  threadUid: string;
  threadUserName: string;
  threadUserEmail: string;
  currentUserUid: string;
  currentUserName: string;
  senderRole: SupportSenderRole;
  emptyTitle?: string;
  emptyBody?: string;
}

export const SupportChatView: React.FC<SupportChatViewProps> = ({
  threadUid,
  threadUserName,
  threadUserEmail,
  currentUserUid,
  currentUserName,
  senderRole,
  emptyTitle = 'Weli wax fariin ah lama dirin',
  emptyBody = 'Qor cabashadaada, soo dir sawir ama video, ama ku duub cod makarafoonka hoose.',
}) => {
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);
  const [textInput, setTextInput] = useState('');
  const [sending, setSending] = useState(false);
  const [preparingMedia, setPreparingMedia] = useState<'image' | 'video' | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [pendingMedia, setPendingMedia] = useState<PendingAttachment | null>(null);
  const [zoomImage, setZoomImage] = useState<{ src: string; subtitle?: string } | null>(null);

  // Cached video Blob URLs per message ID
  const [videoUrls, setVideoUrls] = useState<Record<string, string>>({});
  const videoUrlsRef = useRef<Record<string, string>>({});

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordActionRef = useRef<'send' | 'cancel'>('cancel');
  const recordStartedAtRef = useRef<number>(0);

  // Audio playback state
  const [playingId, setPlayingId] = useState<string | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const stopStreamAndRecorder = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setRecording(false);
  }, []);

  useEffect(() => {
    videoUrlsRef.current = videoUrls;
  }, [videoUrls]);

  useEffect(() => {
    return () => {
      recordActionRef.current = 'cancel';
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop error on unmount
        }
      }
      stopStreamAndRecorder();
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
      Object.values(videoUrlsRef.current).forEach((u) => {
        if (u.startsWith('blob:')) URL.revokeObjectURL(u);
      });
    };
  }, [stopStreamAndRecorder]);

  useEffect(() => {
    if (!threadUid) {
      setMessages([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setChatError(null);
    const unsub = subscribeSupportMessages(
      threadUid,
      (rows) => {
        setMessages(rows);
        setLoading(false);
        void markSupportThreadRead(threadUid, senderRole);
      },
      (err) => {
        setLoading(false);
        setChatError(formatAuthError(err));
      },
    );
    return () => unsub();
  }, [senderRole, threadUid]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleCacheVideoUrl = useCallback((msgId: string, url: string) => {
    setVideoUrls((prev) => (prev[msgId] ? prev : { ...prev, [msgId]: url }));
  }, []);

  const clearPendingMedia = useCallback(() => {
    setPendingMedia((prev) => {
      if (prev && prev.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      return null;
    });
    setUploadProgress(null);
  }, []);

  const handleImagePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setChatError(null);
    setPreparingMedia('image');
    try {
      const compressed = await compressImageForSupport(file);
      clearPendingMedia();
      setPendingMedia({
        kind: 'image',
        imageDataUrl: compressed,
        previewUrl: compressed,
        label: file.name || 'Sawir',
      });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Sawirka lama diyaarin karin.');
    } finally {
      setPreparingMedia(null);
    }
  };

  const handleVideoPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setChatError(null);
    setPreparingMedia('video');
    try {
      const prepared = await prepareVideoForSupport(file);
      clearPendingMedia();
      const previewUrl = prepared.thumbnailDataUrl || '';
      setPendingMedia({
        kind: 'video',
        video: prepared,
        previewUrl,
        label: `${file.name || 'Muuqaal'} (${formatBytesCompact(prepared.sizeBytes)})`,
      });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Muuqaalka lama diyaarin karin.');
    } finally {
      setPreparingMedia(null);
    }
  };

  const handleTogglePlayAudio = (msg: SupportMessage) => {
    if (!msg.audio_data) return;

    if (playingId === msg.id && activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
      setPlayingId(null);
      return;
    }

    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }

    try {
      const audio = new Audio(msg.audio_data);
      activeAudioRef.current = audio;
      setPlayingId(msg.id);
      audio.onended = () => {
        if (activeAudioRef.current === audio) {
          activeAudioRef.current = null;
        }
        setPlayingId((prev) => (prev === msg.id ? null : prev));
      };
      audio.onerror = () => {
        if (activeAudioRef.current === audio) {
          activeAudioRef.current = null;
        }
        setPlayingId((prev) => (prev === msg.id ? null : prev));
        setChatError('Codkan lama daari karin qalabkan.');
      };
      void audio.play().catch(() => {
        setPlayingId(null);
        setChatError('Codkan lama daari karin.');
      });
    } catch {
      setPlayingId(null);
      setChatError('Codkan lama daari karin.');
    }
  };

  const handleSendSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (sending || preparingMedia || !threadUid) return;

    const cleanText = textInput.trim();
    if (!pendingMedia && !cleanText) return;

    setChatError(null);
    setSending(true);
    try {
      if (pendingMedia?.kind === 'image') {
        await sendSupportImageMessage({
          threadUid,
          threadUserName,
          threadUserEmail,
          senderUid: currentUserUid,
          senderName: currentUserName,
          senderRole,
          imageDataUrl: pendingMedia.imageDataUrl,
          caption: cleanText || undefined,
        });
        clearPendingMedia();
        setTextInput('');
      } else if (pendingMedia?.kind === 'video') {
        setUploadProgress(5);
        await sendSupportVideoMessage({
          threadUid,
          threadUserName,
          threadUserEmail,
          senderUid: currentUserUid,
          senderName: currentUserName,
          senderRole,
          video: pendingMedia.video,
          caption: cleanText || undefined,
          onProgress: (pct) => setUploadProgress(pct),
        });
        clearPendingMedia();
        setTextInput('');
      } else {
        await sendSupportTextMessage({
          threadUid,
          threadUserName,
          threadUserEmail,
          senderUid: currentUserUid,
          senderName: currentUserName,
          senderRole,
          text: cleanText,
        });
        setTextInput('');
      }
    } catch (err) {
      setChatError(formatAuthError(err));
    } finally {
      setSending(false);
      setUploadProgress(null);
    }
  };

  const finishRecordingAndSend = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    recordActionRef.current = 'send';
    try {
      rec.stop();
    } catch {
      stopStreamAndRecorder();
    }
  }, [stopStreamAndRecorder]);

  const cancelRecording = useCallback(() => {
    const rec = mediaRecorderRef.current;
    recordActionRef.current = 'cancel';
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        stopStreamAndRecorder();
      }
    } else {
      stopStreamAndRecorder();
    }
    setRecordSeconds(0);
  }, [stopStreamAndRecorder]);

  const startVoiceRecording = async () => {
    if (recording || sending || preparingMedia || !threadUid) return;
    setChatError(null);

    const permOk = await requestMicrophonePermission();
    if (!permOk) {
      setChatError(
        'Oggolaanshaha makarafoonka waa la diiday. Fadlan ka oggolow settings-ka si aad cod u duubto.',
      );
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setChatError('Qalabkan kama duubi karo cod (Microphone lama helin).');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickSupportedAudioMime();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 24_000,
      });

      chunksRef.current = [];
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recordActionRef.current = 'send';
      recordStartedAtRef.current = Date.now();
      setRecordSeconds(0);
      setRecording(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const shouldSend = recordActionRef.current === 'send';
        const duration = Math.max(
          1,
          Math.round((Date.now() - recordStartedAtRef.current) / 1000),
        );
        const chunks = [...chunksRef.current];
        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        stopStreamAndRecorder();
        setRecordSeconds(0);

        if (!shouldSend || chunks.length === 0) return;

        void (async () => {
          setSending(true);
          try {
            const blob = new Blob(chunks, { type: finalType });
            const audioDataUrl = await blobToDataUrl(blob);
            await sendSupportAudioMessage({
              threadUid,
              threadUserName,
              threadUserEmail,
              senderUid: currentUserUid,
              senderName: currentUserName,
              senderRole,
              audioDataUrl,
              audioDurationSec: duration,
            });
          } catch (err) {
            setChatError(formatAuthError(err));
          } finally {
            setSending(false);
          }
        })();
      };

      recorder.start(250);
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
        setRecordSeconds(elapsed);
        if (elapsed >= MAX_RECORDING_SECONDS) {
          finishRecordingAndSend();
        }
      }, 400);
    } catch (err) {
      stopStreamAndRecorder();
      setChatError(
        err instanceof Error
          ? err.message
          : 'Makarafoonka lama furi karin. Hubi oggolaanshaha cod-duubista.',
      );
    }
  };

  return (
    <div className="flex flex-col rounded-2xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] overflow-hidden">
      {/* Hidden native file pickers for Image & Video */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleImagePicked(e)}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => void handleVideoPicked(e)}
      />

      {/* Messages timeline */}
      <div className="h-[360px] sm:h-[420px] overflow-y-auto p-3.5 sm:p-4 space-y-3">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-[var(--tsp-text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Wada-hadalka waa la soo akhrinayaa...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-4">
            <div className="text-sm font-bold text-[var(--tsp-text)]">{emptyTitle}</div>
            <p className="mt-1 max-w-xs text-xs text-[var(--tsp-text-muted)]">{emptyBody}</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = msg.sender_role === senderRole;
            const isFromAdmin = msg.sender_role === 'admin';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs ${
                    isOwn
                      ? 'rounded-br-sm bg-[#063CA4] text-white'
                      : 'rounded-bl-sm border border-[var(--tsp-border)] bg-[var(--tsp-card)] text-[var(--tsp-text)]'
                  }`}
                >
                  <div
                    className={`mb-1 flex items-center gap-1.5 text-[10px] font-bold ${
                      isOwn ? 'text-white/80' : 'text-[var(--tsp-text-muted)]'
                    }`}
                  >
                    {isFromAdmin && <ShieldCheck className="h-3 w-3 shrink-0" />}
                    <span>{isFromAdmin ? 'TSP Admin' : msg.sender_name}</span>
                  </div>

                  {msg.kind === 'audio' ? (
                    <VoiceNoteBubble
                      message={msg}
                      isOwn={isOwn}
                      playingId={playingId}
                      onTogglePlay={handleTogglePlayAudio}
                    />
                  ) : msg.kind === 'image' && msg.image_data ? (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setZoomImage({
                            src: msg.image_data || '',
                            subtitle: `${isFromAdmin ? 'TSP Admin' : msg.sender_name} · ${formatMessageTime(msg.created_at)}`,
                          })
                        }
                        className="block overflow-hidden rounded-xl focus:outline-none"
                      >
                        <img
                          src={msg.image_data}
                          alt="Sawirka caawimada"
                          className="max-h-[260px] w-full max-w-[260px] rounded-xl object-cover hover:opacity-95 transition"
                        />
                      </button>
                      {msg.text && (
                        <p className="whitespace-pre-wrap break-words leading-relaxed">
                          {msg.text}
                        </p>
                      )}
                    </div>
                  ) : msg.kind === 'video' ? (
                    <VideoBubble
                      threadUid={threadUid}
                      message={msg}
                      isOwn={isOwn}
                      cachedUrl={videoUrls[msg.id]}
                      onCacheUrl={handleCacheVideoUrl}
                    />
                  ) : (
                    <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</p>
                  )}

                  <div
                    className={`mt-1 text-right text-[10px] tabular-nums ${
                      isOwn ? 'text-white/75' : 'text-[var(--tsp-text-muted)]'
                    }`}
                  >
                    {formatMessageTime(msg.created_at)}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={scrollEndRef} />
      </div>

      {chatError && (
        <div className="mx-3 mb-2 flex items-start gap-2 rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3 py-2 text-xs text-[#E53935]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{chatError}</span>
        </div>
      )}

      {/* Pending Image / Video Preview Bar */}
      {(preparingMedia || pendingMedia) && (
        <div className="border-t border-[var(--tsp-border)] bg-[var(--tsp-card)] px-3 py-2.5">
          {preparingMedia ? (
            <div className="flex items-center gap-2 text-xs font-semibold text-[#063CA4] dark:text-[#12C9F3]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>
                {preparingMedia === 'image'
                  ? 'Sawirka waa la diyaarinayaa...'
                  : 'Muuqaalka waa la diyaarinayaa...'}
              </span>
            </div>
          ) : pendingMedia ? (
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                {pendingMedia.previewUrl ? (
                  <img
                    src={pendingMedia.previewUrl}
                    alt="Horudhac"
                    className="h-14 w-14 shrink-0 rounded-xl border border-[var(--tsp-border)] object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-surface-subtle)] text-[#063CA4] dark:text-[#12C9F3]">
                    <Film className="h-6 w-6" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-extrabold text-[var(--tsp-text)]">
                    {pendingMedia.kind === 'image' ? 'Sawir diyaar ah' : 'Muuqaal (Video) diyaar ah'}
                  </div>
                  <div className="truncate text-[11px] text-[var(--tsp-text-muted)]">
                    {pendingMedia.label}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={sending}
                  onClick={clearPendingMedia}
                  aria-label="Ka saar faylka"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--tsp-border)] text-[#E53935] hover:bg-[#E53935]/10 disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {uploadProgress !== null && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#063CA4] dark:text-[#12C9F3]">
                    <span>Muuqaalka waa la dirayaa...</span>
                    <span className="tabular-nums">{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--tsp-surface-subtle)]">
                    <div
                      className="h-full rounded-full bg-[#063CA4] dark:bg-[#12C9F3] transition-all duration-200"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* Composer: active voice recording bar OR text + image + video + mic bar */}
      <div className="border-t border-[var(--tsp-border)] bg-[var(--tsp-card)] p-2.5 sm:p-3">
        {recording ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E53935]/40 bg-[#E53935]/10 px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2.5 w-2.5 rounded-full bg-[#E53935] animate-ping shrink-0" />
              <span className="text-xs font-extrabold text-[#E53935] tabular-nums">
                Cod waa la duubayaa... {formatDurationClock(recordSeconds)} /{' '}
                {formatDurationClock(MAX_RECORDING_SECONDS)}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={cancelRecording}
                aria-label="Jooji codka"
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--tsp-border)] bg-[var(--tsp-card)] px-2.5 text-xs font-bold text-[var(--tsp-text)] hover:opacity-90"
              >
                <Trash2 className="h-3.5 w-3.5 text-[#E53935]" />
                <span>Tirtir</span>
              </button>
              <button
                type="button"
                onClick={finishRecordingAndSend}
                className="inline-flex h-9 items-center gap-1 rounded-lg bg-[#12A150] px-3 text-xs font-bold text-white hover:opacity-95"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Dir Codka</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSendSubmit(e)} className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              disabled={sending || preparingMedia !== null}
              onClick={() => imageInputRef.current?.click()}
              aria-label="Soo dir sawir"
              title="Soo dir sawir"
              className="inline-flex h-11 w-10 sm:w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] text-[#063CA4] dark:text-[#12C9F3] hover:bg-[var(--tsp-surface-subtle)] disabled:opacity-50"
            >
              <ImagePlus className="h-5 w-5" />
            </button>
            <button
              type="button"
              disabled={sending || preparingMedia !== null}
              onClick={() => videoInputRef.current?.click()}
              aria-label="Soo dir video"
              title="Soo dir video (ugu badnaan 8 MB)"
              className="inline-flex h-11 w-10 sm:w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] text-[#063CA4] dark:text-[#12C9F3] hover:bg-[var(--tsp-surface-subtle)] disabled:opacity-50"
            >
              <Video className="h-5 w-5" />
            </button>
            <input
              type="text"
              maxLength={pendingMedia ? 500 : 2000}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={
                pendingMedia ? 'Faallo ku dar (ikhtiyaari)...' : 'Qor fariin ama cabasho...'
              }
              disabled={sending}
              className="tsp-input flex-1 min-h-[44px] min-w-0 py-2 px-3 text-sm"
            />
            {!pendingMedia && (
              <button
                type="button"
                disabled={sending || preparingMedia !== null}
                onClick={() => void startVoiceRecording()}
                aria-label="Duub fariin cod ah"
                title="Duub fariin cod ah"
                className="inline-flex h-11 w-10 sm:w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] text-[#063CA4] dark:text-[#12C9F3] hover:bg-[var(--tsp-surface-subtle)] disabled:opacity-50"
              >
                <Mic className="h-5 w-5" />
              </button>
            )}
            <button
              type="submit"
              disabled={sending || preparingMedia !== null || (!pendingMedia && !textInput.trim())}
              aria-label="Dir fariinta"
              className="inline-flex h-11 min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#063CA4] px-3 text-xs font-bold text-white hover:opacity-95 disabled:opacity-45"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span className="hidden sm:inline">Dir</span>
            </button>
          </form>
        )}
      </div>

      {/* Fullscreen Pinch-Zoom Image Viewer */}
      <ImageZoomModal
        open={Boolean(zoomImage)}
        src={zoomImage?.src ?? null}
        alt="Sawirka caawimada"
        title="Sawirka Wada-Hadalka"
        subtitle={zoomImage?.subtitle}
        onClose={() => setZoomImage(null)}
      />
    </div>
  );
};
