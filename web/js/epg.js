// Pure helpers turning the service's EPG rows ({channelId, programs:[{i,s,e,n,sd,d,c}]}) into programmes.
// s = start in epoch seconds, e = duration in minutes, c = 1 when the programme is in the archive.

export function parseEpg(rows) {
  const byChannel = new Map();
  for (const row of rows || []) {
    if (!row || row.channelId === undefined || row.channelId === null) continue;
    const programs = (row.programs || [])
      .filter((p) => p && Number.isFinite(p.s) && Number.isFinite(p.e))
      .map((p) => ({
        id: String(p.i),
        start: p.s * 1000,
        end: (p.s + p.e * 60) * 1000,
        title: p.n || '',
        short: p.sd || '',
        description: p.d || '',
        catchup: p.c === 1,
      }))
      .sort((a, b) => a.start - b.start);
    byChannel.set(String(row.channelId), programs);
  }
  return byChannel;
}

// The incoming list is the truth for its own time window [first start, last end): older
// programmes starting inside it are dropped, so a programme whose start moved is not kept twice.
export function mergeEpg(target, incoming) {
  for (const [id, programs] of incoming) {
    if (!programs.length) continue;
    const from = Math.min(...programs.map((p) => p.start));
    const to = Math.max(...programs.map((p) => p.end));
    const kept = (target.get(id) || []).filter((p) => p.start < from || p.start >= to);
    target.set(id, [...kept, ...programs].sort((a, b) => a.start - b.start));
  }
  return target;
}

export function pruneEpg(epg, cutoffMs) {
  for (const [id, programs] of epg) epg.set(id, programs.filter((p) => p.end > cutoffMs));
  return epg;
}

export function nowNext(programs, nowMs) {
  const list = programs || [];
  const i = list.findIndex((p) => p.start <= nowMs && nowMs < p.end);
  if (i < 0) return { now: null, next: list.find((p) => p.start > nowMs) || null };
  return { now: list[i], next: list[i + 1] || null };
}

export function progress(program, nowMs) {
  if (!program) return 0;
  const span = program.end - program.start;
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (nowMs - program.start) / span));
}

// Local 00:00 today until 06:00 tomorrow.
export function daySchedule(programs, nowMs) {
  const midnight = new Date(nowMs);
  midnight.setHours(0, 0, 0, 0);
  const from = midnight.getTime();
  const to = new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() + 1, 6).getTime();
  return (programs || [])
    .filter((p) => p.end > from && p.start < to)
    .map((p) => ({ ...p, state: p.end <= nowMs ? 'past' : p.start <= nowMs ? 'now' : 'future' }));
}

export function formatTime(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
