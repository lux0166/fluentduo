import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITY_LABELS,
  formatAuditAction,
  formatAuditEntity,
} from '../src/admin/audit-labels';

test('audit labels dictionary provides comprehensive Vietnamese coverage', () => {
  assert.ok(Object.keys(AUDIT_ACTION_LABELS).length >= 45);
  assert.ok(Object.keys(AUDIT_ENTITY_LABELS).length >= 16);
});

test('formatAuditAction and formatAuditEntity resolve known keys and humanize unknowns', () => {
  assert.equal(formatAuditAction('payment.confirmed'), 'Xác nhận thanh toán');
  assert.equal(formatAuditEntity('refund_request'), 'Yêu cầu hoàn tiền');
  assert.equal(formatAuditEntity('ai_settings'), 'Cấu hình AI');
  assert.equal(formatAuditAction('ai.settings.updated'), 'Cập nhật cấu hình AI');
  assert.equal(formatAuditAction('ai.settings.reset'), 'Khôi phục cấu hình AI mặc định');
  assert.equal(formatAuditAction('ai.settings.tested'), 'Kiểm tra kết nối AI');
  assert.equal(formatAuditEntity('rbac_role'), 'Vai trò quản trị');
  assert.equal(formatAuditAction('rbac_role.created'), 'Tạo vai trò quản trị');
  assert.equal(formatAuditAction('rbac_role.updated'), 'Cập nhật vai trò quản trị');
  assert.equal(formatAuditAction('rbac_role.deleted'), 'Xóa vai trò quản trị');
  assert.equal(formatAuditAction('user.roles_updated'), 'Cập nhật vai trò tài khoản');
  assert.equal(formatAuditAction('custom.new_event'), 'custom · new event');
  assert.equal(formatAuditEntity('custom_entity'), 'custom entity');
});
