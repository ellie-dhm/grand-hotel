import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import { parseOrigins } from './lib/origins.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { authRouter } from './routes/auth.js';
import { bookingsRouter } from './routes/bookings.js';
import { analyticsRouter } from './routes/analytics.js';
import { pricingRouter } from './routes/pricing.js';
import { reviewsRouter } from './routes/reviews.js';
import { quoteRouter } from './routes/quote.js';
import { roomImagesRouter } from './routes/roomImages.js';
import { roomsRouter } from './routes/rooms.js';
import { servicesRouter } from './routes/services.js';
import { usersRouter } from './routes/users.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1); // behind Render/Railway/Fly proxies
  app.use(helmet());
  app.use(cors({ origin: parseOrigins(env.CLIENT_URL), credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

  // Brute-force protection on credentials endpoints
  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: true, legacyHeaders: false });
  app.use('/api/auth', authLimiter, authRouter);

  app.use('/api/rooms', roomsRouter);
  app.use('/api/rooms', roomImagesRouter);
  app.use('/api/bookings', bookingsRouter);
  app.use('/api', reviewsRouter);
  app.use('/api/pricing', pricingRouter);
  app.use('/api/quote', quoteRouter);
  app.use('/api/services', servicesRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/analytics', analyticsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
