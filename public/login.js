const form = document.querySelector('#login-form');
const title = document.querySelector('#login-title');
const login = document.querySelector('#login');
const password = document.querySelector('#password');
const button = form.querySelector('button');
const message = document.querySelector('#message');
const librarianSetup = document.querySelector('#librarian-setup');
const adminLogin = window.location.pathname.toLowerCase().startsWith('/admin/');
const role = adminLogin ? 'administrator' : 'librarian';
const nextPage = new URLSearchParams(window.location.search).get('next');
let destination = '/loans';
if (nextPage === '/readers') destination = '/readers';
if (adminLogin || nextPage === '/admin') destination = '/admin';
if (nextPage === '/admin/readers') destination = '/admin/readers';
let setupRequired = false;

async function loadLogin() {
  if (adminLogin) title.textContent = 'Вход для администратора';
  try {
    const account = await loadSessionStatus(role);
    if (!account) throw new Error();

    if (account.authenticated) {
      window.location.replace(destination);
      return;
    }

    login.value = account.login;
    setupRequired = account.setupRequired;
    if (setupRequired) {
      if (!account.canSetUp) {
        form.hidden = true;
        librarianSetup.querySelector('a').href = `/login?next=${encodeURIComponent(destination)}`;
        librarianSetup.hidden = false;
        return;
      }

      title.textContent = adminLogin ? 'Создайте пароль администратора' : 'Создайте пароль библиотекаря';
      login.readOnly = true;
      password.minLength = 8;
      password.autocomplete = 'new-password';
      button.textContent = 'Создать пароль';
      message.textContent = 'Пароль должен содержать от 8 до 128 символов.';
    }
    button.disabled = false;
  } catch {
    message.textContent = 'Не удалось загрузить страницу входа. Обновите страницу.';
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  message.textContent = '';

  try {
    const url = setupRequired ? '/api/auth/setup' : '/api/auth/login';
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: login.value, password: password.value, role }),
    });
    if (response.ok) {
      window.location.replace(destination);
      return;
    }

    const result = await response.json();
    message.textContent = result.error;
  } catch {
    message.textContent = 'Не удалось войти. Попробуйте ещё раз.';
  }
  button.disabled = false;
});

loadLogin();
