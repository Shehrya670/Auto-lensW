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
import CarsPage from './components/CarsPage';
import CarDetail from './components/CarDetail';
import VariantDetail from './components/VariantDetail';
import SellCar from './components/SellCar';
import MyListings from './components/MyListings';
import Profile from './components/Profile';
import Favorites from './components/Favorites';
import ProtectedRoute from './components/ProtectedRoute';
import NotFound from './components/NotFound';
import SavedCars from './components/buyer/SavedCars';
import BuyerAlerts from './components/buyer/BuyerAlerts';
import Enquiries from './components/buyer/Enquiries';
import BuyerProfile from './components/buyer/BuyerProfile';
import { DealerGate } from './context/DealerContext';
import DealerDashboard from './components/dealer/DealerDashboard';
import DealerInventory from './components/dealer/DealerInventory';
import DealerOffers from './components/dealer/DealerOffers';
import DealerLeads from './components/dealer/DealerLeads';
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

/** /dashboard sends dealers and admins to their portals; normal users go straight to the Marketplace (/cars). */
function DashboardRedirect() {
  const { user } = useAuth();
  const home = user?.user_type === 'dealer' ? '/dealer/dashboard'
    : user?.user_type === 'admin' ? '/admin/dashboard' : '/cars';
  return <Navigate to={home} replace />;
}

const buyerOnly = (page) => <ProtectedRoute roles={BUYER_ROLES}>{page}</ProtectedRoute>;
const dealerOnly = (page) => <ProtectedRoute roles={['dealer']}><DealerGate>{page}</DealerGate></ProtectedRoute>;
const adminOnly = (page) => <ProtectedRoute roles={['admin']} loginPath="/admin/login">{page}</ProtectedRoute>;
const marketOnly = (page) => <ProtectedRoute>{page}</ProtectedRoute>;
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
          <Route path="/car/:slug"         element={<ShowroomPlayer />} />
          <Route path="/embed/car/:slug"   element={<ShowroomPlayer embedMode />} />
          <Route path="/3d-marketplace"    element={marketOnly(<ShowroomMarketplacePage />)} />
          <Route path="/verify-chassis"    element={<ChassisLookupPage />} />
          <Route path="/cars"              element={marketOnly(<CarsPage />)} />
          <Route path="/cars/:slug"        element={marketOnly(<VariantDetail />)} />
          <Route path="/listings/:id"      element={marketOnly(<CarDetail />)} />
          <Route path="/dashboard"         element={<ProtectedRoute><DashboardRedirect /></ProtectedRoute>} />
          <Route path="/buyer"             element={<Navigate to="/cars" replace />} />
          <Route path="/buyer/dashboard"   element={<Navigate to="/cars" replace />} />
          <Route path="/buyer/saved-cars"  element={buyerOnly(<SavedCars />)} />
          <Route path="/buyer/alerts"      element={buyerOnly(<BuyerAlerts />)} />
          <Route path="/buyer/enquiries"   element={buyerOnly(<Enquiries />)} />
          <Route path="/buyer/profile"     element={buyerOnly(<BuyerProfile />)} />
          <Route path="/dealer"            element={<Navigate to="/dealer/dashboard" replace />} />
          <Route path="/dealer/onboarding" element={<Navigate to="/dealer/dashboard" replace />} />
          <Route path="/dealer/dashboard"  element={dealerOnly(<DealerDashboard />)} />
          <Route path="/dealer/inventory"  element={dealerOnly(<DealerInventory />)} />
          <Route path="/dealer/offers"     element={dealerOnly(<DealerOffers />)} />
          <Route path="/dealer/leads"      element={dealerOnly(<DealerLeads />)} />
          <Route path="/dealer/analytics"  element={dealerOnly(<DealerAnalytics />)} />
          <Route path="/dealer/team"       element={dealerOnly(<DealerTeamAndBranding />)} />
          <Route path="/dealer/profile"    element={dealerOnly(<DealerProfile />)} />
          <Route path="/dealer/:slug"      element={<PublicDealerStorefront />} />
          <Route path="/admin"             element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="/admin/dashboard"   element={adminOnly(<AdminConsole section="dashboard" />)} />
          <Route path="/admin/dealers"     element={adminOnly(<AdminConsole section="dealers" />)} />
          <Route path="/admin/moderation"  element={adminOnly(<AdminConsole section="moderation" />)} />
          <Route path="/admin/taxonomy"    element={adminOnly(<AdminConsole section="taxonomy" />)} />
          <Route path="/admin/users"       element={adminOnly(<AdminConsole section="users" />)} />
          <Route path="/admin/audit"       element={adminOnly(<AdminConsole section="audit" />)} />
          <Route path="/sell"              element={consumerOrDealerOnly(<SellCar />)} />
          <Route path="/capture"           element={consumerOrDealerOnly(<CaptureWizard />)} />
          <Route path="/my-listings"       element={consumerOrDealerOnly(<MyListings />)} />
          <Route path="/profile"           element={consumerOrDealerOnly(<Profile />)} />
          <Route path="/favorites"         element={consumerOrDealerOnly(<Favorites />)} />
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
