import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Login from '@shared/ui/Login';
import Shell, { RequireAuth } from '@shared/ui/Shell';
import { api } from './api';
import CoursePage from './pages/CoursePage';
import CoursesPage from './pages/CoursesPage';
import PeoplePage from './pages/PeoplePage';
import PersonPage from './pages/PersonPage';

const TABS = [
  { to: '/courses', label: 'Courses' },
  { to: '/users', label: 'People' },
];

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Routes>
        <Route
          path="/login"
          element={
            <Login api={api} title="Run the courses." about="Courses, rosters and access." onSignedIn={() => undefined} />
          }
        />
        <Route element={<RequireAuth />}>
          <Route element={<Shell title={<span className="font-semibold">Admin</span>} tabs={TABS} />}>
            <Route path="/courses" element={<CoursesPage />} />
            <Route path="/courses/:courseId/roster" element={<CoursePage />} />
            <Route path="/users" element={<PeoplePage />} />
            <Route path="/users/:userId" element={<PersonPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/courses" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
