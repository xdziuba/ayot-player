// The launcher's home screen, written by the shell: the favourite channels row, the "watch next" entry, and
// what a tile asks to open. Pure.
import { nowNext } from './epg.js';
import { inArchive } from './archive.js';

export const HOME_MAX = 30;

// The favourites row: in the profile's order, with what is on now.
export function homeChannels({ favorites, byId, epg, nowMs }) {
  return favorites.filter((id) => byId.has(id)).slice(0, HOME_MAX).map((id) => {
    const c = byId.get(id);
    const { now } = nowNext(epg.get(id), nowMs);
    return { id, name: c.name, icon: c.icon, now: now ? now.title : '' };
  });
}

// The archived programme left unfinished, for "watch next".
export function watchNextEntry({ archive, channel, pos, duration }) {
  const { channelId, id, title, start, end } = archive;
  return { channelId, id, title, start, end, channelName: channel ? channel.name : '', icon: channel ? channel.icon : '', pos, duration };
}

// A tile's request (JSON from the shell) → { channel } | { archive: programme, channelId, pos } | { gone, channelId } | null.
export function launchAction(json, { hasChannel, nowMs }) {
  let l;
  try {
    l = JSON.parse(json || 'null');
  } catch {
    return null;
  }
  if (!l || typeof l !== 'object') return null;
  if (typeof l.channel === 'string' && hasChannel(l.channel)) return { channel: l.channel };
  const a = l.archive;
  if (!a || typeof a !== 'object' || typeof a.channelId !== 'string' || !hasChannel(a.channelId)) return null;
  const programme = { id: String(a.id), title: String(a.title || ''), start: Number(a.start), end: Number(a.end), catchup: true };
  if (!inArchive(programme, nowMs)) return { gone: true, channelId: a.channelId };
  return { archive: programme, channelId: a.channelId, pos: Number(a.pos) || 0 };
}
