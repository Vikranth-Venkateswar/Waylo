import { z } from 'zod';

const email = z
  .string()
  .trim()
  .max(254)
  .transform((v) => v.toLowerCase().normalize('NFC'))
  .pipe(z.email());

/** Sign-up rule. Sign-in accepts any non-empty password so older passwords keep working. */
const newPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(200)
  .refine((v) => /[a-zA-Z]/.test(v) && /\d/.test(v), 'Password must contain a letter and a number');

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(30)
  .regex(/^[a-z0-9._]+$/, 'Usernames may only contain letters, numbers, dots and underscores')
  .refine((v) => !v.startsWith('.') && !v.endsWith('.') && !v.includes('..'), 'Invalid username');

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(60),
  username: usernameSchema,
  email,
  password: newPassword,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({ email, password: z.string().min(1).max(4096) });
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(1).max(2048) });
export const tokenSchema = z.object({ token: z.string().min(1).max(2048) });
export const forgotPasswordSchema = z.object({ email });
export const resetPasswordSchema = z.object({ token: z.string().min(1).max(2048), password: newPassword });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(4096), newPassword });
export const confirmPasswordSchema = z.object({ password: z.string().min(1).max(4096) });
export const usernameAvailableSchema = z.object({ username: usernameSchema });
