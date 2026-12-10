import type { UserRole, UserStatus } from '../../generated/prisma/client.js';

/** The signed-in user as loaded on every request (never from token claims). */
export interface AuthUser {
  id: string;
  email: string;
  username: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  emailVerified: boolean;
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthUser;
  }
}
