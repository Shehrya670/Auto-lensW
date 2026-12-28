import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import ScrollManager from './components/ScrollManager';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SavedCarsProvider, BUYER_ROLES } from './context/SavedCarsContext';
import { ToastProvider } from './components/Toast';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import LandingPage from './components/LandingPage';
import Signup from './components/Signup';
import Login from './components/Login';
import ForgotPassword from './components/ForgotPassword';
import ResetPassword from './components/ResetPassword';
import MyListings from './components/MyListings';
import Profile from './components/Profile';
import ProtectedRoute from './components/ProtectedRoute';
import NotFound from './components/NotFound';
import SavedVehiclesPage from './components/buyer/SavedVehiclesPage';
import BuyerAlerts from './components/buyer/BuyerAlerts';
import BuyerDealsAndChat from './components/buyer/BuyerDealsAndChat';
import BuyerProfile from './components/buyer/BuyerProfile';
import ValuationPage from './components/valuation/ValuationPage';
import { DealerGate } from './context/DealerContext';
import DealerDashboard from './components/dealer/DealerDashboard';
import DealerAnalytics from './components/dealer/DealerAnalytics';
import DealerTeamAndBranding from './components/dealer/DealerTeamAndBranding';
import DealerProfile from './components/dealer/DealerProfile';
import PublicDealerStorefront from './components/dealer/PublicDealerStorefront';
import AdminConsole from './components/admin/AdminConsole';
import AdminLogin from './components/admin/AdminLogin';
import ShowroomPlayer from './components/showroom/ShowroomPlayer';
import ShowroomMarketplacePage from './components/showroom/ShowroomMarketplacePage';
import CaptureWizard from './components/capture/CaptureWizard';
import ChassisLookupPage from './components/verify/ChassisLookupPage';
import './App.css';

/** /dashboard sends dealers and admins to their portals; normal users go straight to /cars. */
function DashboardRedirect() {
  const { user } = useAuth();
  const home = user?.user_type === 'dealer' ? '/dealer/dashboard'
    : user?.user_type === 'admin' ? '/admin/dashboard' : '/cars';
  return <Navigate to={home} replace />;
}

const buyerOnly = (page) => <ProtectedRoute roles={BUYER_ROLES}>{page}</ProtectedRoute>;
const dealerOnly = (page) => <ProtectedRoute roles={['dealer']}><DealerGate>{page}</DealerGate></ProtectedRoute>;
const adminOnly = (page) => <ProtectedRoute roles={['admin']} loginPath="/admin/login">{page}</ProtectedRoute>;
const authOnly = (page) => <ProtectedRoute>{page}</ProtectedRoute>;
const consumerOrDealerOnly = (page) => <ProtectedRoute roles={['buyer', 'seller', 'dealer']}>{page}</ProtectedRoute>;

function AppShell() {
  const location = useLocation();
  const isEmbed = location.pathname.startsWith('/embed/');
  const isAdminArea = location.pathname.startsWith('/admin');
  const hideConsumerChrome = isEmbed || isAdminArea;
  return (
    <div className="App">
      {!hideConsumerChrome && <Navbar />}
      <main style={{ flex: 1 }}>
        <Routes>
          <Route path="/"                  element={<LandingPage />} />
          <Route path="/signup"            element={<Signup />} />
          <Route path="/login"             element={<Login />} />
          <Route path="/admin/login"       element={<AdminLogin />} />
          <Route path="/forgot-password"   element={<ForgotPassword />} />
          <Route path="/reset-password"    element={<ResetPassword />} />
          <Route path="/verify-chassis"    element={<ChassisLookupPage />} />

          {/* Authenticated 3D Marketplace, Showrooms & Utilities */}
          <Route path="/cars"              element={authOnly(<ShowroomMarketplacePage />)} />
          <Route path="/3d-marketplace"    element={<Navigate to="/cars" replace />} />
          <Route path="/car/:slug"         element={authOnly(<ShowroomPlayer />)} />
          <Route path="/embed/car/:slug"   element={authOnly(<ShowroomPlayer embedMode />)} />
          <Route path="/valuation"         element={authOnly(<ValuationPage />)} />
          <Route path="/dealer/:slug"      element={authOnly(<PublicDealerStorefront />)} />

          <Route path="/dashboard"         element={<ProtectedRoute><DashboardRedirect /></ProtectedRoute>} />
          <Route path="/buyer"             element={<Navigate to="/cars" replace />} />
          <Route path="/buyer/dashboard"   element={<Navigate to="/cars" replace />} />
          <Route path="/buyer/saved-cars"  element={buyerOnly(<SavedVehiclesPage />)} />
          <Route path="/buyer/alerts"      element={buyerOnly(<BuyerAlerts />)} />
          <Route path="/buyer/messages"    element={buyerOnly(<BuyerDealsAndChat initialTab="messages" />)} />
          <Route path="/buyer/deals"       element={buyerOnly(<BuyerDealsAndChat initialTab="offers" />)} />
          <Route path="/buyer/profile"     element={buyerOnly(<BuyerProfile />)} />

          <Route path="/dealer"            element={<Navigate to="/dealer/dashboard" replace />} />
          <Route path="/dealer/onboarding" element={<Navigate to="/dealer/dashboard" replace />} />
          <Route path="/dealer/dashboard"  element={dealerOnly(<DealerDashboard />)} />
          <Route path="/dealer/messages"   element={dealerOnly(<BuyerDealsAndChat initialTab="messages" />)} />
          <Route path="/dealer/analytics"  element={dealerOnly(<DealerAnalytics />)} />
          <Route path="/dealer/team"       element={dealerOnly(<DealerTeamAndBranding />)} />
          <Route path="/dealer/profile"    element={dealerOnly(<DealerProfile />)} />

          <Route path="/admin"             element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="/admin/dashboard"   element={adminOnly(<AdminConsole section="dashboard" />)} />
          <Route path="/admin/dealers"     element={adminOnly(<AdminConsole section="dealers" />)} />
          <Route path="/admin/moderation"  element={adminOnly(<AdminConsole section="moderation" />)} />
          <Route path="/admin/taxonomy"    element={adminOnly(<AdminConsole section="taxonomy" />)} />
          <Route path="/admin/users"       element={adminOnly(<AdminConsole section="users" />)} />
          <Route path="/admin/audit"       element={adminOnly(<AdminConsole section="audit" />)} />

          <Route path="/capture"           element={consumerOrDealerOnly(<CaptureWizard />)} />
          <Route path="/my-listings"       element={consumerOrDealerOnly(<MyListings />)} />
          <Route path="/profile"           element={consumerOrDealerOnly(<Profile />)} />
          <Route path="*"                  element={<NotFound />} />
        </Routes>
      </main>
      {!hideConsumerChrome && <Footer />}
    </div>
  );
}

function App() {
  return (
    <Router>
      <ScrollManager />
      <AuthProvider>
        <SavedCarsProvider>
          <ToastProvider>
            <AppShell />
          </ToastProvider>
        </SavedCarsProvider>
      </AuthProvider>
    </Router>
  );
}

export default App;
