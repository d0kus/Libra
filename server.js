const express = require('express');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const sqlite = require('node:sqlite');
const {
  addAuth,
  requireLibrarian,
  requireLibrarianPage,
  requireAdministrator,
  requireAdministratorPage,
} = require('./auth');

const Database = sqlite.Database ?? sqlite.DatabaseSync;
const db = new Database(join(__dirname, 'library.db'), { timeout: 3000 });

// Несколько запросов сохраняются как одно изменение базы.
function inTransaction(action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const schemaFiles = [
  'schema.sql',
  'readers.sql',
  'loans.sql',
  'returns.sql',
  'due-dates.sql',
  'users.sql',
  'archive-books.sql',
  'archive-readers.sql',
];

// Версия базы показывает, сколько SQL-файлов уже применено.
inTransaction(() => {
  const version = db.prepare('PRAGMA user_version').get().user_version;
  const pendingFiles = schemaFiles.slice(version);

  for (const file of pendingFiles) {
    const sql = readFileSync(join(__dirname, 'sql', file), 'utf8');
    db.exec(sql);
  }
  if (pendingFiles.length > 0) {
    db.exec(`PRAGMA user_version = ${schemaFiles.length}`);
  }
});

const app = express();
const port = process.env.PORT || 3000;
const publicDir = join(__dirname, 'public');
const parseJson = express.json();

app.use(express.static(publicDir));
addAuth(app, db, parseJson);

app.get(['/login', '/admin/login'], (_req, res) => {
  res.sendFile(join(publicDir, 'login.html'));
});

app.get(['/readers', '/readers.html'], requireLibrarianPage, (_req, res) => {
  res.sendFile(join(__dirname, 'staff', 'readers.html'));
});

app.get(['/loans', '/loans.html'], requireLibrarianPage, (_req, res) => {
  res.sendFile(join(__dirname, 'staff', 'loans.html'));
});

app.get('/admin', requireAdministratorPage, (_req, res) => {
  res.sendFile(join(__dirname, 'staff', 'admin.html'));
});

app.get('/admin/readers', requireAdministratorPage, (_req, res) => {
  res.sendFile(join(__dirname, 'staff', 'admin-readers.html'));
});

app.use(['/api/readers', '/api/loans'], requireLibrarian);
app.use('/api/admin', requireAdministrator);

// SQLite хранит доступность как 0 или 1, а API отдаёт false или true.
const listBooks = db.prepare(`
  SELECT id, title, author, available
  FROM books WHERE archived = 0
  ORDER BY id
`);
app.get('/api/books', (req, res) => {
  const query = req.query.q;
  const search = typeof query === 'string' ? query.trim().toLowerCase() : '';

  const books = listBooks.all()
    .filter((book) => book.title.toLowerCase().includes(search) || book.author.toLowerCase().includes(search))
    .map((book) => ({ ...book, available: Boolean(book.available) }));

  res.json(books);
});

const addBook = db.prepare('INSERT INTO books (title, author) VALUES (?, ?)');
const editBook = db.prepare(`
  UPDATE books SET title = ?, author = ?
  WHERE id = ? AND archived = 0
  RETURNING id, title, author, available
`);
const findCatalogBook = db.prepare('SELECT available FROM books WHERE id = ? AND archived = 0');
const archiveBook = db.prepare('UPDATE books SET archived = 1 WHERE id = ?');
const invalidBook = 'Введите название до 160 символов и автора до 120 символов.';

function readBook(body) {
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const author = typeof body?.author === 'string' ? body.author.trim() : '';
  if (!title || title.length > 160 || !author || author.length > 120) {
    return null;
  }
  return { title, author };
}

function isId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

app.post('/api/admin/books', parseJson, (req, res) => {
  const book = readBook(req.body);
  if (!book) return res.status(400).json({ error: invalidBook });

  const result = addBook.run(book.title, book.author);
  res.status(201).json({ id: result.lastInsertRowid, ...book, available: true });
});

app.put('/api/admin/books/:id', parseJson, (req, res) => {
  const id = Number(req.params.id);
  if (!isId(id)) return res.status(400).json({ error: 'Неверный номер книги.' });

  const book = readBook(req.body);
  if (!book) return res.status(400).json({ error: invalidBook });

  const updated = editBook.get(book.title, book.author, id);
  if (!updated) return res.status(404).json({ error: 'Книга не найдена в каталоге.' });
  res.json({ ...updated, available: Boolean(updated.available) });
});

app.delete('/api/admin/books/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!isId(id)) return res.status(400).json({ error: 'Неверный номер книги.' });

  const book = inTransaction(() => {
    const currentBook = findCatalogBook.get(id);
    if (currentBook?.available === 1) archiveBook.run(id);
    return currentBook;
  });

  if (!book) return res.status(404).json({ error: 'Книга не найдена в каталоге.' });
  if (!book.available) {
    return res.status(409).json({ error: 'Сначала оформите возврат книги.' });
  }
  res.sendStatus(204);
});

const bookReport = db.prepare(`
  SELECT COUNT(*) AS total,
         COUNT(CASE WHEN available = 1 THEN 1 END) AS available,
         COUNT(CASE WHEN available = 0 THEN 1 END) AS issued,
         (SELECT COUNT(*) FROM loans
          JOIN books AS loan_book ON loan_book.id = loans.book_id
          WHERE returned_at IS NULL
            AND loan_book.archived = 0
            AND due_date < COALESCE(?, date('now', 'localtime'))) AS overdue
  FROM books WHERE archived = 0
`);

app.get('/api/admin/report', (req, res) => {
  const date = req.query.date;
  if (date !== undefined && !isCalendarDate(date)) {
    return res.status(400).json({ error: 'Некорректная дата отчёта.' });
  }

  res.json(bookReport.get(date ?? null));
});

const listReaders = db.prepare('SELECT id, name FROM readers WHERE archived = 0 ORDER BY id');
const addReader = db.prepare('INSERT INTO readers (name) VALUES (?)');
const editReader = db.prepare('UPDATE readers SET name = ? WHERE id = ? AND archived = 0 RETURNING id, name');
const readerDetails = `
  SELECT readers.id, readers.name,
         EXISTS (SELECT 1 FROM loans
                 WHERE reader_id = readers.id AND returned_at IS NULL) AS hasActiveLoans
  FROM readers WHERE archived = 0
`;
const listAdminReaders = db.prepare(`${readerDetails} ORDER BY readers.id`);
const findAdminReader = db.prepare(`${readerDetails} AND readers.id = ?`);
const archiveReader = db.prepare('UPDATE readers SET archived = 1 WHERE id = ?');
const invalidReaderName = 'Введите имя длиной от 1 до 100 символов.';

function readReaderName(body) {
  if (typeof body?.name !== 'string') return '';
  const name = body.name.trim();
  return name.length <= 100 ? name : '';
}

app.get('/api/readers', (_req, res) => {
  res.json(listReaders.all());
});

app.get('/api/admin/readers', (_req, res) => {
  const readers = listAdminReaders.all().map((reader) => ({
    ...reader,
    hasActiveLoans: Boolean(reader.hasActiveLoans),
  }));
  res.json(readers);
});

app.post('/api/readers', parseJson, (req, res) => {
  const name = readReaderName(req.body);
  if (!name) return res.status(400).json({ error: invalidReaderName });

  const result = addReader.run(name);
  res.status(201).json({ id: result.lastInsertRowid, name });
});

app.put('/api/admin/readers/:id', parseJson, (req, res) => {
  const id = Number(req.params.id);
  if (!isId(id)) return res.status(400).json({ error: 'Неверный номер читателя.' });

  const name = readReaderName(req.body);
  if (!name) return res.status(400).json({ error: invalidReaderName });

  const reader = editReader.get(name, id);
  if (!reader) return res.status(404).json({ error: 'Читатель не найден.' });
  res.json(reader);
});

app.delete('/api/admin/readers/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!isId(id)) return res.status(400).json({ error: 'Неверный номер читателя.' });

  const reader = inTransaction(() => {
    const current = findAdminReader.get(id);
    if (current && !current.hasActiveLoans) archiveReader.run(id);
    return current;
  });

  if (!reader) return res.status(404).json({ error: 'Читатель не найден.' });
  if (reader.hasActiveLoans) {
    return res.status(409).json({ error: 'Сначала оформите возврат всех книг читателя.' });
  }
  res.sendStatus(204);
});

const listLoans = db.prepare(`
  SELECT loans.id, books.title, readers.name,
         loans.returned_at AS returnedAt, loans.due_date AS dueDate
  FROM loans
  JOIN books ON books.id = loans.book_id
  JOIN readers ON readers.id = loans.reader_id
  ORDER BY loans.id DESC
`);
const findReader = db.prepare('SELECT id FROM readers WHERE id = ? AND archived = 0');
const markBookIssued = db.prepare('UPDATE books SET available = 0 WHERE id = ? AND available = 1 AND archived = 0');
const addLoan = db.prepare('INSERT INTO loans (book_id, reader_id, due_date) VALUES (?, ?, ?)');
const findLoan = db.prepare('SELECT book_id, returned_at FROM loans WHERE id = ?');
const closeLoan = db.prepare('UPDATE loans SET returned_at = CURRENT_TIMESTAMP WHERE id = ?');
const markBookAvailable = db.prepare('UPDATE books SET available = 1 WHERE id = ?');

app.get('/api/loans', (_req, res) => {
  res.json(listLoans.all());
});

function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  if (value.startsWith('0000')) return false;

  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

app.post('/api/loans', parseJson, (req, res) => {
  const { bookId, readerId, dueDate } = req.body ?? {};
  if (!isId(bookId) || !isId(readerId)) {
    return res.status(400).json({ error: 'Выберите книгу и читателя.' });
  }
  if (dueDate !== undefined && !isCalendarDate(dueDate)) {
    return res.status(400).json({ error: 'Укажите корректный срок возврата.' });
  }
  const result = inTransaction(() => {
    if (!findReader.get(readerId)) {
      return { status: 404, error: 'Читатель не найден.' };
    }
    if (markBookIssued.run(bookId).changes === 0) {
      return { status: 409, error: 'Книга недоступна для выдачи.' };
    }
    const loan = addLoan.run(bookId, readerId, dueDate ?? null);
    return { id: loan.lastInsertRowid };
  });

  if (result.error) {
    return res.status(result.status).json({ error: result.error });
  }
  res.status(201).json(result);
});

app.put('/api/loans/:id/return', (req, res) => {
  const id = Number(req.params.id);
  if (!isId(id)) {
    return res.status(400).json({ error: 'Неверный номер выдачи.' });
  }

  const loan = inTransaction(() => {
    const currentLoan = findLoan.get(id);
    if (currentLoan && !currentLoan.returned_at) {
      closeLoan.run(id);
      markBookAvailable.run(currentLoan.book_id);
    }
    return currentLoan;
  });

  if (!loan) {
    return res.status(404).json({ error: 'Выдача не найдена.' });
  }
  if (loan.returned_at) {
    return res.status(409).json({ error: 'Эта книга уже возвращена по выбранной записи.' });
  }
  res.sendStatus(204);
});

app.listen(port, '127.0.0.1', (error) => {
  if (error) {
    console.error(`Не удалось запустить Libra на порту ${port}: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  console.log(`Каталог доступен по адресу http://127.0.0.1:${port}/`);
});
