import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';

export type Role = 'guest' | 'receptionist' | 'admin';

export interface AuthUser {
  id: string;
  role: Role;
  email: string;
}

export const signToken = (user: AuthUser) =>
  jwt.sign(user, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN } as SignOptions);

export const verifyToken = (token: string): AuthUser => {
  const p = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
  return { id: p.id, role: p.role, email: p.email };
};
