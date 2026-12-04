import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  IconAlertTriangle,
  IconCheck,
  IconLock,
  IconPlus,
  IconRefresh,
  IconShieldCheck,
  IconShieldCog,
  IconTrash,
} from '@tabler/icons-react';
import { toast } from 'sonner';
import { ApiError, request, useLoad } from '../api';
import type { Input, Output, User } from '../api';
import { errorCode } from '../copy';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/admin/ui/card';
import { Checkbox } from '@/admin/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Input as TextInput } from '@/admin/ui/input';
import { Label } from '@/admin/ui/label';
import { Separator } from '@/admin/ui/separator';
import { Skeleton } from '@/admin/ui/skeleton';
import { Textarea } from '@/admin/ui/textarea';
import {
  ADMIN_PERMISSIONS,
  ADMIN_PERMISSION_GROUPS,
  hasAdminPermission,
  isPermissionSubset,
  rbacErrorMessage,
  type AdminPermission,
  type AdminPermissionCatalogItem,
  type AdminPermissionGroupId,
  type AdminRole,
} from './admin-permissions';

/** Formats selected vs total permissions count for the role matrix header. */
export function formatRolePermissionCount(selectedCount: number, totalCount: number): string {
  return `${selectedCount}/${totalCount}`;
}

/** Formats the immutable lock notice for the protected super_admin role. */
export function superAdminLockNotice(totalCount: number): string {
  return `Vai trò Quản trị tối cao luôn giữ toàn bộ ${totalCount} quyền và không thể chỉnh sửa hoặc xóa.`;
}

type PermissionsResponse = Output<'/api/v1/admin/permissions'>;
type RolesResponse = Output<'/api/v1/admin/roles'>;
type CreateRoleBody = Input<'/api/v1/admin/roles', 'post'>;
type UpdateRoleBody = Input<'/api/v1/admin/roles/{id}', 'patch'>;

const SLUG_PATTERN = /^[a-z][a-z0-9_]{1,63}$/;

type FormErrors = {
  slug?: string | undefined;
  name?: string | undefined;
  description?: string | undefined;
  permissions?: string | undefined;
};

/** Underline sub-navigation shared between Accounts list and RBAC Roles matrix. */
export function AdminAccountsSubnav({
  active,
  canManageRbac,
}: {
  active: 'accounts' | 'roles';
  canManageRbac: boolean;
}) {
  const tabs: ReadonlyArray<{ id: 'accounts' | 'roles'; to: string; label: string }> = canManageRbac
    ? [
        { id: 'accounts', to: '/admin/tai-khoan', label: 'Danh sách tài khoản' },
        { id: 'roles', to: '/admin/tai-khoan/vai-tro', label: 'Vai trò & Phân quyền' },
      ]
    : [{ id: 'accounts', to: '/admin/tai-khoan', label: 'Danh sách tài khoản' }];

  return (
    <nav
      aria-label="Điều hướng tài khoản và phân quyền"
      className="flex min-w-0 flex-wrap items-center gap-1 border-b border-border"
    >
      {tabs.map((tab) => {
        const isActive = active === tab.id;
        return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'relative inline-flex min-h-9 items-center px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
              isActive
                ? 'text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

function RolesLoadingSkeleton() {
  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(240px,290px)_minmax(0,1fr)] md:items-start">
      <Card className="min-w-0 gap-4 py-4">
        <CardHeader className="px-4 pb-0">
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-4 w-24" />
        </CardHeader>
        <CardContent className="flex flex-col gap-2.5 px-4">
          {Array.from({ length: 5 }).map((_, idx) => (
            <Skeleton key={idx} className="h-16 w-full rounded-lg" />
          ))}
        </CardContent>
      </Card>
      <Card className="min-w-0 gap-4 py-4">
        <CardHeader className="px-4 pb-0">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent className="flex flex-col gap-4 px-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-48 w-full" />
        </CardContent>
      </Card>
    </div>
  );
}

/** RBAC role list & 5-group permission matrix editor (/admin/tai-khoan/vai-tro). */
export function AdminRolesPage({ user }: { user: User }) {
  const canManageRbac = hasAdminPermission(user, 'rbac.manage');
  const actorPermissions = Array.isArray(user.permissions) ? user.permissions : null;

  const { result, reload } = useLoad('admin-rbac-roles', async (signal) => {
    const [permissionsRes, rolesRes] = await Promise.all([
      request<PermissionsResponse>('/admin/permissions', { signal }),
      request<RolesResponse>('/admin/roles', { signal }),
    ]);
    return {
      permissions: permissionsRes.items,
      roles: rolesRes.items,
    };
  });

  const [rolesOverride, setRolesOverride] = useState<AdminRole[] | null>(null);
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [mode, setMode] = useState<'edit' | 'create'>('edit');

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [selectedPermissions, setSelectedPermissions] = useState<AdminPermission[]>([]);
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [versionConflict, setVersionConflict] = useState(false);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const loadedRoles = result.state === 'ready' ? result.data.roles : null;
  const loadedPermissions = result.state === 'ready' ? result.data.permissions : null;
  const totalPermissionsCount = loadedPermissions?.length || ADMIN_PERMISSIONS.length;
  const rolesList = rolesOverride ?? loadedRoles ?? [];

  useEffect(() => {
    if (!loadedRoles) return;
    setRolesOverride(null);
    setSaveError('');
    setVersionConflict(false);
  }, [loadedRoles]);

  const activeRole = useMemo(() => {
    if (mode === 'create' || !rolesList.length) return null;
    if (selectedRoleId) {
      const match = rolesList.find((role) => role.id === selectedRoleId);
      if (match) return match;
    }
    return rolesList[0] ?? null;
  }, [mode, rolesList, selectedRoleId]);

  useEffect(() => {
    if (mode === 'create') return;
    if (!activeRole) return;
    setSelectedRoleId(activeRole.id);
    setName(activeRole.name);
    setSlug(activeRole.slug);
    setDescription(activeRole.description);
    setSelectedPermissions([...activeRole.permissions]);
    setFieldErrors({});
    setSaveError('');
    setVersionConflict(false);
  }, [mode, activeRole]);

  const groupedPermissions = useMemo(() => {
    const serverByCode = new Map<AdminPermission, AdminPermissionCatalogItem>();
    if (loadedPermissions) {
      for (const item of loadedPermissions) {
        serverByCode.set(item.code, item);
      }
    }

    return ADMIN_PERMISSION_GROUPS.map((group) => {
      const mergedItems: AdminPermissionCatalogItem[] = group.permissions.map((fallback) => {
        const serverItem = serverByCode.get(fallback.code);
        return serverItem ?? fallback;
      });
      if (loadedPermissions) {
        const knownCodes = new Set(mergedItems.map((item) => item.code));
        for (const item of loadedPermissions) {
          if (item.group === group.id && !knownCodes.has(item.code)) {
            mergedItems.push(item);
          }
        }
      }
      return {
        id: group.id as AdminPermissionGroupId,
        label: group.label,
        description: group.description,
        permissions: mergedItems,
      };
    });
  }, [loadedPermissions]);

  const isSuperAdmin = mode === 'edit' && activeRole?.slug === 'super_admin';
  const roleExceedsActor =
    mode === 'edit' &&
    activeRole !== null &&
    actorPermissions !== null &&
    !isPermissionSubset(activeRole.permissions, actorPermissions);

  const editorLocked = !canManageRbac || isSuperAdmin || roleExceedsActor || saving || deleting;

  function canGrantPermission(code: AdminPermission): boolean {
    if (actorPermissions === null) return true;
    return actorPermissions.includes(code);
  }

  function startCreateMode() {
    setMode('create');
    setSelectedRoleId(null);
    setName('');
    setSlug('');
    setDescription('');
    setSelectedPermissions([]);
    setFieldErrors({});
    setSaveError('');
    setVersionConflict(false);
  }

  function selectRole(role: AdminRole) {
    setMode('edit');
    setSelectedRoleId(role.id);
    setName(role.name);
    setSlug(role.slug);
    setDescription(role.description);
    setSelectedPermissions([...role.permissions]);
    setFieldErrors({});
    setSaveError('');
    setVersionConflict(false);
  }

  function togglePermission(code: AdminPermission, checked: boolean) {
    if (editorLocked || !canGrantPermission(code)) return;
    setSelectedPermissions((prev) => {
      if (checked) {
        return prev.includes(code) ? prev : [...prev, code];
      }
      return prev.filter((item) => item !== code);
    });
    setFieldErrors((prev) => ({ ...prev, permissions: undefined }));
  }

  function toggleGroupPermissions(
    groupItems: readonly AdminPermissionCatalogItem[],
    selectAll: boolean,
  ) {
    if (editorLocked) return;
    const grantableCodes = groupItems
      .map((item) => item.code)
      .filter((code) => canGrantPermission(code));
    if (!grantableCodes.length) return;
    const grantableSet = new Set(grantableCodes);

    setSelectedPermissions((prev) => {
      if (selectAll) {
        const next = new Set(prev);
        for (const code of grantableCodes) next.add(code);
        return Array.from(next);
      }
      return prev.filter((code) => !grantableSet.has(code));
    });
    setFieldErrors((prev) => ({ ...prev, permissions: undefined }));
  }

  function validateForm(): FormErrors {
    const errors: FormErrors = {};
    const trimmedName = name.trim();
    const trimmedSlug = slug.trim();
    const trimmedDesc = description.trim();

    if (!trimmedName || trimmedName.length > 80) {
      errors.name = 'Tên vai trò cần từ 1 đến 80 ký tự.';
    }
    if (mode === 'create') {
      if (!SLUG_PATTERN.test(trimmedSlug)) {
        errors.slug =
          'Mã định danh cần từ 2 đến 64 ký tự chữ thường, số hoặc dấu gạch dưới, bắt đầu bằng chữ cái.';
      }
    }
    if (trimmedDesc.length > 300) {
      errors.description = 'Mô tả tối đa 300 ký tự.';
    }
    if (selectedPermissions.length === 0) {
      errors.permissions = 'Chọn ít nhất một quyền cho vai trò này.';
    }
    return errors;
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (editorLocked) return;

    setSaveError('');
    setVersionConflict(false);

    const errors = validateForm();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});

    setSaving(true);
    try {
      if (mode === 'create') {
        const body: CreateRoleBody = {
          slug: slug.trim(),
          name: name.trim(),
          description: description.trim(),
          permissions: selectedPermissions,
        };
        const created = await request<AdminRole>('/admin/roles', {
          method: 'POST',
          body,
        });
        setRolesOverride([...rolesList, created]);
        setMode('edit');
        setSelectedRoleId(created.id);
        toast.success('Đã tạo vai trò mới.');
      } else if (activeRole) {
        const body: UpdateRoleBody = {
          version: activeRole.version,
          name: name.trim(),
          description: description.trim(),
          permissions: selectedPermissions,
        };
        const updated = await request<AdminRole>(
          `/admin/roles/${encodeURIComponent(activeRole.id)}`,
          {
            method: 'PATCH',
            body,
          },
        );
        setRolesOverride(rolesList.map((item) => (item.id === updated.id ? updated : item)));
        toast.success('Đã lưu thay đổi vai trò.');
      }
    } catch (caught) {
      if (caught instanceof ApiError && errorCode(caught) === 'VERSION_CONFLICT') {
        setVersionConflict(true);
      } else {
        setSaveError(rbacErrorMessage(caught));
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!activeRole || activeRole.is_system || deleting) return;
    setDeleteError('');
    setDeleting(true);
    try {
      await request<void>(
        `/admin/roles/${encodeURIComponent(activeRole.id)}?version=${activeRole.version}`,
        { method: 'DELETE' },
      );
      const remaining = rolesList.filter((item) => item.id !== activeRole.id);
      setRolesOverride(remaining);
      setDeleteDialogOpen(false);
      setSelectedRoleId(remaining[0]?.id ?? null);
      if (remaining.length === 0) {
        startCreateMode();
      }
      toast.success('Đã xóa vai trò.');
    } catch (caught) {
      if (errorCode(caught) === 'VERSION_CONFLICT') {
        setDeleteDialogOpen(false);
        setVersionConflict(true);
      } else {
        setDeleteError(rbacErrorMessage(caught));
      }
    } finally {
      setDeleting(false);
    }
  }

  function handleReloadLatest() {
    setRolesOverride(null);
    setVersionConflict(false);
    setSaveError('');
    reload();
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Vai trò &amp; Phân quyền
          </h1>
          <p className="text-sm text-muted-foreground">
            Thiết lập vai trò quản trị và ma trận quyền theo phân hệ.
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleReloadLatest}>
            <IconRefresh data-icon="inline-start" />
            <span>Làm mới</span>
          </Button>
        </div>
      </div>

      <AdminAccountsSubnav active="roles" canManageRbac={canManageRbac} />

      {result.state === 'loading' ? (
        <RolesLoadingSkeleton />
      ) : result.state === 'error' ? (
        <Alert variant="destructive">
          <IconAlertTriangle />
          <AlertTitle>Không thể tải danh sách vai trò</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{result.message}</span>
            <Button type="button" variant="outline" size="sm" onClick={handleReloadLatest}>
              <IconRefresh data-icon="inline-start" />
              <span>Thử lại</span>
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(240px,290px)_minmax(0,1fr)] md:items-start">
          <Card className="min-w-0 gap-0 overflow-hidden py-0">
            <CardHeader className="flex flex-col gap-3 border-b px-4 py-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-1">
                  <CardTitle className="text-base font-semibold">Danh sách vai trò</CardTitle>
                  <CardDescription className="tabular-nums">
                    {rolesList.length} vai trò quản trị
                  </CardDescription>
                </div>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                  <IconShieldCog className="size-4" aria-hidden="true" />
                </span>
              </div>

              {canManageRbac && (
                <Button
                  type="button"
                  size="sm"
                  className="w-full"
                  disabled={saving || deleting}
                  onClick={startCreateMode}
                >
                  <IconPlus data-icon="inline-start" />
                  <span>Tạo vai trò mới</span>
                </Button>
              )}
            </CardHeader>

            <CardContent className="p-2">
              <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Danh sách vai trò">
                {rolesList.map((role) => {
                  const selected = mode === 'edit' && activeRole?.id === role.id;
                  return (
                    <li key={role.id}>
                      <button
                        type="button"
                        onClick={() => selectRole(role)}
                        aria-current={selected ? 'true' : undefined}
                        className={cn(
                          'flex w-full min-w-0 flex-col gap-1.5 rounded-lg border px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                          selected
                            ? 'border-primary/40 bg-primary/5'
                            : 'border-transparent hover:bg-muted/60',
                        )}
                      >
                        <div className="flex min-w-0 items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-foreground">
                            {role.name}
                          </span>
                          <Badge variant={role.is_system ? 'secondary' : 'outline'}>
                            {role.is_system ? 'Hệ thống' : 'Tùy chỉnh'}
                          </Badge>
                        </div>
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span className="truncate font-mono">{role.slug}</span>
                          <span className="shrink-0 tabular-nums">
                            {role.assigned_user_count} nhân sự · {role.permissions.length} quyền
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          <Card className="min-w-0 gap-0 overflow-hidden py-0">
            <CardHeader className="flex flex-row items-start justify-between gap-3 border-b px-4 py-4">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <CardTitle className="truncate text-base font-semibold">
                    {mode === 'create'
                      ? 'Tạo vai trò mới'
                      : (activeRole?.name ?? 'Chỉnh sửa vai trò')}
                  </CardTitle>
                  {mode === 'edit' && activeRole && (
                    <Badge variant={activeRole.is_system ? 'secondary' : 'outline'}>
                      {activeRole.is_system ? 'Hệ thống' : 'Tùy chỉnh'}
                    </Badge>
                  )}
                </div>
                <CardDescription>
                  {mode === 'create'
                    ? 'Đặt mã định danh, tên hiển thị và phạm vi quyền hạn cho vai trò mới.'
                    : activeRole
                      ? `${activeRole.slug} · ${activeRole.assigned_user_count} nhân sự đang sử dụng`
                      : 'Chọn một vai trò ở danh sách bên trái.'}
                </CardDescription>
              </div>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                {isSuperAdmin ? (
                  <IconLock className="size-4" aria-hidden="true" />
                ) : (
                  <IconShieldCheck className="size-4" aria-hidden="true" />
                )}
              </span>
            </CardHeader>

            <form noValidate onSubmit={handleSave}>
              <CardContent className="flex min-w-0 flex-col gap-5 p-4">
                {isSuperAdmin && (
                  <Alert>
                    <IconLock />
                    <AlertTitle>Vai trò được bảo vệ</AlertTitle>
                    <AlertDescription>
                      {superAdminLockNotice(totalPermissionsCount)}
                    </AlertDescription>
                  </Alert>
                )}

                {!isSuperAdmin && roleExceedsActor && (
                  <Alert>
                    <IconLock />
                    <AlertTitle>Chỉ xem vai trò</AlertTitle>
                    <AlertDescription>
                      Vai trò này bao gồm quyền vượt quá phạm vi quyền hiện tại của bạn nên không
                      thể chỉnh sửa hoặc xóa.
                    </AlertDescription>
                  </Alert>
                )}

                {versionConflict && (
                  <Alert variant="destructive">
                    <IconAlertTriangle />
                    <AlertTitle>Vai trò đã thay đổi ở phiên khác</AlertTitle>
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Dữ liệu trên máy chủ mới hơn phiên bản bạn đang chỉnh sửa. Vui lòng tải lại.
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleReloadLatest}
                      >
                        <IconRefresh data-icon="inline-start" />
                        <span>Tải lại mới nhất</span>
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}

                {saveError && (
                  <Alert variant="destructive">
                    <IconAlertTriangle />
                    <AlertTitle>Không thể lưu vai trò</AlertTitle>
                    <AlertDescription>{saveError}</AlertDescription>
                  </Alert>
                )}

                <FieldGroup className="gap-4">
                  <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                    <Field data-invalid={Boolean(fieldErrors.name)}>
                      <FieldLabel htmlFor="rbac-role-name">Tên vai trò</FieldLabel>
                      <TextInput
                        id="rbac-role-name"
                        value={name}
                        maxLength={80}
                        disabled={editorLocked}
                        aria-invalid={Boolean(fieldErrors.name)}
                        placeholder="Ví dụ: Điều phối học vụ"
                        onChange={(event) => {
                          setName(event.target.value);
                          setFieldErrors((prev) => ({ ...prev, name: undefined }));
                        }}
                      />
                      {fieldErrors.name && <FieldError>{fieldErrors.name}</FieldError>}
                    </Field>

                    <Field data-invalid={Boolean(fieldErrors.slug)}>
                      <FieldLabel htmlFor="rbac-role-slug">Mã định danh (slug)</FieldLabel>
                      <TextInput
                        id="rbac-role-slug"
                        value={slug}
                        maxLength={64}
                        disabled={mode === 'edit' || editorLocked}
                        readOnly={mode === 'edit'}
                        className="font-mono"
                        aria-invalid={Boolean(fieldErrors.slug)}
                        placeholder="academic_coordinator"
                        onChange={(event) => {
                          setSlug(event.target.value);
                          setFieldErrors((prev) => ({ ...prev, slug: undefined }));
                        }}
                      />
                      <FieldDescription className="text-xs">
                        {mode === 'create'
                          ? '2–64 ký tự chữ thường, số và dấu gạch dưới (_), bắt đầu bằng chữ cái.'
                          : 'Mã định danh không thể thay đổi sau khi tạo.'}
                      </FieldDescription>
                      {fieldErrors.slug && <FieldError>{fieldErrors.slug}</FieldError>}
                    </Field>
                  </div>

                  <Field data-invalid={Boolean(fieldErrors.description)}>
                    <FieldLabel htmlFor="rbac-role-description">Mô tả</FieldLabel>
                    <Textarea
                      id="rbac-role-description"
                      value={description}
                      maxLength={300}
                      rows={2}
                      disabled={editorLocked}
                      aria-invalid={Boolean(fieldErrors.description)}
                      placeholder="Mô tả ngắn gọn trách nhiệm của vai trò này..."
                      onChange={(event) => {
                        setDescription(event.target.value);
                        setFieldErrors((prev) => ({ ...prev, description: undefined }));
                      }}
                    />
                    {fieldErrors.description && <FieldError>{fieldErrors.description}</FieldError>}
                  </Field>
                </FieldGroup>

                <Separator />

                <section aria-label="Ma trận phân quyền" className="flex min-w-0 flex-col gap-3">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <h2 className="text-sm font-semibold text-foreground">
                        Ma trận quyền hạn (
                        {formatRolePermissionCount(
                          selectedPermissions.length,
                          totalPermissionsCount,
                        )}
                        )
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Chỉ có thể cấp các quyền nằm trong phạm vi quyền hiện tại của bạn.
                      </p>
                    </div>
                  </div>

                  {fieldErrors.permissions && (
                    <Alert variant="destructive">
                      <IconAlertTriangle />
                      <AlertDescription>{fieldErrors.permissions}</AlertDescription>
                    </Alert>
                  )}

                  <div className="flex min-w-0 flex-col gap-3">
                    {groupedPermissions.map((group) => {
                      const grantableInGroup = group.permissions.filter((item) =>
                        canGrantPermission(item.code),
                      );
                      const selectedInGroup = group.permissions.filter((item) =>
                        selectedPermissions.includes(item.code),
                      ).length;
                      const allGrantableSelected =
                        grantableInGroup.length > 0 &&
                        grantableInGroup.every((item) => selectedPermissions.includes(item.code));

                      return (
                        <div
                          key={group.id}
                          className="overflow-hidden rounded-lg border border-border bg-card"
                        >
                          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3.5 py-2.5">
                            <div className="flex min-w-0 flex-col gap-0.5">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-semibold text-foreground">
                                  {group.label}
                                </span>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {selectedInGroup}/{group.permissions.length}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground">{group.description}</p>
                            </div>

                            {!editorLocked && grantableInGroup.length > 0 && (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() =>
                                  toggleGroupPermissions(group.permissions, !allGrantableSelected)
                                }
                              >
                                {allGrantableSelected ? 'Bỏ chọn' : 'Chọn nhóm'}
                              </Button>
                            )}
                          </div>

                          <div className="divide-y divide-border">
                            {group.permissions.map((perm) => {
                              const checked = selectedPermissions.includes(perm.code);
                              const grantable = canGrantPermission(perm.code);
                              const disabled = editorLocked || !grantable;
                              const checkboxId = `rbac-perm-${perm.code}`;

                              return (
                                <div
                                  key={perm.code}
                                  className={cn(
                                    'flex min-w-0 items-start gap-3 px-3.5 py-2.5 transition-colors',
                                    !disabled && 'hover:bg-muted/30',
                                    disabled && 'opacity-75',
                                  )}
                                >
                                  <Checkbox
                                    id={checkboxId}
                                    checked={checked}
                                    disabled={disabled}
                                    className="mt-0.5"
                                    onCheckedChange={(nextChecked) =>
                                      togglePermission(perm.code, nextChecked === true)
                                    }
                                  />
                                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                                      <Label
                                        htmlFor={checkboxId}
                                        className={cn(
                                          'text-sm font-medium text-foreground',
                                          !disabled && 'cursor-pointer',
                                        )}
                                      >
                                        {perm.label}
                                      </Label>
                                      {perm.sensitive && <Badge variant="warning">Nhạy cảm</Badge>}
                                      <span className="font-mono text-[11px] text-muted-foreground">
                                        {perm.code}
                                      </span>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                      {perm.description}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </CardContent>

              <CardFooter className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3.5">
                <div className="flex min-w-0 items-center gap-2">
                  {mode === 'edit' && activeRole && !activeRole.is_system && canManageRbac && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saving || deleting || roleExceedsActor}
                      className="text-destructive hover:text-destructive"
                      onClick={() => {
                        setDeleteError('');
                        setDeleteDialogOpen(true);
                      }}
                    >
                      <IconTrash data-icon="inline-start" />
                      <span>Xóa vai trò</span>
                    </Button>
                  )}
                </div>

                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {mode === 'create' && rolesList.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saving}
                      onClick={() => {
                        const firstRole = rolesList[0];
                        if (firstRole) selectRole(firstRole);
                      }}
                    >
                      Hủy
                    </Button>
                  )}
                  {!isSuperAdmin && canManageRbac && (
                    <Button type="submit" size="sm" disabled={editorLocked}>
                      <IconCheck data-icon="inline-start" />
                      <span>{saving ? 'Đang lưu...' : 'Lưu vai trò'}</span>
                    </Button>
                  )}
                </div>
              </CardFooter>
            </form>
          </Card>
        </div>
      )}

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="bg-card">
          <DialogHeader>
            <DialogTitle>Xóa vai trò {activeRole?.name}</DialogTitle>
            <DialogDescription>
              Thao tác này sẽ xóa vĩnh viễn vai trò tùy chỉnh{' '}
              <span className="font-mono">{activeRole?.slug}</span>. Nếu vai trò đang được gán cho
              tài khoản quản trị, bạn cần gỡ gán trước khi xóa.
            </DialogDescription>
          </DialogHeader>

          {deleteError && (
            <Alert variant="destructive">
              <IconAlertTriangle />
              <AlertTitle>Không thể xóa vai trò</AlertTitle>
              <AlertDescription>{deleteError}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setDeleteDialogOpen(false)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={handleConfirmDelete}
            >
              {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
