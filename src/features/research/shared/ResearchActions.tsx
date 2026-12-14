import { useEffect, type ReactNode } from 'react';
import './research.css';
export function ResearchActions({ children }: { children: ReactNode }) {
  useEffect(() => {
    const viewport = window.visualViewport;
    function reveal() {
      const focus = document.activeElement;
      if (
        focus?.closest('.research-page') &&
        viewport &&
        focus.getBoundingClientRect().bottom > viewport.height - 100
      )
        focus.scrollIntoView({ block: 'center' });
    }
    viewport?.addEventListener('resize', reveal);
    return () => viewport?.removeEventListener('resize', reveal);
  }, []);
  return <footer className="research-actions">{children}</footer>;
}
