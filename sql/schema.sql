CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0, 1))
);

INSERT INTO books (title, author) VALUES
  ('Мастер и Маргарита', 'Михаил Булгаков'),
  ('Капитанская дочка', 'Александр Пушкин'),
  ('Преступление и наказание', 'Фёдор Достоевский');
