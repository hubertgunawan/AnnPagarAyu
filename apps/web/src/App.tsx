import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import { FieldEventProvider } from './context/FieldEventContext';
import { AdminAssetsPage } from './pages/admin/AdminAssetsPage';
import { AdminAssignmentsPage } from './pages/admin/AdminAssignmentsPage';
import { AdminCmsPage } from './pages/admin/AdminCmsPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminEventsPage } from './pages/admin/AdminEventsPage';
import { AdminGuestsPage } from './pages/admin/AdminGuestsPage';
import { AdminLayoutEditorPage } from './pages/admin/AdminLayoutEditorPage';
import { AdminPaymentsPage } from './pages/admin/AdminPaymentsPage';
import { AdminPurchasesPage } from './pages/admin/AdminPurchasesPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminRestaurantsPage } from './pages/admin/AdminRestaurantsPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { FieldAssignSeatPage } from './pages/field/FieldAssignSeatPage';
import { FieldAttendancePage } from './pages/field/FieldAttendancePage';
import { FieldBookEventPage } from './pages/field/FieldBookEventPage';
import { FieldMapViewPage } from './pages/field/FieldMapViewPage';
import { FieldUpcomingEventsPage } from './pages/field/FieldUpcomingEventsPage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { PublicGuestBookPage } from './pages/PublicGuestBookPage';

function FieldRoutesWrapper() {
  return (
    <ProtectedRoute allowedRoles={['admin', 'leader', 'bridesmaid']}>
      <FieldEventProvider>
        <Outlet />
      </FieldEventProvider>
    </ProtectedRoute>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/share/guest-book/:token" element={<PublicGuestBookPage />} />
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminDashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/events"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminEventsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/restaurants"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminRestaurantsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/guests"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminGuestsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/payments"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminPaymentsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/purchases"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminPurchasesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/assets"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminAssetsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/users"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminUsersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/assignments"
            element={
              <ProtectedRoute allowedRoles={['admin', 'leader']}>
                <AdminAssignmentsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/layouts"
            element={
              <ProtectedRoute allowedRoles={['admin', 'leader']}>
                <AdminLayoutEditorPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/cms"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminCmsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/reports"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <AdminReportsPage />
              </ProtectedRoute>
            }
          />
          <Route path="/app" element={<FieldRoutesWrapper />}>
            <Route index element={<Navigate to="/app/seat" replace />} />
            <Route path="seat" element={<FieldAssignSeatPage />} />
            <Route path="map" element={<FieldMapViewPage />} />
            <Route path="attendance" element={<FieldAttendancePage />} />
            <Route path="upcoming" element={<FieldUpcomingEventsPage />} />
            <Route path="book" element={<FieldBookEventPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
