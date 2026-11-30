import { Link, Outlet } from 'react-router-dom';
import { GitFork, ShieldCheck } from 'lucide-react';
import { viewerConfig } from '../../api/client';

export function AppLayout() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="viewer-topbar">
        <Link to="/" className="flex items-center gap-3 text-white">
          <div className="viewer-logo">
            <GitFork size={21} />
          </div>
          <span className="font-semibold tracking-tight">Temporal execution viewer</span>
        </Link>
        <nav className="flex min-w-0 items-center gap-5">
          <Link to="/" className="viewer-nav-link">
            Workflows
          </Link>
          <span className="viewer-access-mode">
            <ShieldCheck size={15} aria-hidden="true" />
            {viewerConfig.writeActions ? 'Management' : 'Read only'}
          </span>
        </nav>
      </header>
      <main className="mx-auto flex max-w-[1800px] flex-col gap-5 px-5 py-6 md:px-8">
        <Outlet />
      </main>
    </div>
  );
}
