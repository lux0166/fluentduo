import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { R2StorageService } from '../../../shared/storage/r2-storage.service';

export interface PreparedTextWrite {
  inlineText: string;
  r2Key: string | null;
  sha256: string | null;
}

export function stripAssignmentStorageMeta<
  T extends { content_r2_key?: string | null; content_sha256?: string | null },
>(row: T): Omit<T, 'content_r2_key' | 'content_sha256'> {
  const copy = { ...row };
  delete copy.content_r2_key;
  delete copy.content_sha256;
  return copy;
}

export function stripSubmissionStorageMeta<
  T extends {
    content_r2_key?: string | null;
    content_sha256?: string | null;
    feedback_r2_key?: string | null;
  },
>(row: T): Omit<T, 'content_r2_key' | 'content_sha256' | 'feedback_r2_key'> {
  const copy = { ...row };
  delete copy.content_r2_key;
  delete copy.content_sha256;
  delete copy.feedback_r2_key;
  return copy;
}

export function stripReviewStorageMeta<T extends { feedback_r2_key?: string | null }>(
  row: T,
): Omit<T, 'feedback_r2_key'> {
  const copy = { ...row };
  delete copy.feedback_r2_key;
  return copy;
}

@Injectable()
export class AssignmentContentStore {
  constructor(@Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService) {}

  get isActive(): boolean {
    return Boolean(this.storage?.isEnabled());
  }

  async prepareAssignmentInstructions(
    assignmentId: string,
    instructions: string,
  ): Promise<PreparedTextWrite> {
    if (!this.storage?.isEnabled()) {
      return { inlineText: instructions, r2Key: null, sha256: null };
    }
    const stored = await this.storage.putText(
      `assignments/${assignmentId}/instructions-${randomUUID()}.txt`,
      instructions,
    );
    return { inlineText: '', r2Key: stored.key, sha256: stored.sha256 };
  }

  async prepareSubmissionAnswer(
    assignmentId: string,
    answerText: string,
  ): Promise<PreparedTextWrite> {
    if (!this.storage?.isEnabled()) {
      return { inlineText: answerText, r2Key: null, sha256: null };
    }
    const stored = await this.storage.putText(
      `assignments/${assignmentId}/submissions/${randomUUID()}.txt`,
      answerText,
    );
    return { inlineText: '', r2Key: stored.key, sha256: stored.sha256 };
  }

  async prepareSubmissionFeedback(
    assignmentId: string,
    submissionId: string,
    feedback: string,
  ): Promise<PreparedTextWrite> {
    if (!this.storage?.isEnabled()) {
      return { inlineText: feedback, r2Key: null, sha256: null };
    }
    const stored = await this.storage.putText(
      `assignments/${assignmentId}/reviews/${submissionId}-${randomUUID()}.txt`,
      feedback,
    );
    return { inlineText: '', r2Key: stored.key, sha256: stored.sha256 };
  }

  async readTextOrFallback(inlineText: string, r2Key?: string | null): Promise<string> {
    if (!r2Key || !this.storage?.isEnabled()) {
      return inlineText;
    }
    return this.storage.getText(r2Key);
  }

  async hydrateAssignment<
    T extends {
      instructions: string;
      content_r2_key?: string | null;
      content_sha256?: string | null;
    },
  >(row: T): Promise<Omit<T, 'content_r2_key' | 'content_sha256'>> {
    const instructions = await this.readTextOrFallback(row.instructions, row.content_r2_key);
    return { ...stripAssignmentStorageMeta(row), instructions };
  }

  async hydrateSubmission<
    T extends {
      answer_text: string;
      feedback: string | null;
      content_r2_key?: string | null;
      content_sha256?: string | null;
      feedback_r2_key?: string | null;
    },
  >(row: T): Promise<Omit<T, 'content_r2_key' | 'content_sha256' | 'feedback_r2_key'>> {
    const [answer_text, feedback] = await Promise.all([
      this.readTextOrFallback(row.answer_text, row.content_r2_key),
      row.feedback === null
        ? row.feedback_r2_key
          ? this.readTextOrFallback('', row.feedback_r2_key)
          : null
        : this.readTextOrFallback(row.feedback, row.feedback_r2_key),
    ]);
    return { ...stripSubmissionStorageMeta(row), answer_text, feedback };
  }

  async hydrateAttempt<
    T extends {
      answer_text: string;
      content_r2_key?: string | null;
      content_sha256?: string | null;
    },
  >(row: T): Promise<Omit<T, 'content_r2_key' | 'content_sha256'>> {
    const answer_text = await this.readTextOrFallback(row.answer_text, row.content_r2_key);
    return { ...stripAssignmentStorageMeta(row), answer_text };
  }

  async hydrateReview<T extends { feedback: string; feedback_r2_key?: string | null }>(
    row: T,
  ): Promise<Omit<T, 'feedback_r2_key'>> {
    const feedback = await this.readTextOrFallback(row.feedback, row.feedback_r2_key);
    return { ...stripReviewStorageMeta(row), feedback };
  }

  async cleanupKeys(keys: readonly (string | null | undefined)[]): Promise<void> {
    const storage = this.storage;
    if (!storage?.isEnabled()) return;
    await Promise.all(
      keys
        .filter((k): k is string => typeof k === 'string' && k.length > 0)
        .map((k) => storage.deleteObject(k).catch(() => undefined)),
    );
  }
}
