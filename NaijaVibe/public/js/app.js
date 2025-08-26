
document.addEventListener('DOMContentLoaded', () => {
  const q = new URLSearchParams(window.location.search).get('q');
  const input = document.querySelector('input[name="q"]');
  if (input && q) input.value = q;
});
