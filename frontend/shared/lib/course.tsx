import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Api } from './api';
import type { MyCourse } from './types';

interface CourseContextValue {
  api: Api;
  courses: MyCourse[];
  course: MyCourse | null;
  setCourseId: (id: number) => void;
  loading: boolean;
  /** Load the courses again. Call this after a login or a logout: the provider stays mounted. */
  refresh: () => Promise<void>;
}

const CourseContext = createContext<CourseContextValue | null>(null);

/** The course in `?course=`. Citations of earlier threads carry it. */
function courseFromUrl(): number | null {
  const value = new URLSearchParams(window.location.search).get('course');
  return value && /^\d+$/.test(value) ? Number(value) : null;
}

function remember(id: number) {
  localStorage.setItem('course_id', String(id));
}

export function CourseProvider({ api, children }: { api: Api; children: ReactNode }) {
  const [courses, setCourses] = useState<MyCourse[]>([]);
  const [courseId, setId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!localStorage.getItem('token')) {
      setCourses([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const mine = await api.get<MyCourse[]>('/courses/mine');
      const wanted = courseFromUrl();
      const fromUrl = mine.find((c) => c.id === wanted);
      if (fromUrl) remember(fromUrl.id);
      const saved = Number(localStorage.getItem('course_id'));
      setCourses(mine);
      setId((fromUrl ?? mine.find((c) => c.id === saved) ?? mine[0])?.id ?? null);
    } catch {
      setCourses([]); // The API client handles an ended session.
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setCourseId = useCallback((id: number) => {
    setId(id);
    remember(id);
  }, []);

  const course = courses.find((c) => c.id === courseId) ?? null;
  return (
    <CourseContext.Provider value={{ api, courses, course, setCourseId, loading, refresh }}>
      {children}
    </CourseContext.Provider>
  );
}

export function useCourse() {
  const value = useContext(CourseContext);
  if (!value) throw new Error('useCourse needs a CourseProvider');
  return value;
}
