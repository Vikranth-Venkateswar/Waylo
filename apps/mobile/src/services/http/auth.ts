import { http, tokenStore } from './index';
import type { AuthResultDto, MeDto, TokensDto } from './dto';

/** All auth endpoints (docs/api/auth.md). */
async function persist(tokens: TokensDto) {
  await tokenStore.set({
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresIn ? Date.now() + tokens.expiresIn * 1000 : undefined,
  });
}

export const authApi = {
  async register(input: { name: string; username: string; email: string; password: string }): Promise<MeDto> {
    const res = await http.post<AuthResultDto>('/auth/register', input, { auth: false });
    await persist(res.tokens);
    return res.user;
  },
  async login(input: { email: string; password: string }): Promise<MeDto> {
    const res = await http.post<AuthResultDto>('/auth/login', input, { auth: false });
    await persist(res.tokens);
    return res.user;
  },
  me: () => http.get<MeDto>('/auth/me'),
  /** Revokes this device's refresh token. Local tokens are cleared even if the call fails. */
  async logout() {
    const tokens = await tokenStore.get();
    try {
      if (tokens?.refreshToken) await http.post<void>('/auth/logout', { refreshToken: tokens.refreshToken }, { auth: false, timeoutMs: 6000 });
    } catch {
      // Offline sign-out still signs out locally; the server token expires on its own.
    } finally {
      await tokenStore.clear();
    }
  },
  logoutAll: () => http.post<void>('/auth/logout-all'),
  usernameAvailable: (username: string) =>
    http.get<{ available: boolean }>('/auth/username-available', { auth: false, query: { username } }),
  resendVerification: () => http.post<void>('/auth/resend-verification'),
  forgotPassword: (email: string) => http.post<void>('/auth/forgot-password', { email }, { auth: false }),
  resetPassword: (token: string, password: string) => http.post<void>('/auth/reset-password', { token, password }, { auth: false }),
  /** The server revokes every other session and returns a fresh pair for this one. */
  async changePassword(currentPassword: string, newPassword: string) {
    const res = await http.post<TokensDto | { tokens: TokensDto }>('/auth/change-password', { currentPassword, newPassword });
    const tokens = res && 'tokens' in res ? res.tokens : (res as TokensDto);
    if (tokens?.accessToken && tokens?.refreshToken) await persist(tokens);
  },
  deactivate: (password: string) => http.post<void>('/auth/deactivate', { password }),
  deleteAccount: (password: string) => http.delete<{ purgeAfter?: string }>('/auth/account', { password }),
};
