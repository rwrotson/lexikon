import * as z from 'zod';

/** Validation of the log-in form. */
export const logInSchema = z.object({
  email: z.string().trim().min(1, 'Enter your email'),
  password: z.string().min(1, 'Enter your password'),
});
