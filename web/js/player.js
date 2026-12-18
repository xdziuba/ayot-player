// Shaka Player wrapper: Widevine licence headers as the service's web player sends them, plus load sequencing.

export function licenseHeaders({ sessionToken, profileId, preAuth }) {
  const headers = {
    'Content-Type': 'application/octet-stream',
    Authorization: `Bearer ${sessionToken}`,
    'User-Profile-Id': String(profileId || 1),
  };
  if (preAuth && preAuth.headerName) headers[preAuth.headerName] = preAuth.headerValue;
  return headers;
}

export function drmConfig(channel) {
  if (channel.drm === 1 && channel.licenseProxyUri) {
    return {
      servers: { 'com.widevine.alpha': channel.licenseProxyUri },
      advanced: { 'com.widevine.alpha': { persistentStateRequired: true } },
    };
  }
  return { servers: {} };
}

export const SAVER_MAX_HEIGHT = 400;

// Shaka settings of a picture quality: 'auto' adapts, 'max' holds the largest picture, 'saver' adapts up to 400 lines.
export function qualityConfig(quality) {
  return {
    abr: { enabled: quality !== 'max' },
    restrictions: { maxHeight: quality === 'saver' ? SAVER_MAX_HEIGHT : Infinity },
  };
}

// The variant with the most lines, then the highest bandwidth, among those in `language` (all when none is).
export function highestVariant(tracks, language) {
  const same = tracks.filter((t) => t.language === language);
  let best = null;
  for (const t of same.length ? same : tracks) {
    const h = t.height || 0;
    const bestH = best ? best.height || 0 : -1;
    if (h > bestH || (h === bestH && (t.bandwidth || 0) > (best.bandwidth || 0))) best = t;
  }
  return best;
}

// onLoadStart(channel) runs right before load() of the current play(): from then on the video
// element and Shaka's events belong to that channel, not to the one playing before.
export function createPlayer({ shaka, video, api, onError, onLoadStart }) {
  let ready = null;
  let instance = null;
  let headers = {};
  let seq = 0;
  let quality = 'auto';

  function ensurePlayer() {
    if (!ready) {
      ready = (async () => {
        shaka.polyfill.installAll();
        const p = new shaka.Player();
        await p.attach(video);
        p.getNetworkingEngine().registerRequestFilter((type, request) => {
          if (type === shaka.net.NetworkingEngine.RequestType.LICENSE) Object.assign(request.headers, headers);
        });
        p.addEventListener('error', (event) => {
          if (onError) onError(event.detail);
        });
        instance = p;
        return p;
      })().catch((err) => {
        ready = null;
        throw err;
      });
    }
    return ready;
  }

  const activeLanguage = (p) => {
    const t = p.getVariantTracks().find((v) => v.active);
    return t ? t.language || '' : '';
  };

  // With 'max' Shaka's ABR is off: hold the largest picture of the language that plays.
  function keepHighest(p, language) {
    const best = highestVariant(p.getVariantTracks(), language);
    if (best && !best.active) p.selectVariantTrack(best, true);
  }

  // `startTime` (seconds into the stream) starts an archived programme where it stopped.
  async function play(channel, { audio = '', subtitles = '', startTime } = {}) {
    const mine = ++seq;
    let p;
    let preAuth = null;
    try {
      p = await ensurePlayer();
      if (channel.drm === 1 && channel.drmId && channel.preAuthTokenUri) preAuth = await api.preAuth(channel);
    } catch (err) {
      if (mine !== seq) return false;
      throw err;
    }
    if (mine !== seq) return false;
    headers = licenseHeaders({ sessionToken: api.sessionToken(), profileId: api.profileId(), preAuth });
    p.resetConfiguration();
    p.configure({ drm: drmConfig(channel), preferredAudioLanguage: audio, ...qualityConfig(quality) });
    if (onLoadStart) onLoadStart(channel);
    try {
      await p.load(channel.uri, startTime);
    } catch (err) {
      if (mine !== seq || (err && err.code === shaka.util.Error.Code.LOAD_INTERRUPTED)) return false;
      throw err;
    }
    if (mine !== seq) return false;
    if (quality === 'max') keepHighest(p, activeLanguage(p));
    showText(p, subtitles);
    video.play()?.catch?.(() => {});
    return true;
  }

  async function stop() {
    seq++;
    if (instance) await instance.unload().catch(() => {});
  }

  function tracks() {
    if (!instance) return [];
    return [...new Set(instance.getVariantTracks().map((t) => `${t.width}x${t.height}`))];
  }

  function setQuality(q) {
    quality = q;
    if (!instance) return;
    instance.configure(qualityConfig(q));
    if (q === 'max') keepHighest(instance, activeLanguage(instance));
  }

  function audioLanguages() {
    if (!instance) return [];
    return [...new Set(instance.getAudioLanguagesAndRoles().map((l) => l.language))];
  }

  function currentAudio() {
    return instance ? activeLanguage(instance) : '';
  }

  // Throws when there is no player yet or Shaka refuses the switch.
  function selectAudio(language) {
    if (!instance) throw new Error('no player');
    instance.selectAudioLanguage(language);
    if (quality === 'max') keepHighest(instance, language);
  }

  // Subtitles in `language` when the stream has them; '' (or a language it lacks) hides them.
  function showText(p, language) {
    const on = Boolean(language) && p.getTextLanguages().includes(language);
    if (on) p.selectTextLanguage(language);
    p.setTextTrackVisibility(on);
  }

  function textLanguages() {
    if (!instance) return [];
    return [...new Set(instance.getTextLanguages())];
  }

  function currentText() {
    if (!instance || !instance.isTextTrackVisible()) return '';
    const active = instance.getTextTracks().find((t) => t.active);
    return active ? active.language : '';
  }

  // Throws when there is no player yet or Shaka refuses the switch.
  function selectText(language) {
    if (!instance) throw new Error('no player');
    showText(instance, language);
  }

  // The archive's controls. The seekable range is the programme's recording (live streams: their time-shift window).
  function range() {
    const r = instance ? instance.seekRange() : null;
    return r && Number.isFinite(r.start) && Number.isFinite(r.end) ? r : { start: 0, end: 0 };
  }

  function seekBy(seconds) {
    const { start, end } = range();
    video.currentTime = Math.min(Math.max(video.currentTime + seconds, start), Math.max(start, end - 1));
  }

  // Returns whether the picture is paused now.
  function togglePause() {
    if (video.paused) video.play()?.catch?.(() => {});
    else video.pause();
    return Boolean(video.paused);
  }

  // { pos, duration } in seconds from the start of the seekable range, and whether it is paused.
  function position() {
    const { start, end } = range();
    return { pos: Math.max(0, video.currentTime - start), duration: Math.max(0, end - start), paused: Boolean(video.paused) };
  }

  return { play, stop, tracks, seekBy, togglePause, position, setQuality, audioLanguages, currentAudio, selectAudio, textLanguages, currentText, selectText };
}
