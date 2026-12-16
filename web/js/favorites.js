// Favourite channels of one profile, kept on the account. A change shows at once; writes go to the server one at
// a time, and a failed write puts the channel back to what the server last confirmed (unless a newer change waits).
// A write is always sent for the profile it was made on, even if another profile is shown by then; only reset() drops
// writes not yet sent.
export function createFavorites({ api, store, onChange = () => {}, onError = () => {} }) {
  let profileId = null;
  let generation = 0; // bumps when the profile changes or on reset: answers for older ones change nothing
  let account = 0; // bumps on reset only: writes queued before it are never sent
  let shown = new Set();
  let confirmed = new Set();
  const pending = new Map(); // channel id -> { op, want } of its newest write not answered yet
  let opSeq = 0;
  let queue = Promise.resolve();

  const apply = (set, id, want) => { if (want) set.add(id); else set.delete(id); };

  function changed() {
    if (profileId !== null) store.setFavorites(profileId, [...shown]);
    onChange([...shown]);
  }

  async function write(acc, gen, pid, id, want, op) {
    if (acc !== account) return;
    try {
      await (want ? api.markFavorite(pid, id) : api.unmarkFavorite(pid, id));
      if (acc !== account || gen !== generation) return;
      apply(confirmed, id, want);
      if (pending.get(id)?.op === op) pending.delete(id);
    } catch (err) {
      if (acc !== account || gen !== generation) return;
      if (pending.get(id)?.op === op) {
        pending.delete(id);
        apply(shown, id, confirmed.has(id));
        changed();
      }
      onError(err);
    }
  }

  return {
    ids: () => [...shown],
    has: (id) => shown.has(String(id)),
    // Shows the cached list of a newly chosen profile at once, then the server's (pending changes kept on top).
    async load(id) {
      const pid = String(id);
      if (pid !== profileId) {
        generation++;
        profileId = pid;
        pending.clear();
        const cached = store.favorites(pid) || [];
        shown = new Set(cached);
        confirmed = new Set(cached);
        onChange([...shown]);
      }
      const gen = generation;
      const fresh = await api.favorites(pid);
      if (gen !== generation) return;
      confirmed = new Set(fresh);
      shown = new Set(fresh);
      for (const [ch, { want }] of pending) apply(shown, ch, want);
      changed();
    },
    toggle(channelId) {
      if (profileId === null) return undefined;
      const id = String(channelId);
      const want = !shown.has(id);
      const op = ++opSeq;
      apply(shown, id, want);
      pending.set(id, { op, want });
      changed();
      const acc = account;
      const gen = generation;
      const pid = profileId;
      // a throwing callback or store write must not stop the later writes
      queue = queue.then(() => write(acc, gen, pid, id, want, op)).catch(() => {});
      return want;
    },
    reset() {
      generation++;
      account++;
      profileId = null;
      shown = new Set();
      confirmed = new Set();
      pending.clear();
    },
    settled: () => queue,
  };
}
