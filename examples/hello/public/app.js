import { api } from '/webrealm.js';

const form = document.querySelector('form');
form.onsubmit = async event => {
  event.preventDefault();
  const name = document.querySelector('input').value.trim();
  const result = document.querySelector('output');
  if (!name || /[\\/]/.test(name) || ['.', '..'].includes(name)) {
    result.value = 'Please enter a name without path separators.';
    return;
  }
  try {
    const reply = await api('/api/hello/' + encodeURIComponent(name));
    result.value = reply.message;
  } catch {
    result.value = 'Could not reach the AICode handler.';
  }
};
form.requestSubmit();
