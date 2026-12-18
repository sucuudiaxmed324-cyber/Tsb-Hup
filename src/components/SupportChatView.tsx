import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Mic,
  Pause,
  Play,
  Send,
  ShieldCheck,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  markSupportThreadRead,
  sendSupportAudioMessage,
  sendSupportTextMessage,
  subscribeSupportMessages,
} from '../lib/firebase';
import { requestMicrophonePermission } from '../lib/tsp-notifications';
import type { SupportMessage, SupportSenderRole } from '../lib/tsp-types';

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
  emptyBody = 'Qor cabashadaada ama ku duub cod adigoo taabanaya badhanka makarafoonka.',
}) => {
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);
  const [textInput, setTextInput] = useState('');
  const [sending, setSending] = useState(false);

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
        setChatError(err.message);
      },
    );
    return () => unsub();
  }, [senderRole, threadUid]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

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

  const handleSendText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = textInput.trim();
    if (!clean || sending || !threadUid) return;
    setChatError(null);
    setSending(true);
    try {
      await sendSupportTextMessage({
        threadUid,
        threadUserName,
        threadUserEmail,
        senderUid: currentUserUid,
        senderName: currentUserName,
        senderRole,
        text: clean,
      });
      setTextInput('');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Dirista fariintu way fashilantay.');
    } finally {
      setSending(false);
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
    if (recording || sending || !threadUid) return;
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
            setChatError(
              err instanceof Error ? err.message : 'Dirista fariinta codku way fashilantay.',
            );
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
      {/* Messages timeline */}
      <div className="h-[340px] sm:h-[380px] overflow-y-auto p-3.5 sm:p-4 space-y-3">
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

      {/* Composer: active voice recording bar OR text + mic bar */}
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
          <form onSubmit={(e) => void handleSendText(e)} className="flex items-center gap-2">
            <input
              type="text"
              maxLength={2000}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Qor fariintaada ama cabashadaada..."
              disabled={sending}
              className="tsp-input flex-1 min-h-[44px] py-2 text-sm"
            />
            <button
              type="button"
              disabled={sending}
              onClick={() => void startVoiceRecording()}
              aria-label="Duub fariin cod ah"
              title="Duub fariin cod ah"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--tsp-border)] bg-[var(--tsp-input-bg)] text-[#063CA4] dark:text-[#12C9F3] hover:bg-[var(--tsp-surface-subtle)] disabled:opacity-50"
            >
              <Mic className="h-5 w-5" />
            </button>
            <button
              type="submit"
              disabled={sending || !textInput.trim()}
              aria-label="Dir fariinta"
              className="inline-flex h-11 min-w-[46px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#063CA4] px-3.5 text-xs font-bold text-white hover:opacity-95 disabled:opacity-45"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span className="hidden sm:inline">Dir</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
