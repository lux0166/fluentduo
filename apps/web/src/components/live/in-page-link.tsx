import { Link, useLocation } from 'react-router';
import type { ReactNode } from 'react';

export function InPageLink({
  href,
  children,
  className,
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  const location = useLocation();
  return (
    <Link
      to={{ pathname: location.pathname, search: location.search, hash: href }}
      {...(className ? { className } : {})}
      onClick={() => {
        requestAnimationFrame(() => {
          const target = document.getElementById(href.slice(1));
          if (target) {
            if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
            target.focus({ preventScroll: true });
            target.scrollIntoView({ block: 'start' });
          }
        });
      }}
    >
      {children}
    </Link>
  );
}
