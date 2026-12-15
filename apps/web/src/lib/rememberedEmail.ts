import logger from '../utils/logger';

const REMEMBERED_EMAIL_KEY = 'mera.login.email';

/** Only the address is remembered; passwords never touch browser storage. */
export function readRememberedEmail(): string {
  try {
    return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) ?? '';
  } catch (error) {
    logger.warn('Could not read the remembered email', error);
    return '';
  }
}

export function storeRememberedEmail(email: string): void {
  try {
    if (email === '') window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    else window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email);
  } catch (error) {
    logger.warn('Could not store the remembered email', error);
  }
}
