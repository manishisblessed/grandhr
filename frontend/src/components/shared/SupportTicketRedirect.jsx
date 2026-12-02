import React from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

/**
 * Support notifications link to /hr/support/<id> (staff) or
 * /employee/support/<id> (employees). Both land on the Support page of a shell
 * the reader can open, with the ticket in ?ticket=<id>. The shells re-mount
 * the page when the path changes, so picking another ticket there only
 * changes the query.
 *
 * Notifications sent before employees had a Support page link them to
 * /hr/support/<id>; they land on the employee page too.
 */
export function SupportTicketRedirect() {
  const { ticketId } = useParams();
  const { pathname } = useLocation();
  const { role } = useAuth();
  // Employees have only the employee shell; super admins only the admin one.
  const employeeShell =
    role === 'EMPLOYEE' || (pathname.startsWith('/employee/') && role !== 'SUPER_ADMIN');
  const base = employeeShell ? '/employee/support' : '/hr/support';
  const search = ticketId ? `?ticket=${encodeURIComponent(ticketId)}` : '';
  return <Navigate to={`${base}${search}`} replace />;
}

export default SupportTicketRedirect;
