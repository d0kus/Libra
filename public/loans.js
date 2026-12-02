const form = document.querySelector('#loan-form');
const bookSelect = document.querySelector('#book');
const readerSelect = document.querySelector('#reader');
const dueDateInput = document.querySelector('#due-date');
const button = form.querySelector('button');
const message = document.querySelector('#message');
const loansMessage = document.querySelector('#loans-message');
const list = document.querySelector('#loans');
const loanTemplate = document.querySelector('#loan-template');
let saving = false;

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error();
  return response.json();
}

function getLoanStatus(loan, today) {
  if (loan.returnedAt) return 'Возвращена';
  if (loan.dueDate && new Date(`${loan.dueDate}T00:00:00`) < today) return 'Просрочена';
  return 'Выдана';
}

async function loadLoans() {
  button.disabled = true;

  try {
    const [books, readers, loans] = await Promise.all([
      getJson('/api/books'),
      getJson('/api/readers'),
      getJson('/api/loans'),
    ]);
    const availableBooks = books.filter((book) => book.available);

    bookSelect.replaceChildren(new Option(availableBooks.length ? 'Выберите книгу' : 'Нет доступных книг', ''));
    for (const book of availableBooks) {
      bookSelect.add(new Option(book.title, book.id));
    }

    readerSelect.replaceChildren(new Option(readers.length ? 'Выберите читателя' : 'Добавьте читателя в разделе «Читатели»', ''));
    for (const reader of readers) {
      readerSelect.add(new Option(reader.name, reader.id));
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    list.replaceChildren();
    for (const loan of loans) {
      const item = loanTemplate.content.cloneNode(true);
      item.querySelector('.loan-description').textContent = `${loan.title} — ${loan.name}`;

      const status = item.querySelector('.availability');
      status.textContent = getLoanStatus(loan, today);
      status.classList.toggle('overdue', status.textContent === 'Просрочена');

      if (loan.dueDate) {
        const dateLabel = item.querySelector('.loan-due-date');
        const date = dateLabel.querySelector('time');
        date.dateTime = loan.dueDate;
        date.textContent = new Date(`${loan.dueDate}T00:00:00Z`).toLocaleDateString('ru-RU', { timeZone: 'UTC' });
        dateLabel.hidden = false;
      }

      const returnButton = item.querySelector('button');
      if (loan.returnedAt) {
        returnButton.remove();
      } else {
        returnButton.setAttribute('aria-label', `Вернуть книгу «${loan.title}»`);
        returnButton.addEventListener('click', () => {
          saveLoan(`/api/loans/${loan.id}/return`, { method: 'PUT' }, 'Книга возвращена.');
        });
      }
      list.append(item);
    }

    loansMessage.textContent = loans.length ? '' : 'Пока нет выдач.';
    button.disabled = !availableBooks.length || !readers.length;
  } catch {
    loansMessage.textContent = 'Не удалось загрузить данные. Обновите страницу.';
  }
}

async function saveLoan(url, options, successMessage) {
  if (saving) return;
  saving = true;
  button.disabled = true;
  for (const returnButton of list.querySelectorAll('button')) {
    returnButton.disabled = true;
  }
  message.textContent = '';

  try {
    const response = await fetch(url, options);
    if (response.ok) {
      message.textContent = successMessage;
    } else {
      const result = await response.json();
      message.textContent = result.error;
    }
  } catch {
    message.textContent = 'Не удалось подтвердить действие. Проверьте журнал.';
  }

  await loadLoans();
  saving = false;
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (button.disabled) return;
  saveLoan('/api/loans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      bookId: Number(bookSelect.value),
      readerId: Number(readerSelect.value),
      dueDate: dueDateInput.value,
    }),
  }, 'Книга выдана.');
});

loadLoans();
