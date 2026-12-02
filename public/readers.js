const form = document.querySelector('#reader-form');
const nameInput = document.querySelector('#reader-name');
const button = form.querySelector('button');
const message = document.querySelector('#message');
const list = document.querySelector('#readers');

function showReader(reader) {
  const item = document.createElement('li');
  item.textContent = reader.name;
  list.append(item);
}

async function loadReaders() {
  message.textContent = 'Загрузка…';

  try {
    const response = await fetch('/api/readers');
    if (!response.ok) throw new Error();
    const readers = await response.json();

    for (const reader of readers) {
      showReader(reader);
    }
    message.textContent = readers.length ? '' : 'Пока нет читателей.';
    button.disabled = false;
  } catch {
    message.textContent = 'Не удалось загрузить читателей. Обновите страницу.';
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  message.textContent = '';

  try {
    const response = await fetch('/api/readers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nameInput.value }),
    });
    if (response.status === 400) {
      const result = await response.json();
      message.textContent = result.error;
      return;
    }
    if (!response.ok) throw new Error();

    showReader(await response.json());
    form.reset();
    message.textContent = 'Читатель добавлен.';
  } catch {
    message.textContent = 'Не удалось добавить читателя. Попробуйте ещё раз.';
  } finally {
    button.disabled = false;
  }
});

loadReaders();
