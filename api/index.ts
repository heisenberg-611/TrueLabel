/// <reference path="../src/types/session.d.ts" />
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

type ExpressHandler = (req: any, res: any) => any;

let cachedServerPromise: Promise<ExpressHandler> | null = null;

async function getExpressServer(): Promise<ExpressHandler> {
  if (!cachedServerPromise) {
    cachedServerPromise = (async () => {
      const app = await NestFactory.create<NestExpressApplication>(AppModule, {
        logger: ['error', 'warn', 'log'],
      });
      configureApp(app);
      await app.init();
      return app.getHttpAdapter().getInstance() as ExpressHandler;
    })().catch((err) => {
      cachedServerPromise = null;
      throw err;
    });
  }
  return cachedServerPromise;
}

export default async function handler(req: any, res: any) {
  const server = await getExpressServer();
  return server(req, res);
}
