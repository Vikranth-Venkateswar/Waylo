import { HttpError } from './client';

export type AuthField = 'name' | 'username' | 'email' | 'password' | 'current';

export interface FormError {
  /** Form field the message belongs to; undefined for a general (toast) message. */
  field?: AuthField;
  message: string;
  code: string;
}

/** Maps an API failure to the form field it belongs to, with a message a person can act on. */
export function authFormError(e: unknown, context: 'signIn' | 'signUp' | 'password' = 'signIn'): FormError {
  if (!(e instanceof HttpError)) return { message: 'Something went wrong. Please try again.', code: 'unknown' };
  const { code, status } = e;
  if (e.isNetwork) return { message: e.message, code };
  switch (code) {
    case 'email_taken':
      return { field: 'email', message: 'An account with this email already exists. Sign in instead.', code };
    case 'username_taken':
      return { field: 'username', message: 'That username is taken. Try another.', code };
    case 'account_suspended': {
      const until = (e.details as { until?: string } | undefined)?.until;
      const when = until ? ` until ${new Date(until).toLocaleDateString()}` : '';
      return { message: `This account is suspended${when}. Contact support if you think this is a mistake.`, code };
    }
    case 'email_unverified':
      return { field: 'email', message: 'Verify your email first. Check your inbox for the link we sent.', code };
    case 'wrong_password':
      return { field: context === 'password' ? 'current' : 'password', message: 'That password is not correct.', code };
    case 'rate_limited':
      return { message: 'Too many attempts. Wait a minute and try again.', code };
    default:
      break;
  }
  if (status === 401 && context === 'signIn') return { field: 'password', message: 'Incorrect email or password.', code: 'invalid_credentials' };
  if (status === 400 || status === 422) {
    const m = e.message.toLowerCase();
    const field: AuthField | undefined = m.includes('username') ? 'username' : m.includes('email') ? 'email' : m.includes('password') ? 'password' : m.includes('name') ? 'name' : undefined;
    return { field, message: e.message, code };
  }
  if (status >= 500) return { message: 'The server had a problem. Please try again in a moment.', code };
  return { message: e.message, code };
}
