// Account profiles: the list from the API, the choice at start and the kid-profile lock.

export function normalizeProfiles(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((p) => p && p.id != null)
    .map((p) => ({ id: String(p.id), name: String(p.profile_name || ''), isKid: Boolean(p.isKid), order: Number(p.order) || 0 }))
    .sort((a, b) => a.order - b.order);
}

// The profile to use without asking: the remembered one while it exists, else the only one; null means ask.
export function chooseProfile(profiles, rememberedId) {
  if (rememberedId != null) {
    const kept = profiles.find((p) => p.id === String(rememberedId));
    if (kept) return kept.id;
  }
  return profiles.length === 1 ? profiles[0].id : null;
}

// A kid profile never switches to another one in the app: the user logs out and in again instead.
export function canSwitchProfile(profiles, currentId) {
  const current = profiles.find((p) => p.id === String(currentId));
  return profiles.length >= 2 && !(current && current.isKid);
}
