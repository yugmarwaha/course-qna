import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import Board from '@shared/board/Board';
import Compose from '@shared/board/Compose';
import Thread from '@shared/board/Thread';
import { CourseProvider, useCourse } from '@shared/lib/course';
import { buttonClass } from '@shared/ui/Button';
import Login from '@shared/ui/Login';
import Shell, { CourseMenu, RequireAuth, RequireCourse } from '@shared/ui/Shell';
import { api } from './api';

function Layout() {
  const navigate = useNavigate();
  const { refresh } = useCourse();
  return (
    <Shell
      title={<CourseMenu onChange={() => navigate('/questions')} />}
      onLogout={refresh}
      action={
        <Link to="/questions/new" className={buttonClass('primary', 'sm')}>
          <Plus size={16} aria-hidden="true" /> Ask
        </Link>
      }
    />
  );
}

function LoginPage() {
  const { refresh } = useCourse();
  return (
    <Login
      api={api}
      title="Ask your course."
      about="Answers from staff, classmates and the course materials."
      netid
      onSignedIn={refresh}
    />
  );
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <CourseProvider api={api}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<RequireAuth />}>
            <Route element={<Layout />}>
              <Route element={<RequireCourse />}>
                <Route path="/questions" element={<Board />}>
                  <Route index element={<Compose />} />
                  <Route path="new" element={<Compose />} />
                  <Route path=":id" element={<Thread />} />
                </Route>
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/questions" replace />} />
        </Routes>
      </CourseProvider>
    </BrowserRouter>
  );
}
