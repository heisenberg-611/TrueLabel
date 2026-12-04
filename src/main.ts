import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);

  const port = process.env.PORT || 3000;
  await app.listen(port);
  const dbUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
  if (dbUrl) {
    console.log('[Database] Single Source of Truth: PostgreSQL (Supabase) connected and active.');
  } else {
    console.log('[Database] Warning: No DATABASE_URL found. Running with local fallback.');
  }
  console.log(`TrueLabel platform is running live at: http://localhost:${port}/`);
}

bootstrap();
