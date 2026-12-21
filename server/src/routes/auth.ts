import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { supabase } from '../config/supabase.js';
import { send } from '../lib/camel.js';
import { AppError, asyncHandler, conflict, unauthorized } from '../lib/errors.js';
import { signToken } from '../lib/jwt.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { loginSchema, signupSchema } from '../schemas/index.js';

export const authRouter = Router();

const PUBLIC_FIELDS = 'id, email, full_name, phone, role, created_at';

authRouter.post(
  '/signup',
  validate(signupSchema),
  asyncHandler(async (req, res) => {
    const { fullName, email, password, phone } = req.body;

    const { data: existing } = await supabase.from('profiles').select('id').eq('email', email).maybeSingle();
    if (existing) throw conflict('An account with this email already exists');

    const password_hash = await bcrypt.hash(password, 12);
    // Public signup always creates a guest. Staff are created by an admin.
    const { data: user, error } = await supabase
      .from('profiles')
      .insert({ email, password_hash, full_name: fullName, phone: phone ?? null, role: 'guest' })
      .select(PUBLIC_FIELDS)
      .single();
    if (error) throw new AppError(500, error.message);

    const token = signToken({ id: user.id, role: user.role, email: user.email });
    send(res, { token, user }, 201);
  }),
);

authRouter.post(
  '/login',
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const { data: row } = await supabase.from('profiles').select(`${PUBLIC_FIELDS}, password_hash`).eq('email', email).maybeSingle();

    // Same message for unknown email and wrong password (no account enumeration)
    const ok = row ? await bcrypt.compare(password, row.password_hash) : false;
    if (!row || !ok) throw unauthorized('Invalid email or password');

    const { password_hash: _omit, ...user } = row;
    const token = signToken({ id: user.id, role: user.role, email: user.email });
    send(res, { token, user });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { data: user } = await supabase.from('profiles').select(PUBLIC_FIELDS).eq('id', req.user!.id).maybeSingle();
    if (!user) throw unauthorized('Account no longer exists');
    send(res, user);
  }),
);
