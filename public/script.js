const form = document.querySelector('#search-form');
const search = document.querySelector('#search');
const button = form.querySelector('button');
const message = document.querySelector('#message');
const list = document.querySelector('#books');
const bookTemplate = document.querySelector('#book-template');

async function showBooks() {
  if (button.disabled) return;
  button.disabled = true;
  message.textContent = 'Загрузка…';
  list.replaceChildren();

  try {
    const query = new URLSearchParams({ q: search.value });
    const response = await fetch(`/api/books?${query}`);
    if (!response.ok) throw new Error('Ошибка загрузки');
    const books = await response.json();

    for (const book of books) {
      const item = bookTemplate.content.cloneNode(true);
      item.querySelector('h2').textContent = book.title;
      item.querySelector('p').textContent = book.author;
      item.querySelector('.availability').textContent = book.available ? 'Доступна' : 'Выдана';
      list.append(item);
    }

    message.textContent = books.length ? '' : 'Книга не найдена';
  } catch {
    message.textContent = 'Не удалось загрузить книги. Попробуйте ещё раз.';
  } finally {
    button.disabled = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  showBooks();
});
showBooks();
