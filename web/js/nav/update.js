// The "new version" window: release notes scrolled with up/down, Zainstaluj / Później, then the download.
export const NOTES_LINES = 9; // notes lines the window shows at once
export const UPDATE_BUTTONS = ['install', 'later'];
export const NOTES_WIDTH = 58; // characters of a notes line that fit the window

// The notes as the window shows them: long lines wrapped at spaces, so that one line here is one line on screen.
export function noteLines(notes) {
  const out = [];
  for (const line of notes ? notes.split('\n') : []) {
    let rest = line;
    while (rest.length > NOTES_WIDTH) {
      const cut = rest.lastIndexOf(' ', NOTES_WIDTH);
      const at = cut > 0 ? cut : NOTES_WIDTH;
      out.push(rest.slice(0, at));
      rest = '  ' + rest.slice(at).trimStart();
    }
    out.push(rest);
  }
  return out;
}

// A release found by the update checker: shown over whatever is open, but never over a profile pick.
export function offerUpdate(s, release) {
  if (s.screen !== 'watch' || s.mustPickProfile || (s.update && s.update.phase === 'download')) return;
  s.update = { ...release, phase: 'offer', button: 0, scroll: 0, percent: 0 };
  s.overlay = 'update';
  s.digits = '';
  s.banner = false;
}

export function onUpdateKey(s, key, fx) {
  const u = s.update;
  if (!u) {
    s.overlay = null;
    return;
  }
  if (u.phase === 'download') {
    // Back only hides the window: the download goes on and the system installer still asks when it is done.
    if (key === 'back') closeUpdate(s);
    return;
  }
  if (u.phase === 'error') {
    if (key === 'ok' || key === 'back') closeUpdate(s);
    return;
  }
  const lines = noteLines(u.notes).length;
  switch (key) {
    case 'up':
    case 'down': {
      const max = Math.max(0, lines - NOTES_LINES);
      s.update = { ...u, scroll: Math.min(max, Math.max(0, u.scroll + (key === 'down' ? 1 : -1))) };
      break;
    }
    case 'left':
    case 'right':
      s.update = { ...u, button: key === 'left' ? 0 : 1 };
      break;
    case 'ok':
      if (UPDATE_BUTTONS[u.button] === 'install') {
        s.update = { ...u, phase: 'download', percent: 0 };
        fx.push({ type: 'installUpdate', url: u.url, size: u.size });
      } else {
        closeUpdate(s);
      }
      break;
    case 'back':
      closeUpdate(s);
      break;
    default:
      break;
  }
}

// Progress (0–100) of the download; 'error' ends it, 'cancelled' (the system installer closed without installing)
// offers Zainstaluj again.
export function onUpdateProgress(s, percent) {
  if (s.update && s.update.phase === 'download') s.update = { ...s.update, percent: Math.max(0, Math.min(100, Math.round(percent))) };
}

export function onUpdateResult(s, result) {
  if (!s.update) return;
  if (result === 'error') s.update = { ...s.update, phase: 'error' };
  else if (result === 'cancelled' && s.update.phase === 'download') s.update = { ...s.update, phase: 'offer', button: 0 };
}

function closeUpdate(s) {
  s.update = null;
  if (s.overlay === 'update') s.overlay = null;
}
