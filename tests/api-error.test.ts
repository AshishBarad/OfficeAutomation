import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AxiosError } from 'axios';
import { humanizeError } from '../lib/api-error';

function responseError(status: number, data: unknown): AxiosError {
  const error = new AxiosError('failed');
  error.response = { status, statusText: '', data, headers: {}, config: {} as never };
  return error;
}

test('error responses with nested objects show their message instead of [object Object]', () => {
  const openAi = responseError(400, { error: { message: 'maximum context length exceeded', type: 'invalid_request_error' } });
  assert.match(humanizeError(openAi, 'Steering Analysis'), /Bad request \(400\) — maximum context length exceeded\./);
  assert.match(humanizeError(responseError(400, { errorMessages: ['Sprint does not exist'] })), /— Sprint does not exist\./);
  assert.doesNotMatch(humanizeError(responseError(400, { error: { code: 1 } })), /\[object Object\]/);
});
