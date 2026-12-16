let hideTimer = null;

export function showToast(el, text, ms = 3000) {
  el.textContent = text;
  el.hidden = false;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => { el.hidden = true; }, ms);
}
