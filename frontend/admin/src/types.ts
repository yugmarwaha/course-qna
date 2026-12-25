export interface Course {
  id: number;
  name: string;
  semester: string;
  created_at: string;
}

export interface Person {
  id: string;
  username: string | null;
  netid: string | null;
  display_name: string | null;
  email: string | null;
  role: string;
  created_at: string;
  last_login: string | null;
}

export interface PersonWithAccess extends Person {
  course_access: { course_id: number; role: 'STUDENT' | 'STAFF' }[];
}

export type StaffMember = Pick<Person, 'id' | 'username' | 'netid' | 'display_name' | 'email'>;

export interface RosterEntry {
  id: number;
  netid: string;
  full_name: string;
  email: string;
  is_active: boolean;
}

export interface RosterResult {
  imported: number;
  updated: number;
  deactivated: number;
  errors: string[];
}

export interface StaffResult {
  accounts_created: number;
  access_granted: number;
  already_staff: number;
  errors: string[];
}

export const nameOf = (p: StaffMember) => p.display_name || p.username || p.netid || 'No name';
export const loginOf = (p: StaffMember) => p.username || p.netid || '';
