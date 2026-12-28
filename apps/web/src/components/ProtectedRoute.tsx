import type { Role } from '@ann/shared';
import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function homePathForRole(role: Role): string {
  return role === 'admin' ? '/admin' : '/app/seat';
}

interface ProtectedRouteProps {
  allowedRoles: readonly Role[];
  children: ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { status, user } = useAuth();

  if (status === 'loading') {
    return (
      <main className="min-h-screen bg-surface-container flex items-center justify-center px-6">
        <p className="text-sm font-medium text-on-surface-variant" role="status">
          Checking your session...
        </p>
      </main>
    );
  }

  if (status === 'unauthenticated' || !user) {
    return <Navigate to="/login" replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    return <Navigate to={homePathForRole(user.role)} replace />;
  }

  return <>{children}</>;
}
