import { useRef, type ReactNode } from 'react';
import { PublicHeader } from './public-header';
import './public-page.css';

export function PublicPage({
  id,
  layout,
  navigation,
  children,
  footer,
  preserveHashOnSkip = false,
}: {
  id: string;
  layout: string;
  navigation?: 'home';
  children: ReactNode;
  footer?: ReactNode;
  preserveHashOnSkip?: boolean;
}) {
  const main = useRef<HTMLElement>(null);
  return (
    <div className="fd-public public-page">
      <a
        className="journey-skip-link"
        href={'#' + id}
        onClick={(event) => {
          if (!preserveHashOnSkip || !main.current) return;
          event.preventDefault();
          main.current.focus();
        }}
      >
        Đến nội dung chính
      </a>
      <PublicHeader navigation={navigation} />
      <main ref={main} className={`shell ${layout}`} id={id} tabIndex={-1}>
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
        {loading ? (
          <p className="public-title" id="public-status-title">
            {title}
          </p>
        ) : (
          <h1 className="public-title" id="public-status-title">
            {title}
          </h1>
        )}
        {children}
        {actions && <div className="public-status-actions">{actions}</div>}
      </section>
    </PublicPage>
  );
}
