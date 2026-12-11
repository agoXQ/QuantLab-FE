import { DownOutlined } from '@ant-design/icons';
import { Grid } from 'antd';
import type { ReactNode } from 'react';

/** Secondary information stays accessible without extending the mobile workspace. */
export default function MobileSection({ title, children, defaultOpen = false }: {
  title: string; children: ReactNode; defaultOpen?: boolean;
}) {
  const screens = Grid.useBreakpoint();
  if (screens.md) return <>{children}</>;
  return <details className="mobile-section" open={defaultOpen || undefined}>
    <summary>{title}<DownOutlined className="mobile-section-chevron" aria-hidden /></summary>
    <div className="mobile-section-body">{children}</div>
  </details>;
}
