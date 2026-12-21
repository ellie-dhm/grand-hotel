import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { supabase } from '../src/config/supabase.js';

// Creates one admin, one receptionist and one demo guest (skips any that exist).
// Passwords are random and printed ONCE — store them somewhere safe.
const users = [
  { email: 'admin@grandhotel.test', full_name: 'Hotel Admin', role: 'admin' },
  { email: 'reception@grandhotel.test', full_name: 'Front Desk', role: 'receptionist' },
  { email: 'guest@grandhotel.test', full_name: 'Demo Guest', role: 'guest' },
] as const;

for (const u of users) {
  const { data: existing } = await supabase.from('profiles').select('id').eq('email', u.email).maybeSingle();
  if (existing) {
    console.log(`skip   ${u.email} (already exists)`);
    continue;
  }
  const password = randomBytes(9).toString('base64url');
  const { error } = await supabase
    .from('profiles')
    .insert({ ...u, password_hash: await bcrypt.hash(password, 12) });
  if (error) throw error;
  console.log(`create ${u.role.padEnd(12)} ${u.email}  password: ${password}`);
}
