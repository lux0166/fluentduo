import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { AppModule } from '../app.module';
import { AppConfig } from '../shared/config/app-config';
import { Clock } from '../shared/clock/clock';
import { ProblemFilter } from '../shared/errors/problem.filter';
import { z } from 'zod';
import type { SchemaObject } from '@nestjs/swagger';
import { problemOutput } from './output-schemas';
import { requestContext } from '../shared/observability/request-context';

export const TEACHER_EXAM_PAPER_ROUTE_PREFIX = '/api/v1/exams/teacher/papers';
export const TEACHER_EXAM_PAPER_BODY_LIMIT = '512kb';
export const CLASSROOM_WHITEBOARD_ROUTE_PATTERN =
  /^\/api\/v1\/lessons\/[^/]+\/classroom\/whiteboard$/;
export const CLASSROOM_WHITEBOARD_BODY_LIMIT = '512kb';
export const GLOBAL_JSON_BODY_LIMIT = '64kb';
export const HTTP_KEEP_ALIVE_TIMEOUT_MS = 125_000;
export const HTTP_HEADERS_TIMEOUT_MS = 126_000;

export function configureHttpServerTimeouts(server: unknown): void {
  if (!server || typeof server !== 'object') return;
  const httpServer = server as Partial<Pick<HttpServer, 'keepAliveTimeout' | 'headersTimeout'>>;
  httpServer.keepAliveTimeout = HTTP_KEEP_ALIVE_TIMEOUT_MS;
  httpServer.headersTimeout = HTTP_HEADERS_TIMEOUT_MS;
}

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
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.set('trust proxy', config.env.TRUST_PROXY_HOPS);
  if (config.env.NODE_ENV === 'production' && config.env.TRUST_PROXY_HOPS === 0) {
    console.warn(
      'TRUST_PROXY_HOPS is 0 in production; ensure the API is not behind a reverse proxy',
    );
  }
  app.use((req: Request, res: Response, next: NextFunction) => {
    const traceId = randomUUID();
    res.setHeader('X-Trace-Id', traceId);
    res.setHeader('Cache-Control', 'private, no-store');
    requestContext.run({ traceId }, () => next());
  });
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      hsts: { maxAge: 31536000, includeSubDomains: true },
    }),
  );
  app.use(cookieParser());
  app.use(TEACHER_EXAM_PAPER_ROUTE_PREFIX, express.json({ limit: TEACHER_EXAM_PAPER_BODY_LIMIT }));
  app.use(
    CLASSROOM_WHITEBOARD_ROUTE_PATTERN,
    express.json({ limit: CLASSROOM_WHITEBOARD_BODY_LIMIT }),
  );
  app.useBodyParser('json', { limit: GLOBAL_JSON_BODY_LIMIT });
  app.useGlobalFilters(new ProblemFilter());
  app.enableShutdownHooks();
  await app.init();
  configureHttpServerTimeouts(app.getHttpServer());
  return app;
}
function normalizeNullableEnums(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) normalizeNullableEnums(item);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const record = node as Record<string, unknown>;
  if (record.nullable === true && Array.isArray(record.enum) && !record.enum.includes(null)) {
    record.enum.push(null);
  }
  for (const value of Object.values(record)) {
    normalizeNullableEnums(value);
  }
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
    const pathParamNames = [...path.matchAll(/\{([^}]+)\}/g)]
      .map((match) => match[1])
      .filter((name): name is string => Boolean(name));
    const pathLevelParams = item?.parameters ?? [];
    for (const method of ['get', 'post', 'patch', 'put', 'delete'] as const) {
      const operation = item?.[method];
      if (!operation) continue;
      for (const code of ['400', '401', '403', '404', '409', '413', '422', '429', '500', '503'])
        operation.responses[code] ??= { $ref: '#/components/responses/Problem' };
      const params = [...(operation.parameters ?? [])];
      const declaredPathNames = new Set(
        [...pathLevelParams, ...params]
          .filter((parameter) => 'in' in parameter && parameter.in === 'path')
          .map((parameter) => ('name' in parameter ? parameter.name : '')),
      );
      const missingPathParams = pathParamNames
        .filter((name) => !declaredPathNames.has(name))
        .map((name) => ({
          in: 'path' as const,
          name,
          required: true,
          schema:
            name === 'provider'
              ? path.startsWith('/api/v1/webhooks/classroom/')
                ? { type: 'string', enum: ['livekit', 'daily'] }
                : {
                    type: 'string',
                    enum: ['vietqr_sepay', 'vietqr_sandbox', 'vnpay', 'momo', 'stripe'],
                  }
              : { type: 'string', format: 'uuid' },
        }));
      params.unshift(...missingPathParams);
      for (const parameter of params)
        if ('in' in parameter && parameter.in === 'path') {
          parameter.required = true;
          if (parameter.name === 'provider') {
            parameter.schema = path.startsWith('/api/v1/webhooks/classroom/')
              ? { type: 'string', enum: ['livekit', 'daily'] }
              : {
                  type: 'string',
                  enum: ['vietqr_sepay', 'vietqr_sandbox', 'vnpay', 'momo', 'stripe'],
                };
          } else if (!parameter.schema || ['id', 'itemId'].includes(parameter.name)) {
            parameter.schema = { type: 'string', format: 'uuid' };
          }
        }
      if (
        ['post', 'patch', 'put', 'delete'].includes(method) &&
        path.startsWith('/api/v1/') &&
        !params.some((p) => 'name' in p && p.name === 'X-CSRF-Token') &&
        !path.startsWith('/api/v1/billing/webhooks/') &&
        !path.startsWith('/api/v1/webhooks/classroom/')
      )
        params.push({
          in: 'header',
          name: 'X-CSRF-Token',
          required: true,
          schema: { type: 'string', minLength: 64, maxLength: 64 },
        });
      operation.parameters = params;
    }
  }
  normalizeNullableEnums(doc);
  return doc;
}
