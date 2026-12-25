import { useState, type ReactNode } from 'react';
import { NavLink, Navigate, Outlet, useNavigate } from 'react-router-dom';
import { ChevronDown, CircleUserRound } from 'lucide-react';
import { readTheme, saveTheme, type Theme } from '../lib/theme';
import { useCourse } from '../lib/course';
import { cn } from '../lib/utils';
import { Segmented } from './fields';
import { Menu, MenuItem } from './Menu';
import Seal from './Seal';
import { Toaster } from './toast';

export function RequireAuth() {
  return localStorage.getItem('token') ? <Outlet /> : <Navigate to="/login" replace />;
}

function AccountMenu({ onLogout }: { onLogout: () => void }) {
  const [theme, setTheme] = useState<Theme>(readTheme);
  return (
    <Menu
      label="Account and theme"
      align="right"
      width={232}
      trigger={<CircleUserRound size={21} strokeWidth={1.75} aria-hidden="true" />}
      triggerClass="press grid h-9 w-9 place-items-center rounded-md text-ink-2 hover:bg-ink/5 hover:text-ink"
    >
      {() => (
        <>
          <div className="px-1 pb-2 pt-1">
            <Segmented
              label="Theme"
              value={theme}
              onChange={(next) => {
                setTheme(next);
                saveTheme(next);
              }}
              options={[
                { value: 'system', label: 'Auto' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
            />
          </div>
          <MenuItem onSelect={onLogout}>Sign out</MenuItem>
        </>
      )}
    </Menu>
  );
}

/** The pages of a course. It explains an account that has no course. */
export function RequireCourse() {
  const { course, loading } = useCourse();
  if (course) return <Outlet />;
  if (loading) return null;
  return (
    <main className="mx-auto max-w-md px-6 pt-24">
      <h1 className="text-title font-semibold tracking-tight">No course yet</h1>
      <p className="mt-2 text-ink-2">
        Your account is not on the roster of a course. Ask your instructor to add you, then sign in again.
      </p>
    </main>
  );
}

/** The name of the course. It is a menu only when there is another course to choose. */
export function CourseMenu({ onChange }: { onChange: () => void }) {
  const { courses, course, setCourseId } = useCourse();
  if (!course) return null;
  if (courses.length === 1) return <span className="truncate font-semibold">{course.name}</span>;
  return (
    <Menu
      label={`Course: ${course.name}`}
      width={300}
      triggerClass="press flex h-9 w-full min-w-0 items-center gap-1 rounded-md px-2 font-semibold hover:bg-ink/5"
      trigger={
        <>
          <span className="truncate">{course.name}</span>
          <ChevronDown size={16} className="shrink-0 text-ink-3" aria-hidden="true" />
        </>
      }
    >
      {(close) =>
        courses.map((c) => (
          <MenuItem
            key={c.id}
            selected={c.id === course.id}
            onSelect={() => {
              close();
              if (c.id === course.id) return;
              setCourseId(c.id);
              onChange();
            }}
          >
            <span className="block truncate font-medium">{c.name}</span>
            <span className="block text-sm text-ink-3">{c.semester}</span>
          </MenuItem>
        ))
      }
    </Menu>
  );
}

interface ShellProps {
  title: ReactNode;
  tabs?: { to: string; label: string }[];
  action?: ReactNode;
  onLogout?: () => void;
}

/** The frame of a signed-in app: one bar, then the page. */
export default function Shell({ title, tabs = [], action, onLogout }: ShellProps) {
  const navigate = useNavigate();

  function logout() {
    localStorage.removeItem('token');
    onLogout?.();
    navigate('/login');
  }

  return (
    <div className="flex h-[100dvh] flex-col">
      <header className="z-30 flex shrink-0 flex-wrap items-center gap-x-2 border-b border-line bg-paper px-3 sm:px-4">
        <div className="flex h-14 min-w-0 items-center gap-2 max-md:flex-1">
          <NavLink to="/" aria-label="QnA home" className="press rounded-md p-1">
            <Seal size={26} />
          </NavLink>
          {title}
        </div>
        {tabs.length > 0 && (
          <nav className="flex gap-1 max-md:order-last max-md:w-full max-md:overflow-x-auto max-md:pb-2 md:ml-4" aria-label="Main">
            {tabs.map((tab) => (
              <NavLink
                key={tab.to}
                to={tab.to}
                className={({ isActive }) =>
                  cn(
                    'flex h-9 items-center whitespace-nowrap rounded-md px-3 font-medium transition-colors',
                    isActive ? 'bg-ink/[0.07] text-ink' : 'text-ink-2 hover:text-ink'
                  )
                }
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-1">
          {action}
          <AccountMenu onLogout={logout} />
        </div>
      </header>
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
      <Toaster />
    </div>
  );
}
