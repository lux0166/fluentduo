import { useEffect, useState, type FormEvent } from 'react';
import { IconAlertTriangle, IconCheck, IconLock } from '@tabler/icons-react';
import { toast } from 'sonner';
import type { Account } from '../accounts-data';
import { request } from '../api';
import type { Input, Output, Role, User } from '../api';
import { roles as roleLabels } from '../copy';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { isPermissionSubset, rbacErrorMessage, type AdminRole } from './admin-permissions';

type RolesListResponse = Output<'/api/v1/admin/roles'>;
type UpdateAccountRolesBody = Input<'/api/v1/users/{id}/roles', 'put'>;

const WORKSPACE_ROLES: readonly Role[] = ['admin', 'teacher', 'student'];

export type AdminAccountRolesDialogProps = {
  account: Account;
  actor: User;
  open: boolean;
  onClose: () => void;
  onSaved: (updated: Account) => void;
};

/** Dialog for updating workspace roles and RBAC admin role assignments on an account. */
export function AdminAccountRolesDialog({
  account,
  actor,
  open,
  onClose,
  onSaved,
}: AdminAccountRolesDialogProps) {
  const actorPermissions = Array.isArray(actor.permissions) ? actor.permissions : null;

  const [selectedRoles, setSelectedRoles] = useState<Role[]>([...account.roles]);
  const [selectedAdminRoleIds, setSelectedAdminRoleIds] = useState<string[]>(
    account.admin_roles.map((role) => role.id),
  );
  const [reason, setReason] = useState('');

  const [adminRoles, setAdminRoles] = useState<AdminRole[]>([]);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [rolesLoadError, setRolesLoadError] = useState('');
  const [rolesReloadTick, setRolesReloadTick] = useState(0);

  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    roles?: string | undefined;
    adminRoles?: string | undefined;
    reason?: string | undefined;
  }>({});

  useEffect(() => {
    if (!open) return;
    setSelectedRoles([...account.roles]);
    setSelectedAdminRoleIds(account.admin_roles.map((role) => role.id));
    setReason('');
    setSubmitError('');
    setFieldErrors({});
  }, [open, account.id, account.version, account.roles, account.admin_roles]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setRolesLoading(true);
    setRolesLoadError('');
    void request<RolesListResponse>('/admin/roles', { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setAdminRoles(res.items);
          setRolesLoading(false);
        }
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setRolesLoadError(rbacErrorMessage(caught));
          setRolesLoading(false);
        }
      });
    return () => controller.abort();
  }, [open, rolesReloadTick]);

  const hasAdminRole = selectedRoles.includes('admin');
  const actorExceedsTarget =
    actorPermissions !== null && !isPermissionSubset(account.permissions, actorPermissions);

  function toggleWorkspaceRole(role: Role, checked: boolean) {
    if (saving) return;
    setSelectedRoles((prev) => {
      if (checked) {
        return prev.includes(role) ? prev : [...prev, role];
      }
      return prev.filter((item) => item !== role);
    });
    setFieldErrors((prev) => ({
      ...prev,
      roles: undefined,
      ...(role === 'admin' && !checked ? { adminRoles: undefined } : {}),
    }));
  }

  function toggleAdminRoleId(roleId: string, checked: boolean) {
    if (saving) return;
    setSelectedAdminRoleIds((prev) => {
      if (checked) {
        return prev.includes(roleId) ? prev : [...prev, roleId];
      }
      return prev.filter((item) => item !== roleId);
    });
    setFieldErrors((prev) => ({ ...prev, adminRoles: undefined }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;

    setSubmitError('');
    const nextErrors: typeof fieldErrors = {};
    const trimmedReason = reason.trim();

    if (selectedRoles.length === 0) {
      nextErrors.roles = 'Chọn ít nhất một vai trò tài khoản.';
    }
    if (hasAdminRole && selectedAdminRoleIds.length === 0) {
      nextErrors.adminRoles = 'Chọn ít nhất một vai trò quản trị RBAC.';
    }
    if (!trimmedReason || trimmedReason.length > 500) {
      nextErrors.reason = 'Nhập lý do thay đổi từ 1 đến 500 ký tự.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }
    setFieldErrors({});

    const body: UpdateAccountRolesBody = {
      version: account.version,
      roles: selectedRoles,
      ...(hasAdminRole ? { admin_role_ids: selectedAdminRoleIds } : {}),
      reason: trimmedReason,
    };

    setSaving(true);
    try {
      const updated = await request<Account>(`/users/${encodeURIComponent(account.id)}/roles`, {
        method: 'PUT',
        body,
      });
      toast.success('Đã cập nhật vai trò tài khoản.');
      onSaved(updated);
    } catch (caught) {
      setSubmitError(rbacErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto bg-card sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Phân vai trò tài khoản</DialogTitle>
          <DialogDescription className="break-words">
            {account.display_name} ({account.email})
          </DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-4">
          {actorExceedsTarget && (
            <Alert>
              <IconLock />
              <AlertTitle>Phạm vi quyền hạn chế</AlertTitle>
              <AlertDescription>
                Tài khoản này đang giữ quyền vượt quá phạm vi quyền hiện tại của bạn. Bạn không thể
                hạ hoặc sửa đổi vai trò của tài khoản này.
              </AlertDescription>
            </Alert>
          )}

          {submitError && (
            <Alert variant="destructive">
              <IconAlertTriangle />
              <AlertTitle>Không thể cập nhật vai trò</AlertTitle>
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          )}

          <FieldGroup className="gap-4">
            <Field data-invalid={Boolean(fieldErrors.roles)}>
              <FieldLabel>Vai trò không gian làm việc</FieldLabel>
              <div className="grid gap-2 sm:grid-cols-3">
                {WORKSPACE_ROLES.map((role) => {
                  const checked = selectedRoles.includes(role);
                  const checkboxId = `account-role-${role}`;
                  return (
                    <label
                      key={role}
                      htmlFor={checkboxId}
                      className={cn(
                        'flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-colors',
                        checked
                          ? 'border-primary/40 bg-primary/5'
                          : 'border-border hover:bg-muted/40',
                        saving && 'cursor-not-allowed opacity-60',
                      )}
                    >
                      <Checkbox
                        id={checkboxId}
                        checked={checked}
                        disabled={saving}
                        onCheckedChange={(nextChecked) =>
                          toggleWorkspaceRole(role, nextChecked === true)
                        }
                      />
                      <span className="truncate font-medium text-foreground">
                        {roleLabels[role]}
                      </span>
                    </label>
                  );
                })}
              </div>
              {fieldErrors.roles && <FieldError>{fieldErrors.roles}</FieldError>}
            </Field>

            {hasAdminRole && (
              <>
                <Separator />
                <Field data-invalid={Boolean(fieldErrors.adminRoles)}>
                  <FieldLabel>Vai trò quản trị RBAC</FieldLabel>
                  <FieldDescription className="text-xs">
                    Chọn một hoặc nhiều vai trò quản trị. Chỉ được gán các vai trò nằm trong phạm vi
                    quyền hiện tại của bạn.
                  </FieldDescription>

                  {rolesLoading ? (
                    <div className="flex flex-col gap-2">
                      <Skeleton className="h-12 w-full rounded-lg" />
                      <Skeleton className="h-12 w-full rounded-lg" />
                    </div>
                  ) : rolesLoadError ? (
                    <Alert variant="destructive">
                      <IconAlertTriangle />
                      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                        <span>{rolesLoadError}</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={saving}
                          onClick={() => setRolesReloadTick((tick) => tick + 1)}
                        >
                          Thử lại
                        </Button>
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {adminRoles.map((role) => {
                        const checked = selectedAdminRoleIds.includes(role.id);
                        const exceedsActor =
                          actorPermissions !== null &&
                          !isPermissionSubset(role.permissions, actorPermissions);
                        const disabled = saving || exceedsActor;
                        const checkboxId = `account-admin-role-${role.id}`;

                        return (
                          <div
                            key={role.id}
                            className={cn(
                              'flex min-w-0 items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors',
                              checked ? 'border-primary/40 bg-primary/5' : 'border-border',
                              disabled && 'opacity-70',
                            )}
                          >
                            <Checkbox
                              id={checkboxId}
                              checked={checked}
                              disabled={disabled}
                              className="mt-0.5"
                              onCheckedChange={(nextChecked) =>
                                toggleAdminRoleId(role.id, nextChecked === true)
                              }
                            />
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                                <Label
                                  htmlFor={checkboxId}
                                  className={cn(
                                    'text-sm font-medium text-foreground',
                                    !disabled && 'cursor-pointer',
                                  )}
                                >
                                  {role.name}
                                </Label>
                                <div className="flex items-center gap-1.5">
                                  <Badge variant={role.is_system ? 'secondary' : 'outline'}>
                                    {role.is_system ? 'Hệ thống' : 'Tùy chỉnh'}
                                  </Badge>
                                  <span className="text-xs text-muted-foreground tabular-nums">
                                    {role.permissions.length} quyền
                                  </span>
                                </div>
                              </div>
                              <p className="text-xs text-muted-foreground">
                                {exceedsActor
                                  ? 'Vượt quá phạm vi quyền hiện tại của bạn.'
                                  : role.description || role.slug}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {fieldErrors.adminRoles && <FieldError>{fieldErrors.adminRoles}</FieldError>}
                </Field>
              </>
            )}

            <Field data-invalid={Boolean(fieldErrors.reason)}>
              <FieldLabel htmlFor="account-roles-reason">Lý do thay đổi</FieldLabel>
              <Textarea
                id="account-roles-reason"
                value={reason}
                maxLength={500}
                rows={2}
                disabled={saving}
                aria-invalid={Boolean(fieldErrors.reason)}
                placeholder="Ghi rõ lý do điều chỉnh vai trò để lưu nhật ký kiểm toán..."
                onChange={(event) => {
                  setReason(event.target.value);
                  setFieldErrors((prev) => ({ ...prev, reason: undefined }));
                }}
              />
              <FieldDescription className="text-xs tabular-nums">
                {reason.trim().length}/500 ký tự
              </FieldDescription>
              {fieldErrors.reason && <FieldError>{fieldErrors.reason}</FieldError>}
            </Field>
          </FieldGroup>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={saving || (hasAdminRole && (rolesLoading || Boolean(rolesLoadError)))}
            >
              <IconCheck data-icon="inline-start" />
              <span>{saving ? 'Đang lưu...' : 'Lưu phân quyền'}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
