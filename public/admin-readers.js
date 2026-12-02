const form = document.querySelector('#reader-edit-form');
const nameInput = document.querySelector('#reader-name');
const saveButton = form.querySelector('button[type="submit"]');
const cancelButton = document.querySelector('#cancel-edit');
const readerTemplate = document.querySelector('#reader-template');
const list = document.querySelector('#admin-readers');
const message = document.querySelector('#message');
const readersMessage = document.querySelector('#readers-message');
let editingReader = null;

function startEditing(reader) {
  editingReader = reader;
  nameInput.value = reader.name;
  message.textContent = '';
  form.hidden = false;
  nameInput.focus();
}

function closeForm() {
  editingReader = null;
  form.hidden = true;
  form.reset();
  message.textContent = '';
}

function setBusy(busy) {
  saveButton.disabled = busy;
  cancelButton.disabled = busy;
  for (const button of list.querySelectorAll('button')) {
    button.disabled = busy || button.hasAttribute('data-unavailable');
  }
}

function redirectIfSignedOut(response) {
  if (response.status !== 401 && response.status !== 403) return false;
  window.location.replace('/admin/login?next=%2Fadmin%2Freaders');
  return true;
}

async function loadReaders() {
  try {
    const response = await fetch('/api/admin/readers');
    if (redirectIfSignedOut(response)) return;
    if (!response.ok) throw new Error();
    const readers = await response.json();

    list.replaceChildren();
    for (const reader of readers) {
      const item = readerTemplate.content.cloneNode(true);
      item.querySelector('.reader-name').textContent = reader.name;
      const editButton = item.querySelector('.edit-reader');
      editButton.disabled = saveButton.disabled;
      editButton.setAttribute('aria-label', `Редактировать читателя ${reader.name}`);
      editButton.addEventListener('click', () => startEditing(reader));

      const archiveButton = item.querySelector('.archive-reader');
      archiveButton.setAttribute('aria-label', `Удалить читателя ${reader.name}`);
      archiveButton.disabled = saveButton.disabled || reader.hasActiveLoans;
      if (reader.hasActiveLoans) {
        archiveButton.setAttribute('data-unavailable', '');
        item.querySelector('.availability').hidden = false;
      }
      archiveButton.addEventListener('click', () => {
        changeReader(reader.id, { method: 'DELETE' }, 'Читатель убран из списка.');
      });
      list.append(item);
    }
    readersMessage.textContent = readers.length ? '' : 'Читателей пока нет.';
  } catch {
    readersMessage.textContent = 'Не удалось загрузить читателей. Обновите страницу.';
  }
}

async function changeReader(id, options, successMessage) {
  if (saveButton.disabled) return;
  setBusy(true);
  message.textContent = '';

  try {
    const response = await fetch(`/api/admin/readers/${id}`, options);
    if (redirectIfSignedOut(response)) return;
    if (!response.ok) {
      const result = await response.json();
      message.textContent = result.error;
      if (response.status === 409) await loadReaders();
      return;
    }

    if (editingReader?.id === id) closeForm();
    message.textContent = successMessage;
    await loadReaders();
  } catch {
    message.textContent = 'Не удалось сохранить изменение. Попробуйте ещё раз.';
  } finally {
    setBusy(false);
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!editingReader) return;
  changeReader(editingReader.id, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nameInput.value }),
  }, 'Имя читателя сохранено.');
});

cancelButton.addEventListener('click', closeForm);
loadReaders();
