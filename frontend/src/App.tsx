import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";
import { ErpLayout } from "./components/layout/ErpLayout";
import { LoginPage } from "./pages/LoginPage";
import { OverviewPage } from "./pages/OverviewPage";
import { EnquiriesPage } from "./pages/EnquiriesPage";
import { StudentsPage } from "./pages/StudentsPage";
import { StudentDetailPage } from "./pages/StudentDetailPage";
import { CoursesPage } from "./pages/CoursesPage";
import { SchedulingPage } from "./pages/SchedulingPage";
import { ProgressPage } from "./pages/ProgressPage";
import { AssessmentsPage } from "./pages/AssessmentsPage";
import { InstructorsPage } from "./pages/InstructorsPage";
import { FleetPage } from "./pages/FleetPage";
import { LicensingPage } from "./pages/LicensingPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { FinancePage } from "./pages/FinancePage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { SettingsPage } from "./pages/SettingsPage";
import type { UserRole } from "./types/api";

function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F7] text-sm text-[#6E6C68]">
        Loading FirstGear...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              element={
                <ProtectedRoute>
                  <ErpLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/" element={<OverviewPage />} />
              <Route
                path="/enquiries"
                element={
                  <ProtectedRoute allowedRoles={["admin", "receptionist"]}>
                    <EnquiriesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/students"
                element={
                  <ProtectedRoute
                    allowedRoles={["admin", "receptionist", "instructor"]}
                  >
                    <StudentsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/students/:studentId" element={<StudentDetailPage />} />
              <Route
                path="/courses"
                element={
                  <ProtectedRoute
                    allowedRoles={["admin", "receptionist", "student", "parent"]}
                  >
                    <CoursesPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/scheduling" element={<SchedulingPage />} />
              <Route
                path="/progress"
                element={
                  <ProtectedRoute
                    allowedRoles={[
                      "admin",
                      "receptionist",
                      "instructor",
                      "student",
                      "parent",
                    ]}
                  >
                    <ProgressPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/assessments"
                element={
                  <ProtectedRoute
                    allowedRoles={["admin", "receptionist", "instructor", "student"]}
                  >
                    <AssessmentsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/instructors"
                element={
                  <ProtectedRoute allowedRoles={["admin", "receptionist"]}>
                    <InstructorsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/fleet"
                element={
                  <ProtectedRoute
                    allowedRoles={["admin", "receptionist", "instructor"]}
                  >
                    <FleetPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/licensing"
                element={
                  <ProtectedRoute
                    allowedRoles={["admin", "receptionist", "student", "parent"]}
                  >
                    <LicensingPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/documents" element={<DocumentsPage />} />
              <Route path="/finance" element={<FinancePage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

export default App;
