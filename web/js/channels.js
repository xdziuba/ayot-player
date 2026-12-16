// Pure helpers for the channel list.

// OTT TV channels that a browser can play: no DRM or Widevine, and part of the user's package.
// Root-relative icon paths are served by the service's site; absolute URLs are kept as they are.
export function resolveIcon(icon, siteOrigin) {
  const s = icon || '';
  return siteOrigin && /^\/[^/]/.test(s) ? siteOrigin + s : s;
}

// Categories of a channel from the API's extendedList ([{ id, name, pos }], pos as text).
function categoriesOf(list) {
  return (Array.isArray(list) ? list : [])
    .filter((e) => e && e.id != null && e.name)
    .map((e) => ({ id: String(e.id), name: String(e.name), pos: Number(e.pos) || 0 }));
}

export function playableChannels(raw, { siteOrigin = '' } = {}) {
  return (raw || [])
    .filter((c) => c && c.origin === 2 && c.service === 1 && (c.drm === 0 || c.drm === 1) && c.isAvailable)
    .map((c) => ({
      id: String(c.id),
      lcn: Number(c.lcn) || 0,
      name: c.name || '',
      icon: resolveIcon(c.icon, siteOrigin),
      uri: c.uri,
      drm: c.drm,
      drmId: c.drmId || '',
      licenseProxyUri: c.licenseProxyUri || '',
      preAuthTokenUri: c.preAuthTokenUri || '',
      // 'inside': the service plays it only in the operator's own network (it checks this inconsistently).
      homeOnly: c.presentation_details === 'inside',
      categories: categoriesOf(c.extendedList),
    }))
    .sort((a, b) => a.lcn - b.lcn || a.name.localeCompare(b.name));
}

// Next/previous id with wrap-around; an unknown current id starts from the first channel.
export function stepId(ids, currentId, delta) {
  if (!ids.length) return null;
  const i = currentId == null ? -1 : ids.indexOf(String(currentId));
  if (i < 0) return ids[0];
  const n = ids.length;
  return ids[(((i + delta) % n) + n) % n];
}

export function startChannel(list, lastId) {
  return list.find((c) => c.id === String(lastId)) || list[0] || null;
}
