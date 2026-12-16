// The loading box of a channel start: 'Ładowanie kanału…' after 800 ms, 'Przygotowanie odtwarzania…' after 5 s,
// while isCurrent() holds (a newer channel owns the box). Returns hide().
export function showLoading(box, isCurrent) {
  const shortWait = setTimeout(() => {
    if (isCurrent()) {
      box.textContent = 'Ładowanie kanału…';
      box.hidden = false;
    }
  }, 800);
  const longWait = setTimeout(() => {
    if (isCurrent()) box.textContent = 'Przygotowanie odtwarzania…';
  }, 5000);
  return () => {
    clearTimeout(shortWait);
    clearTimeout(longWait);
    if (isCurrent()) box.hidden = true;
  };
}
