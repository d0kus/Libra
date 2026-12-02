CREATE TABLE users (
  login TEXT PRIMARY KEY NOT NULL,
  role TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL
);
