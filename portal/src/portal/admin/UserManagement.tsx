import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminFrame } from './AdminFrame';
import { ADMIN_USERS } from './paths';
import { AddSchool, EditSchool } from './SchoolForm';
import SchoolsPage from './SchoolsPage';
import { AddUser, EditUser } from './UserForm';
import UsersPage from './UsersPage';

/** /portal/admin/*, the Admin role's whole portal. Who may be here: lib/homeRoute on the page, users.role on the server. */
export default function UserManagement() {
  return (
    <AdminFrame>
      <Routes>
        <Route path="users" element={<UsersPage />} />
        <Route path="users/new" element={<AddUser />} />
        <Route path="users/:id" element={<EditUser />} />
        <Route path="schools" element={<SchoolsPage />} />
        <Route path="schools/new" element={<AddSchool />} />
        <Route path="schools/:id" element={<EditSchool />} />
        <Route path="*" element={<Navigate to={ADMIN_USERS} replace />} />
      </Routes>
    </AdminFrame>
  );
}
