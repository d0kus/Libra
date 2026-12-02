const form = document.querySelector('#book-form');
const formTitle = document.querySelector('#book-form-title');
const titleInput = document.querySelector('#book-title');
const authorInput = document.querySelector('#book-author');
const submitButton = form.querySelector('button[type="submit"]');
const cancelButton = document.querySelector('#cancel-edit');
const message = document.querySelector('#message');
const report = document.querySelector('#report');
const reportMessage = document.querySelector('#report-message');
const bookList = document.querySelector('#admin-books');
const bookTemplate = document.querySelector('#admin-book-template');
const booksMessage = document.querySelector('#books-message');
const archiveMessage = document.querySelector('#archive-message');
let editingId = null;
let refreshRequest;

function todayForReport() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function loadReport(signal) {
  try {
    const response = await fetch(`/api/admin/report?date=${todayForReport()}`, { signal });
    if (response.status === 401 || response.status === 403) {
      window.location.replace('/admin/login');
      return;
    }
    if (!response.ok) throw new Error();

    const counts = await response.json();
    if (signal.aborted) return;
    for (const field of report.querySelectorAll('[data-count]')) {
      field.textContent = counts[field.dataset.count];
    }
    report.hidden = false;
    reportMessage.textContent = '';
  } catch {
    if (signal.aborted) return;
    report.hidden = true;
    reportMessage.textContent = 'Не удалось загрузить отчёт. Обновите страницу.';
  }
}

function resetBookForm() {
  form.reset();
  editingId = null;
  formTitle.textContent = 'Добавить книгу';
  submitButton.textContent = 'Добавить';
  cancelButton.hidden = true;
  message.textContent = '';
}

function startEditing(book) {
  editingId = book.id;
  formTitle.textContent = 'Редактировать книгу';
  titleInput.value = book.title;
  authorInput.value = book.author;
  submitButton.textContent = 'Сохранить';
  cancelButton.hidden = false;
  message.textContent = '';
  titleInput.focus();
}

function setBookBusy(busy) {
  submitButton.disabled = busy;
  cancelButton.disabled = busy;
  for (const action of bookList.querySelectorAll('button')) {
    action.disabled = busy || action.hasAttribute('data-unavailable');
  }
}

async function loadBooks(signal) {
  try {
    const response = await fetch('/api/books', { cache: 'no-store', signal });
    if (!response.ok) throw new Error();
    const books = await response.json();
    if (signal.aborted) return;

    bookList.replaceChildren();
    for (const book of books) {
      const item = bookTemplate.content.cloneNode(true);
      item.querySelector('h3').textContent = book.title;
      item.querySelector('p').textContent = book.author;
      item.querySelector('.availability').textContent = book.available ? 'Доступна' : 'Выдана';

      const editButton = item.querySelector('.edit-book');
      editButton.setAttribute('aria-label', `Редактировать книгу «${book.title}»`);
      editButton.addEventListener('click', () => startEditing(book));

      const archiveButton = item.querySelector('.archive-book');
      archiveButton.setAttribute('aria-label', `Убрать из каталога книгу «${book.title}»`);
      if (!book.available) {
        archiveButton.setAttribute('data-unavailable', '');
        archiveButton.title = 'Сначала оформите возврат книги.';
      }
      archiveButton.addEventListener('click', () => hideBook(book));
      bookList.append(item);
    }

    setBookBusy(submitButton.disabled);
    booksMessage.textContent = books.length ? '' : 'В каталоге пока нет книг.';
  } catch {
    if (signal.aborted) return;
    booksMessage.textContent = 'Не удалось загрузить книги. Обновите страницу.';
  }
}

async function refreshAdmin() {
  refreshRequest?.abort();
  refreshRequest = new AbortController();
  const { signal } = refreshRequest;
  await Promise.all([loadBooks(signal), loadReport(signal)]);
}

async function changeBook(url, options, status) {
  if (submitButton.disabled) return null;
  setBookBusy(true);
  status.textContent = '';

  try {
    const response = await fetch(url, options);
    if (response.status === 401 || response.status === 403) {
      window.location.replace('/admin/login');
      return null;
    }

    const result = response.status === 204 ? {} : await response.json();
    if (!response.ok) {
      status.textContent = result.error;
      if (response.status === 409 || response.status === 404) await refreshAdmin();
      return null;
    }

    await refreshAdmin();
    return result;
  } catch {
    status.textContent = 'Не удалось сохранить изменение. Попробуйте ещё раз.';
    return null;
  } finally {
    setBookBusy(false);
  }
}

async function hideBook(book) {
  const result = await changeBook(`/api/admin/books/${book.id}`, { method: 'DELETE' }, archiveMessage);
  if (!result) return;

  if (editingId === book.id) resetBookForm();
  archiveMessage.textContent = `Книга «${book.title}» убрана из каталога.`;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const isEditing = editingId !== null;
  const url = isEditing ? `/api/admin/books/${editingId}` : '/api/admin/books';
  const result = await changeBook(url, {
    method: isEditing ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: titleInput.value, author: authorInput.value }),
  }, message);
  if (!result) return;

  resetBookForm();
  message.textContent = isEditing ? 'Изменения сохранены.' : `Книга «${result.title}» добавлена в каталог.`;
});

cancelButton.addEventListener('click', resetBookForm);
refreshAdmin();
