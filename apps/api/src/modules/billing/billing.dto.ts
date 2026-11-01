import { z } from 'zod';
import { id, pageInput, searchText, text, version } from '../../bootstrap/input';
export const paymentInput = z
  .object({
    enrollment_id: id,
    amount_vnd: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    credit_units: z.number().int().min(1).max(1000),
    method: z.enum(['cash', 'bank_transfer']),
    reference: text(200),
  })
  .strict();
export const paymentAction = z.object({ version, reason: text(1000) }).strict();
export const paymentQuery = pageInput.extend({
  enrollment_id: id.optional(),
  q: searchText.optional(),
  status: z.enum(['pending', 'confirmed', 'voided']).optional(),
});
