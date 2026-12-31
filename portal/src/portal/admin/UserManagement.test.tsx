import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock('../services/api', () => ({ default: http, language: { get: async () => ({ language: 'en', locked: false }), set: async () => undefined } }));
const logout = vi.hoisted(() => vi.fn());
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ user: { role: 'admin' }, loading: false, logout }) }));

import UserManagement from './UserManagement';

const A = { id: 's-a', name: 'School A', emis: '101', region: 'Tarnol', isActive: true };
const B = { id: 's-b', name: 'School B', emis: null, region: 'Tarnol', isActive: true };
const full = (s: typeof A | typeof B, over = {}) => ({ ...s, district: null, teachers: 2, principals: 1, coaches: 0, ...over });
const SARA = { id: 'u1', name: 'Sara Testwala', phone: '923001110001', role: 'teacher', levels: ['PRIMARY'], schools: [A] };
const COACH = { id: 'u2', name: 'Bilal Testwala', phone: '923001110002', role: 'coach', levels: [], schools: [A, B] };
let gets: Record<string, unknown>;
let posts: Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  gets = {
    users: { users: [SARA, COACH], total: 2 }, 'users/u1': { user: SARA }, 'users/u2': { user: COACH },
    schools: { schools: [full(A), full(B)], total: 2 }, 'schools/s-a': { school: full(A) }, 'schools/s-b': { school: full(B, { teachers: 0, principals: 0 }) },
    areas: { areas: [{ id: 'r:Tarnol', title: 'Tarnol', region: 'Tarnol', district: null }] },
  };
  posts = {};
  http.get.mockImplementation(async (url: string) => {
    const key = url.replace('/user-admin/', '');
    if (!(key in gets)) throw new Error(`no ${key}`);
    return { data: gets[key] };
  });
  http.post.mockImplementation(async (url: string) => ({ data: posts[url.replace('/user-admin/', '')] ?? { ok: true } }));
});

const open = (at: string) => render(
  <MemoryRouter initialEntries={[`/portal/admin/${at}`]}><Routes><Route path="/portal/admin/*" element={<UserManagement />} /></Routes></MemoryRouter>,
);
const sent = (path: string) => http.post.mock.calls.filter(([u]) => u === `/user-admin/${path}`).map(([, b]) => b);
const pickSchool = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name: /Select school|Add a school/ }));
  await userEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: new RegExp(name) }));
};

describe('users', () => {
  it('lists people with their phone, role and school; the role filter and the search reach the server', async () => {
    open('users');
    expect(await screen.findByText('Sara Testwala')).toBeInTheDocument();
    expect(screen.getByText(/0300 1110001 · School A/)).toBeInTheDocument();
    expect(screen.getByText(/School A \+ 1 more/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Coaches' }));
    await userEvent.type(screen.getByRole('searchbox'), 'bil');
    await waitFor(() => expect(http.get).toHaveBeenLastCalledWith('/user-admin/users', { params: { q: 'bil', role: 'coach', schoolId: undefined, page: 1 } }));
  });

  it('says it could not load, and tries again', async () => {
    const users = gets.users;
    delete gets.users;
    open('users');
    expect(await screen.findByText('Could not load')).toBeInTheDocument();
    gets.users = users;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Sara Testwala')).toBeInTheDocument();
  });

  it('says so while User management is switched off (the server answers 404)', async () => {
    http.get.mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } }));
    open('users');
    expect(await screen.findByText('User management is not switched on yet.')).toBeInTheDocument();
    expect(screen.queryByText('Could not load')).toBeNull();
  });

  const fill = async () => {
    await userEvent.click(await screen.findByRole('radio', { name: 'Teacher' }));
    await userEvent.type(screen.getByLabelText('Phone number'), '03001110001');
    await userEvent.type(screen.getByLabelText('Full name'), 'Sara Testwala');
    await pickSchool('School B');
    expect(screen.getByTestId('user-save')).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Primary' }));
  };

  it('a new number is added at once, then opens', async () => {
    posts['users/check'] = { ok: true, outcome: 'new', needsName: true, person: null, toSchoolName: 'School B' };
    posts.users = { ok: true, userId: 'u1' };
    open('users/new');
    await fill();
    await userEvent.click(screen.getByTestId('user-save'));
    expect(await screen.findByText('User added')).toBeInTheDocument();
    expect(sent('users')).toEqual([{ role: 'teacher', phone: '03001110001', name: 'Sara Testwala', schoolIds: ['s-b'], levels: ['PRIMARY'] }]);
  });

  it('a number on record is shown first, and only moved on a yes', async () => {
    posts['users/check'] = { ok: true, outcome: 'move', needsName: false, toSchoolName: 'School B', person: { id: 'u1', name: 'Sara Testwala', role: 'principal', schoolName: 'School A' } };
    posts.users = { ok: true, userId: 'u1' };
    open('users/new');
    await fill();
    await userEvent.click(screen.getByTestId('user-save'));
    const sheet = await screen.findByRole('dialog');
    expect(sheet).toHaveTextContent('Sara Testwala is already on record: Principal, School A.');
    expect(sheet).toHaveTextContent('They will become: Teacher, School B.');
    expect(sent('users')).toEqual([]);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Yes, move them' }));
    await waitFor(() => expect(sent('users')).toHaveLength(1));
  });

  it('edit sends only what changed; a refusal keeps what was typed', async () => {
    posts['users/u1/edit'] = { ok: false, reason: 'cooldown', hoursRemaining: 5 };
    open('users/u1');
    const name = await screen.findByLabelText('Full name');
    expect(screen.getByTestId('user-save')).toBeDisabled();
    await userEvent.clear(name);
    await userEvent.type(name, 'Sara New');
    await userEvent.click(screen.getByRole('button', { name: 'High' }));
    await userEvent.click(screen.getByTestId('user-save'));
    expect(await screen.findByRole('alert')).toHaveTextContent('5 hours');
    expect(sent('users/u1/edit')).toEqual([{ changes: { name: 'Sara New', levels: ['PRIMARY', 'HIGH'] } }]);
    expect(screen.getByLabelText('Full name')).toHaveValue('Sara New');
  });

  it('coach to teacher: the schools are asked again, and it warns before saving', async () => {
    open('users/u2');
    await userEvent.click(await screen.findByRole('radio', { name: 'Teacher' }));
    await pickSchool('School A');
    await userEvent.click(screen.getByRole('button', { name: 'Middle' }));
    await userEvent.click(screen.getByTestId('user-save'));
    const sheet = await screen.findByRole('dialog');
    expect(sheet).toHaveTextContent('They leave all their coach schools');
    expect(sent('users/u2/edit')).toEqual([]);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Yes, change role' }));
    await waitFor(() => expect(sent('users/u2/edit')).toEqual([{ changes: { role: 'teacher', schoolIds: ['s-a'], levels: ['MIDDLE'] } }]));
  });

  it('remove asks first', async () => {
    open('users/u1');
    await userEvent.click(await screen.findByRole('button', { name: 'Remove from school' }));
    expect(sent('users/u1/remove')).toEqual([]);
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yes, remove' }));
    expect(await screen.findByText('Removed from school')).toBeInTheDocument();
    expect(sent('users/u1/remove')).toHaveLength(1);
  });
});

describe('schools', () => {
  it('a similar school is shown before a second one is made', async () => {
    http.post.mockResolvedValueOnce({ data: { ok: false, reason: 'similar', schoolName: 'School A' } }).mockResolvedValueOnce({ data: { ok: true, schoolId: 's-b' } });
    open('schools/new');
    await userEvent.type(await screen.findByLabelText('School name'), 'School Aa');
    await userEvent.click(screen.getByRole('button', { name: /Sector or district/ }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Tarnol/ }));
    await userEvent.click(screen.getByTestId('school-save'));
    await userEvent.click(await screen.findByRole('button', { name: 'Yes, add it' }));
    expect(await screen.findByText('School added')).toBeInTheDocument();
    expect(sent('schools').map((b) => (b as { confirmSimilar: boolean }).confirmSimilar)).toEqual([false, true]);
  });

  it('a school with people is not deactivated, and says who is there', async () => {
    posts['schools/s-a/active'] = { ok: false, reason: 'has_people', people: 3, coaches: 1 };
    open('schools/s-a');
    await userEvent.click(await screen.findByRole('button', { name: 'Deactivate school' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yes, deactivate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('3 teachers and principals, 1 coaches');
  });

  it('the EMIS can be typed only while there is none and no coach', async () => {
    open('schools/s-a');
    await screen.findByLabelText('School name');
    expect(screen.queryByTestId('school-emis')).toBeNull();
  });
});

it('log out is always there', async () => {
  open('schools');
  await userEvent.click(await screen.findByRole('button', { name: 'Log out' }));
  expect(logout).toHaveBeenCalled();
});
