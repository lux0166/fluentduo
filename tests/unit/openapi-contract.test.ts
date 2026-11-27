import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

type JsonRecord = Record<string, unknown>;

const HTTP_METHODS = ['get', 'post', 'patch', 'put', 'delete'] as const;

function collectNullableEnums(node: unknown, path: string, failures: string[]): void {
  if (Array.isArray(node)) {
    node.forEach((item, index) => collectNullableEnums(item, `${path}[${index}]`, failures));
    return;
  }
  if (!node || typeof node !== 'object') return;
  const record = node as JsonRecord;
  if (record.nullable === true && Array.isArray(record.enum) && !record.enum.includes(null)) {
    failures.push(path);
  }
  for (const [key, value] of Object.entries(record)) {
    collectNullableEnums(value, `${path}.${key}`, failures);
  }
}

test('OpenAPI spec declares required path parameters for every template variable and includes null in nullable enums', () => {
  const spec = JSON.parse(
    readFileSync('packages/contracts/openapi/fluentduo.openapi.json', 'utf8'),
  ) as { paths: Record<string, JsonRecord> };

  const missingParams: string[] = [];
  for (const [pathTemplate, pathItem] of Object.entries(spec.paths)) {
    const placeholders = [...pathTemplate.matchAll(/\{([^}]+)\}/g)]
      .map((match) => match[1])
      .filter((name): name is string => Boolean(name));
    if (!placeholders.length) continue;

    const pathParams = Array.isArray(pathItem.parameters)
      ? (pathItem.parameters as JsonRecord[])
      : [];
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method] as JsonRecord | undefined;
      if (!operation) continue;
      const opParams = Array.isArray(operation.parameters)
        ? (operation.parameters as JsonRecord[])
        : [];
      const declared = new Map<string, JsonRecord>();
      for (const param of [...pathParams, ...opParams]) {
        if (param.in === 'path' && typeof param.name === 'string') {
          declared.set(param.name, param);
        }
      }
      for (const placeholder of placeholders) {
        const param = declared.get(placeholder);
        if (!param || param.required !== true) {
          missingParams.push(`${method.toUpperCase()} ${pathTemplate} -> ${placeholder}`);
        }
      }
    }
  }
  assert.deepEqual(missingParams, []);

  // Verify the specific endpoints flagged in PR #25 review threads
  for (const requiredPath of [
    '/api/v1/lessons/{id}/cancellations',
    '/api/v1/lessons/{id}/completions',
    '/api/v1/lessons/{id}/meeting-link',
    '/api/v1/lessons/{id}/reschedules',
    '/api/v1/ai-practice/review-cards/{id}/reviews',
    '/api/v1/teacher/feedback-snippets/{id}',
  ]) {
    assert.ok(spec.paths[requiredPath], `Missing path ${requiredPath}`);
  }

  const invalidNullableEnums: string[] = [];
  collectNullableEnums(spec, 'openapi', invalidNullableEnums);
  assert.deepEqual(invalidNullableEnums, []);
});
