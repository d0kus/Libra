const sessionStatus = document.querySelector('#session-status');
const logoutForm = document.querySelector('#session-logout');
let sessionStatusRequest = 0;

async function loadSessionStatus(role = 'librarian') {
  const request = ++sessionStatusRequest;

  try {
    const response = await fetch(`/api/auth?role=${role}`);
    if (!response.ok) throw new Error();
    const account = await response.json();

    if (request === sessionStatusRequest) {
      const user = account.currentUser;
      if (user) {
        const roleName = user.role === 'administrator' ? 'администратор' : 'библиотекарь';
        sessionStatus.textContent = `Вы вошли как ${roleName} (${user.login})`;
      } else {
        sessionStatus.textContent = 'Вы не вошли';
      }
      if (logoutForm) logoutForm.hidden = !user;
    }

    return account;
  } catch {
    if (request === sessionStatusRequest) {
      sessionStatus.textContent = 'Не удалось проверить вход';
    }
    return null;
  }
}

if (sessionStatus.hasAttribute('data-load-session')) {
  loadSessionStatus();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') loadSessionStatus();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) loadSessionStatus();
  });
}
