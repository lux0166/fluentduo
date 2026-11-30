import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/api';
import { errorMessage } from '../src/copy';

test('errorMessage distinguishes RATE_LIMITED, AI_DAILY_LIMIT, AI_QUOTA_EXCEEDED, and unknown 429 codes', () => {
  assert.equal(
    errorMessage(new ApiError('RATE_LIMITED', 429)),
    'Bạn thao tác quá nhanh. Hãy đợi một lát rồi thử lại.',
  );
  assert.equal(
    errorMessage(new ApiError('AI_DAILY_LIMIT', 429)),
    'Bạn đã đạt giới hạn lượt tự luyện AI trong ngày hôm nay. Vui lòng quay lại vào ngày mai.',
  );
  assert.equal(
    errorMessage(new ApiError('AI_QUOTA_EXCEEDED', 429)),
    'Bạn đã dùng hết lượt gợi ý AI trong ngày hôm nay. Vui lòng thử lại vào ngày mai hoặc thao tác thủ công.',
  );
  assert.equal(
    errorMessage(new ApiError('UNKNOWN_THROTTLE', 429)),
    'Thao tác đang bị giới hạn. Hãy chờ một lúc rồi thử lại.',
  );
});
