import { Catch, HttpException } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { Request, Response } from 'express';
import { DatabaseError } from 'pg';
import { AppError } from './app-error';

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();
    let status = 500;
    let code = 'INTERNAL_ERROR';
    if (error instanceof AppError) {
      status = error.status;
      code = error.code;
    } else if (error instanceof HttpException) {
      status = error.getStatus();
      code = status === 400 ? 'INVALID_JSON' : `HTTP_${status}`;
    } else if (
      error instanceof Error &&
      'getStatus' in error &&
      typeof error.getStatus === 'function'
    ) {
      const result: unknown = error.getStatus();
      if (
        typeof result === 'number' &&
        Number.isInteger(result) &&
        result >= 400 &&
        result <= 599
      ) {
        status = result;
        code = status === 400 ? 'INVALID_JSON' : `HTTP_${status}`;
      }
    } else if (error instanceof Error && 'type' in error && error.type === 'entity.too.large') {
      status = 413;
      code = 'PAYLOAD_TOO_LARGE';
    } else if (error instanceof Error && 'type' in error && error.type === 'entity.parse.failed') {
      status = 400;
      code = 'INVALID_JSON';
    } else if (error instanceof DatabaseError) {
      if (error.code === '23P01') {
        status = 409;
        code = error.table === 'teacher_availabilities' ? 'OVERLAP' : 'SLOT_CONFLICT';
      } else if (error.code === '23505') {
        status = 409;
        const name = error.constraint ?? '';
        code = name.includes('email')
          ? 'EMAIL_EXISTS'
          : name.includes('reference')
            ? 'PAYMENT_REFERENCE_EXISTS'
            : name.includes('courses_code')
              ? 'CODE_EXISTS'
              : 'RESOURCE_CONFLICT';
      } else if (['55P03', '40P01'].includes(error.code ?? '')) {
        status = 409;
        code = 'REQUEST_IN_PROGRESS';
        response.setHeader('Retry-After', '1');
      } else if (['23503', '23514', '22007', '22P02'].includes(error.code ?? '')) {
        status = 422;
        code = 'INVALID_DATA';
      }
    }
    if (status === 500)
      console.error(
        JSON.stringify({
          event: 'request_failed',
          trace_id: response.getHeader('X-Trace-Id'),
          error_type: error instanceof Error ? error.constructor.name : 'Unknown',
        }),
      );
    response
      .status(status)
      .type('application/problem+json')
      .json({
        type: `urn:fluentduo:problem:${code.toLowerCase().replaceAll('_', '-')}`,
        title: code,
        status,
        code,
        instance: request.path,
        trace_id: response.getHeader('X-Trace-Id'),
        ...(error instanceof AppError && error.errors && { errors: error.errors }),
      });
  }
}
