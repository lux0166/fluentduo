import type { ReactNode } from 'react';
import { PublicHeader } from './public-header';
import './public-page.css';

export function PublicPage({
  id,
  layout,
  navigation,
  children,
  footer,
}: {
  id: string;
  layout: string;
  navigation?: 'home';
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="fd-public public-page">
      <a className="journey-skip-link" href={'#' + id}>
        Đến nội dung chính
      </a>
      <PublicHeader navigation={navigation} />
      <main className={`shell ${layout}`} id={id} tabIndex={-1}>
        {children}
      </main>
      {footer}
    </div>
  );
}

export function PublicStatus({
  title,
  loading,
  children,
  actions,
}: {
  title: string;
  loading?: boolean;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <PublicPage id="public-status" layout="public-status">
      <section role={loading ? 'status' : undefined} aria-labelledby="public-status-title">
        <h1 className="public-title" id="public-status-title">
          {title}
        </h1>
        {children}
        {actions && <div className="public-status-actions">{actions}</div>}
      </section>
    </PublicPage>
  );
}
