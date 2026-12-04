/// <reference path="./types/session.d.ts" />
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import compression = require('compression');
import session = require('express-session');
import hbs = require('hbs');
import Redis from 'ioredis';
import { AuthExceptionFilter } from './common/filters/auth-exception.filter';
import { CsrfGuard } from './common/guards/csrf.guard';
import { RedisSessionStore } from './common/cache/redis-session.store';

function resolveProjectRoot(): string {
  if (fs.existsSync(join(process.cwd(), 'src', 'shared', 'views'))) {
    return process.cwd();
  }
  return join(__dirname, '..');
}

function registerHandlebarsHelpers(): void {
  hbs.registerHelper('eq', (a, b) => a === b);
  hbs.registerHelper('ne', (a, b) => a !== b);
  hbs.registerHelper('or', (a, b) => a || b);
  hbs.registerHelper('and', (a, b) => a && b);
  hbs.registerHelper('gte', (a, b) => a >= b);
  hbs.registerHelper('lte', (a, b) => a <= b);
  hbs.registerHelper('gt', (a, b) => a > b);
  hbs.registerHelper('lt', (a, b) => a < b);
  hbs.registerHelper('add', (a, b) => Number(a) + Number(b));
  hbs.registerHelper('subtract', (a, b) => Number(a) - Number(b));
  hbs.registerHelper('urlEncode', (val: any) => encodeURIComponent(String(val || '')));
  hbs.registerHelper('includes', (arr: any, val: any) => {
    if (!arr) return false;
    if (Array.isArray(arr)) {
      return arr.some((item) => String(item).toLowerCase() === String(val).toLowerCase());
    }
    if (typeof arr === 'string') {
      return arr.toLowerCase().includes(String(val).toLowerCase());
    }
    return false;
  });
}

function createSessionStore(): session.Store | undefined {
  if (!process.env.REDIS_URL) {
    return undefined;
  }

  try {
    const sessionRedis = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      retryStrategy: (times) => (times > 3 ? null : Math.min(times * 250, 1000)),
    });
    sessionRedis.on('error', (err) => {
      console.warn(`[Session] Redis error (${err.message})`);
    });
    console.log('[Session] RedisStore enabled for persistent distributed sessions.');
    return new RedisSessionStore(sessionRedis);
  } catch (err: any) {
    console.warn(`[Session] RedisStore unavailable, falling back to MemoryStore: ${err?.message || err}`);
    return undefined;
  }
}

/**
 * Shared NestJS + Express + Handlebars setup used by both local server (`src/main.ts`)
 * and Vercel serverless entrypoint (`api/index.ts`).
 */
export function configureApp(app: NestExpressApplication): void {
  const isProduction = process.env.NODE_ENV === 'production';
  const assetVersion = process.env.ASSET_VERSION || String(Date.now());
  const projectRoot = resolveProjectRoot();
  const viewsBaseDir = fs.existsSync(join(projectRoot, 'src', 'shared', 'views'))
    ? join(projectRoot, 'src')
    : join(projectRoot, 'dist');

  // Trust reverse proxy (Vercel, Railway, Render, Fly.io, Cloudflare) for HTTPS secure cookies
  app.set('trust proxy', 1);

  // HTTP gzip/deflate compression for SSR HTML, CSS, and client JS
  app.use(compression());

  // Serve static assets with immutable caching; keep service workers & manifest fresh
  app.useStaticAssets(join(projectRoot, 'public'), {
    maxAge: isProduction ? '365d' : '1h',
    immutable: isProduction,
    etag: true,
    setHeaders: (res, filePath) => {
      if (
        filePath.endsWith('sw.js') ||
        filePath.endsWith('OneSignalSDKWorker.js') ||
        filePath.endsWith('manifest.json')
      ) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      }
    },
  });

  app.setBaseViewsDir(viewsBaseDir);
  app.setViewEngine('hbs');

  // Synchronously register partials so they are guaranteed ready before requests arrive
  const partialsDir = join(viewsBaseDir, 'shared', 'views', 'partials');
  if (fs.existsSync(partialsDir)) {
    const filenames = fs.readdirSync(partialsDir);
    filenames.forEach((filename) => {
      if (filename.endsWith('.hbs')) {
        const matches = /^([^.]+)\.hbs$/.exec(filename);
        if (!matches) return;
        const name = matches[1];
        const template = fs.readFileSync(join(partialsDir, filename), 'utf8');
        hbs.registerPartial(name, template);
        if (name.startsWith('_')) {
          hbs.registerPartial(name.substring(1), template);
        }
      }
    });
  }

  if (process.env.VERCEL !== '1') {
    hbs.registerPartials(partialsDir);
  }

  app.set('view options', {
    layout: 'shared/views/layouts/main',
  });

  registerHandlebarsHelpers();

  const sessionSecret = process.env.SESSION_SECRET;
  if (!sessionSecret && isProduction) {
    throw new Error('FATAL: SESSION_SECRET environment variable is required in production.');
  }

  const sessionStore = createSessionStore();

  app.use(
    session({
      store: sessionStore,
      secret: sessionSecret || 'truelabel_super_secret_session_key_2026',
      resave: false,
      saveUninitialized: false,
      proxy: true,
      cookie: {
        maxAge: 24 * 60 * 60 * 1000,
        httpOnly: true,
        sameSite: 'lax',
        secure: isProduction,
      },
    }),
  );

  // CSRF token generation, asset version, OneSignal public config, and template exposure middleware
  app.use((req: any, res: any, next: any) => {
    if (req.session) {
      if (!req.session.csrfToken) {
        req.session.csrfToken = crypto.randomBytes(32).toString('hex');
      }
      res.locals.csrfToken = req.session.csrfToken;
    }
    res.locals.assetVersion = assetVersion;
    res.locals.enableDemoSwitcher =
      process.env.NODE_ENV !== 'production' || process.env.ENABLE_DEMO_SWITCHER === 'true';
    const oneSignalAppId = (process.env.ONESIGNAL_APP_ID || '').trim();
    const sessionUser = req.session?.user;
    const isPushEligibleRole =
      sessionUser && (sessionUser.role === 'consumer' || sessionUser.role === 'admin');
    res.locals.oneSignalAppId = oneSignalAppId;
    res.locals.oneSignalExternalId = isPushEligibleRole
      ? `truelabel_user_${sessionUser.id}`
      : '';
    res.locals.oneSignalEligible = Boolean(isPushEligibleRole);
    next();
  });

  app.useGlobalGuards(new CsrfGuard());
  app.useGlobalFilters(new AuthExceptionFilter());
}
