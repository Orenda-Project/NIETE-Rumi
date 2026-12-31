import api from '../services/api';

/** /api/portal/user-admin (dashboard/routes/portal-user-admin.routes.js). The server decides who is an admin, every time. */
export type Role = 'teacher' | 'principal' | 'coach';
export type Level = 'PRIMARY' | 'MIDDLE' | 'HIGH';
export type SchoolRef = { id: string; name: string; emis: string | null; region: string | null; isActive: boolean };
export type Person = { id: string; name: string | null; phone: string; role: Role | null; levels: Level[]; schools: SchoolRef[] };
export type School = SchoolRef & { district: string | null; teachers: number; principals: number; coaches: number };
export type Area = { id: string; title: string; region: string; district: string | null };
export type Paged<K extends string, T> = { [P in K]: T[] } & { total: number };

/** What a write answers: done, or the reason it was refused (copy.ts `refusals`). */
export type Refusal = { ok: false; reason: string; hoursRemaining?: number; people?: number; coaches?: number; schoolName?: string };
export type Done<T = object> = ({ ok: true } & T) | Refusal;
export type Check = {
  outcome: 'new' | 'move' | 'already_here'; needsName: boolean; toSchoolName: string;
  person: { id: string; name: string | null; role: Role | null; schoolName: string | null } | null;
};
export type Changes = { name?: string; phone?: string; role?: Role; schoolIds?: string[]; levels?: Level[] };
export type NewUser = { role: Role; phone: string; name?: string; schoolIds: string[]; levels?: Level[] };

const get = async <T,>(path: string, params?: object): Promise<T> => (await api.get(`/user-admin/${path}`, { params })).data;

/** Never throws: an unreachable server is the refusal `failed`. */
async function post<T>(path: string, body: object): Promise<Done<T>> {
  try {
    return (await api.post(`/user-admin/${path}`, body)).data;
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export const userAdmin = {
  users: (p: { q?: string; role?: Role; schoolId?: string; page: number }) => get<Paged<'users', Person>>('users', p),
  user: async (id: string) => (await get<{ user: Person }>(`users/${id}`)).user,
  schools: (p: { q?: string; status?: 'active' | 'inactive'; page: number }) => get<Paged<'schools', School>>('schools', p),
  school: async (id: string) => (await get<{ school: School }>(`schools/${id}`)).school,
  areas: async () => (await get<{ areas: Area[] }>('areas')).areas,
  check: (u: NewUser) => post<Check>('users/check', u),
  add: (u: NewUser) => post<{ userId: string; warning?: string }>('users', u),
  edit: (id: string, changes: Changes) => post<{ warning?: string }>(`users/${id}/edit`, { changes }),
  remove: (id: string) => post(`users/${id}/remove`, {}),
  addSchool: (s: { name: string; emis: string; areaId: string; confirmSimilar?: boolean }) => post<{ schoolId: string }>('schools', s),
  editSchool: (id: string, changes: { name?: string; emis?: string; areaId?: string }) => post(`schools/${id}/edit`, { changes }),
  setActive: (id: string, active: boolean) => post(`schools/${id}/active`, { active }),
};
