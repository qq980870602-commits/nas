import {requestTtsAudio, speechSegments} from './tts.mjs';
import {uint8ArrayToBase64} from './qitheme.mjs';

function normalizeSpeechError(err) {
  if (err instanceof Error) return err;
  const msg = typeof err === 'string'
    ? err
    : (err && typeof err === 'object' && (err.message || err.error))
      ? String(err.message || err.error)
      : '系统语音引擎不可用，请检查手机是否已安装中文 TTS 语音包，或在朗读设置中添加自定义语音包';
  return new Error(msg);
}

export function createSpeechController({FS, Speech, createAudioPlayer, setAudioModeAsync, requestAudio = requestTtsAudio}) {
  let epoch = 0;
  let player = null;
  let abort = null;
  let stopPending = null;
  const files = new Set();

  const removeFiles = () => {
    for (const uri of files) FS.deleteAsync(uri, {idempotent: true}).catch(() => {});
    files.clear();
  };

  const stop = () => {
    epoch++;
    abort?.abort();
    abort = null;
    stopPending?.();
    stopPending = null;
    try { player?.pause(); player?.remove(); } catch {}
    player = null;
    try { Speech.stop(); } catch {}
    removeFiles();
  };

  const start = async ({content, settings = {}, source, onParagraph, onRange, onDone, onError, startParagraph = 0}) => {
    stop();
    const ticket = epoch;
    const allSegments = speechSegments(content);
    let segments = allSegments.filter(x => x.paragraph >= startParagraph);
    // If startParagraph is past the last paragraph (e.g. after switching chapters or cleanup), fall back to the start of chapter instead of silently doing nothing.
    if (!segments.length && allSegments.length) segments = allSegments;
    if (!segments.length) {
      onError?.(new Error('当前章节没有可朗读的文字内容'));
      return;
    }

    abort = new AbortController();
    const signal = abort.signal;
    try {
      // Enable real background audio playback (iOS UIBackgroundModes: audio + Android AudioFocus)
      // Wrap in try/catch so minor platform audio-mode incompatibilities never block system TTS from speaking.
      try {
        await setAudioModeAsync?.({
          playsInSilentMode: true,
          allowsRecording: false,
          shouldPlayInBackground: true,
          shouldRouteThroughEarpiece: false,
          interruptionMode: settings.mixAudio ? 'mixWithOthers' : 'doNotMix'
        });
      } catch {}

      const cache = new Map();
      const fetchSegment = i => {
        if (i >= segments.length) return;
        let promise = cache.get(i);
        if (!promise) {
          promise = requestAudio(source, segments[i].text, {rate: settings.speechRate || 1, signal}).then(async ({bytes, mime}) => {
            if (ticket !== epoch) throw Error('已停止');
            const uri = FS.cacheDirectory + 'tts-' + Date.now() + '-' + ticket + '-' + i + (/wav/.test(mime) ? '.wav' : '.mp3');
            files.add(uri);
            const b64 = uint8ArrayToBase64(bytes);
            await FS.writeAsStringAsync(uri, b64, {encoding: FS.EncodingType.Base64});
            if (ticket !== epoch) {
              await FS.deleteAsync(uri, {idempotent: true});
              files.delete(uri);
              throw Error('已停止');
            }
            return uri;
          });
          promise.catch(() => {});
          cache.set(i, promise);
        }
        return promise;
      };

      for (let i = 0; i < segments.length && ticket === epoch; i++) {
        const segment = segments[i];
        onParagraph?.(segment.paragraph);
        if (source) {
          for (let j = i; j < Math.min(segments.length, i + (settings.speechPreload || 5)); j++) {
            fetchSegment(j);
          }
          const uri = await fetchSegment(i);
          if (ticket !== epoch) break;
          await new Promise((resolve, reject) => {
            const audio = createAudioPlayer({uri}, {updateInterval: 80, keepAudioSessionActive: true});
            player = audio;
            let ended = false;
            const cleanup = () => {
              sub.remove();
              clearTimeout(timeout);
              try { audio.pause(); audio.remove(); } catch {}
              if (player === audio) player = null;
              if (stopPending === finish) stopPending = null;
            };
            const finish = () => {
              if (ended) return;
              ended = true;
              cleanup();
              resolve();
            };
            const sub = audio.addListener('playbackStatusUpdate', status => {
              if (
                status.didJustFinish
                || (status.isLoaded && status.duration > 0 && settings.trimTail > 0 && status.currentTime >= Math.max(0.1, status.duration - settings.trimTail / 1000))
              ) {
                finish();
              }
              if (status.playbackState === 'error') {
                if (!ended) {
                  ended = true;
                  cleanup();
                  reject(Error('音频播放失败，请检查语音包返回的音频格式'));
                }
              }
            });
            const timeout = setTimeout(() => {
              if (!ended) {
                ended = true;
                cleanup();
                reject(Error('音频加载或播放超时'));
              }
            }, 300000);
            stopPending = finish;
            audio.play();
          });
          cache.delete(i);
          FS.deleteAsync(uri, {idempotent: true}).catch(() => {});
          files.delete(uri);
        } else {
          await new Promise((resolve, reject) => {
            let settled = false;
            const done = () => {
              if (settled) return;
              settled = true;
              if (stopPending === done) stopPending = null;
              resolve();
            };
            const fail = err => {
              if (settled) return;
              settled = true;
              if (stopPending === done) stopPending = null;
              reject(normalizeSpeechError(err));
            };
            stopPending = done;
            const rate = Math.max(0.25, Math.min(3, Number(settings.speechRate) || 1));
            const pitch = Math.max(0.5, Math.min(2, Number(settings.speechPitch) || 1));
            try {
              Speech.speak(segment.text, {
                language: 'zh-CN',
                voice: settings.voice || undefined,
                rate,
                pitch,
                useApplicationAudioSession: true,
                onBoundary: event => {
                  if (ticket === epoch && event && Number.isFinite(event.charIndex)) {
                    onRange?.(segment.paragraph, segment.offset + event.charIndex, event.charLength || 1);
                  }
                },
                onDone: done,
                onStopped: done,
                onError: fail
              });
            } catch (syncErr) {
              fail(syncErr);
            }
          });
        }
      }
      if (ticket === epoch) onDone?.();
    } catch (error) {
      if (ticket === epoch) {
        stop();
        onError?.(normalizeSpeechError(error));
      }
    } finally {
      if (ticket === epoch) {
        removeFiles();
        stopPending = null;
      }
    }
  };

  return {start, stop};
}
