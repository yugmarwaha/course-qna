import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import Board from '@shared/board/Board';
import Compose from '@shared/board/Compose';
import ReviewStart from '@shared/board/ReviewStart';
import Thread from '@shared/board/Thread';
import { CourseProvider, useCourse } from '@shared/lib/course';
import { buttonClass } from '@shared/ui/Button';
import Login from '@shared/ui/Login';
import Shell, { CourseMenu, RequireAuth, RequireCourse } from '@shared/ui/Shell';
import { api } from './api';
import AssistantPage from './pages/AssistantPage';
import ResourcesPage from './pages/ResourcesPage';
import TopicsPage from './pages/TopicsPage';

const TABS = [
  { to: '/questions', label: 'Questions' },
  { to: '/categories', label: 'Topics' },
  { to: '/resources', label: 'Resources' },
  { to: '/rag-settings', label: 'Assistant' },
];

function Layout() {
  const navigate = useNavigate();
  const { refresh } = useCourse();
  return (
    <Shell
      title={<CourseMenu onChange={() => navigate('/questions')} />}
      tabs={TABS}
      onLogout={refresh}
      action={
        <Link to="/questions/new" className={buttonClass('quiet', 'sm')}>
          <Plus size={16} aria-hidden="true" /> New
        </Link>
      }
    />
  );
}

/** A new course gives every page a clean start: no draft or list of the old course stays. */
function PerCourse({ page: PageOf }: { page: () => JSX.Element }) {
  const { course } = useCourse();
  return <PageOf key={course?.id} />;
}

function LoginPage() {
  const { refresh } = useCourse();
  return (
    <Login
      api={api}
      title="Answer once."
      about="Verify answers, and choose what the assistant reads."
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
                <Route path="/questions" element={<Board isStaff />}>
                  <Route index element={<ReviewStart />} />
                  <Route path="new" element={<Compose />} />
                  <Route path=":id" element={<Thread />} />
                </Route>
                <Route path="/categories" element={<PerCourse page={TopicsPage} />} />
                <Route path="/resources" element={<PerCourse page={ResourcesPage} />} />
                <Route path="/rag-settings" element={<PerCourse page={AssistantPage} />} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/questions" replace />} />
        </Routes>
      </CourseProvider>
    </BrowserRouter>
  );
}
