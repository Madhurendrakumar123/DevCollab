const { z } = require('zod');
const { passwordProblem } = require('./auth.password');

const email = z.string().trim().toLowerCase().max(254).email();
// Generic strength check (no email/name context available here); register/change add the contextual check.
const password = z.string().superRefine((v, ctx) => {
  const problem = passwordProblem(v);
  if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
});
// Tokens are 32 random bytes hex-encoded; rejecting anything else avoids a DB hit for junk input.
const emailToken = z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid token');

module.exports = {
  password,
  register: {
    body: z.object({ email, name: z.string().trim().min(1).max(100), password })
      .superRefine((b, ctx) => {
        const problem = passwordProblem(b.password, { email: b.email, name: b.name });
        if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['password'], message: problem });
      }),
  },
  // Login does not apply the policy (old passwords must still work); it only bounds input size.
  login: { body: z.object({ email, password: z.string().min(1).max(128) }) },
  token: { body: z.object({ token: emailToken }) },
  forgot: { body: z.object({ email }) },
  reset: { body: z.object({ token: emailToken, password }) },
  changePassword: {
    body: z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }),
  },
  sessionId: { params: z.object({ id: z.string().min(1).max(64) }) },
};
