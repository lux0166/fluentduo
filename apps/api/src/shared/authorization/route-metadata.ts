import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE = 'fluentduo.public';
export const PublicRoute = () => SetMetadata(PUBLIC_ROUTE, true);
export const SESSION_PROBE = 'fluentduo.session-probe';
export const SessionProbe = () => SetMetadata(SESSION_PROBE, true);
export const PASSWORD_FLOW = 'fluentduo.password-flow';
export const PasswordFlow = () => SetMetadata(PASSWORD_FLOW, true);
export const MFA_FLOW = 'fluentduo.mfa-flow';
export const MfaFlow = () => SetMetadata(MFA_FLOW, true);
