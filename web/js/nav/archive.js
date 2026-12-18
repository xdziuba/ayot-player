// The archive on the watch screen: OK pauses, Left/Right seek, Back returns to the channel live.
import { SEEK_S } from '../archive.js';
import { showBanner, setCurrent } from './common.js';

// event: { id: channel id, programme } from the grid or "Od początku".
export function startArchive(s, event, fx) {
  const id = String(event.id);
  const p = event.programme;
  s.overlay = null;
  s.pendingId = null;
  s.radio = null;
  if (id !== s.currentId) setCurrent(s, id, fx); // clears the archive of the channel before: set below
  else fx.push({ type: 'play', id });
  s.archive = { channelId: id, id: String(p.id), title: p.title || '', start: p.start, end: p.end };
  s.archivePaused = false;
  showBanner(s, fx, false);
}

export function leaveArchive(s, fx) {
  if (!s.archive) return;
  s.archive = null;
  s.archivePaused = false;
  fx.push({ type: 'play', id: s.currentId });
  showBanner(s, fx, false);
}

// Keys the archive takes from the watch screen; false leaves the key to it.
export function onArchiveKey(s, key, fx) {
  switch (key) {
    case 'ok':
      fx.push({ type: 'archivePause' });
      showBanner(s, fx, false);
      return true;
    case 'left':
    case 'right':
    case 'dayBack':
    case 'dayForward':
      fx.push({ type: 'archiveSeek', seconds: key === 'left' || key === 'dayBack' ? -SEEK_S : SEEK_S });
      showBanner(s, fx, false);
      return true;
    case 'back':
      leaveArchive(s, fx);
      return true;
    default:
      return false;
  }
}
