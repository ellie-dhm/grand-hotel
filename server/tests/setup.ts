// Runs before every test file: gives the app valid (fake) settings so it never
// needs a real Supabase project or your .env file.
process.env.SUPABASE_URL = 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.JWT_EXPIRES_IN = '1h';
process.env.TAX_RATE = '0.1';
process.env.CLIENT_URL = 'http://localhost:5173';
