import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from '../app.module';
import { AppConfig } from '../shared/config/app-config';
import { Clock } from '../shared/clock/clock';
import { ProblemFilter } from '../shared/errors/problem.filter';
import { z } from 'zod';
import type { SchemaObject } from '@nestjs/swagger';
import { problemOutput } from './output-schemas';
import { requestContext } from '../shared/observability/request-context';

export async function createApplication(
  config = new AppConfig(),
  clock = new Clock(),
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config, clock), {
    logger: ['error', 'warn'],
    abortOnError: false,
    rawBody: true,
  });
  app.disable('x-powered-by');
  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready'] });
  app.set('trust proxy', config.env.TRUST_PROXY_HOPS);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const traceId = randomUUID();
    res.setHeader('X-Trace-Id', traceId);
    res.setHeader('Cache-Control', 'private, no-store');
    requestContext.run({ traceId }, () => next());
  });
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '64kb' });
  app.useGlobalFilters(new ProblemFilter());
  app.enableShutdownHooks();
  await app.init();
  return app;
}
export function openApiDocument(app: NestExpressApplication) {
  const config = new DocumentBuilder()
    .setTitle('FluentDuo API')
    .setVersion('0.1.0')
    .addCookieAuth('session')
    .build();
  const doc = SwaggerModule.createDocument(app, config);
  const problem = z.toJSONSchema(problemOutput, { target: 'openapi-3.0' }) as SchemaObject;
  doc.components ??= {};
  doc.components.schemas ??= {};
  doc.components.schemas.Problem = problem;
  doc.components.responses ??= {};
  doc.components.responses.Problem = {
    description: 'Problem details',
    content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
  };
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of ['get', 'post', 'patch', 'put', 'delete'] as const) {
      const operation = item?.[method];
      if (!operation) continue;
      for (const code of ['400', '401', '403', '404', '409', '413', '422', '429', '500', '503'])
        operation.responses[code] ??= { $ref: '#/components/responses/Problem' };
      const params = operation.parameters ?? [];
      for (const parameter of params)
        if ('in' in parameter && parameter.in === 'path') {
          parameter.required = true;
          if (parameter.name === 'provider') {
            parameter.schema = { type: 'string', enum: ['vietqr_sepay', 'vietqr_sandbox'] };
          } else if (!parameter.schema || ['id', 'itemId'].includes(parameter.name)) {
            parameter.schema = { type: 'string', format: 'uuid' };
          }
        }
      if (
        ['post', 'patch', 'put', 'delete'].includes(method) &&
        path.startsWith('/api/v1/') &&
        !path.startsWith('/api/v1/billing/webhooks/')
      )
        params.push({
          in: 'header',
          name: 'X-CSRF-Token',
          required: true,
          schema: { type: 'string', minLength: 64, maxLength: 64 },
        });
      if (
        method === 'post' &&
        (path === '/api/v1/lessons' ||
          path === '/api/v1/payment-records' ||
          path === '/api/v1/payment-orders' ||
          path === '/api/v1/refund-requests' ||
          path === '/api/v1/ai-jobs' ||
          (path.startsWith('/api/v1/ai-jobs/') && path.endsWith('/decisions')) ||
          /\/(?:cancellations|completions|confirmations|publications|resolutions|approvals|rejections|settlements)$/.test(
            path,
          ))
      ) {
        if (!params.some((p) => 'name' in p && p.name === 'Idempotency-Key'))
          params.push({
            in: 'header',
            name: 'Idempotency-Key',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          });
      }
      operation.parameters = params;
    }
  }
  return doc;
}
