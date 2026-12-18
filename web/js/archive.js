// The archive (catch-up TV): an EPG programme marked `catchup` plays from 'playbackUrl' as product 'cutv:<its id>'.

export const ARCHIVE_DAYS = 7;
export const ARCHIVE_MS = ARCHIVE_DAYS * 24 * 60 * 60 * 1000;
export const SEEK_S = 30;

export const archiveProductId = (programme) => `cutv:${programme.id}`;

// A programme plays from the archive when it is marked and has begun within the archive's reach.
export const inArchive = (programme, nowMs) => Boolean(programme && programme.catchup && programme.start <= nowMs && programme.start > nowMs - ARCHIVE_MS);

// The channel as the player takes it, with the archive's stream and DRM in place of the live ones.
export function archiveSource(channel, playback) {
  const drm = (playback && playback.drmInfo) || {};
  if (!playback || typeof playback.uri !== 'string' || !playback.uri) throw new Error('playbackUrl: no uri');
  return {
    ...channel,
    uri: playback.uri,
    drm: drm.drmSystem,
    drmId: drm.drmId,
    licenseProxyUri: drm.licenseProxyUri,
    preAuthTokenUri: drm.preAuthTokenUri,
    preAuthType: 'CUTV',
  };
}
