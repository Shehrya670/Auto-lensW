import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import ScrollManager from './components/ScrollManager';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SavedCarsProvider, BUYER_ROLES } from './context/SavedCarsContext';
import { ToastProvider } from './components/Toast';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import LandingPage from './components/LandingPage';
import Signup from './components/Signup';
import Login from './components/Login';
import CarsPage from './components/CarsPage';
import CarDetail from './components/CarDetail';
import VariantDetail from './components/VariantDetail';
import SellCar from './components/SellCar';
import MyListings from './components/MyListings';
import Profile from './components/Profile';
import Favorites from './components/Favorites';
import ProtectedRoute from './components/ProtectedRoute';
import NotFound from './components/NotFound';
import BuyerDashboard from './components/buyer/BuyerDashboard';
import SavedCars from './components/buyer/SavedCars';
import Enquiries from './components/buyer/Enquiries';
import BuyerProfile from './components/buyer/BuyerProfile';
import { DealerGate } from './context/DealerContext';
import DealerDashboard from './components/dealer/DealerDashboard';
import DealerInventory from './components/dealer/DealerInventory';
import DealerOffers from './components/dealer/DealerOffers';
import DealerLeads from './components/dealer/DealerLeads';
import DealerAnalytics from './components/dealer/DealerAnalytics';
import DealerProfile from './components/dealer/DealerProfile';
import './App.css';

/** /dashboard sends each role to its home. The admin console arrives in Phase 7. */
function DashboardRedirect() {
  const { user } = useAuth();
  const home = BUYER_ROLES.includes(user?.user_type) ? '/buyer/dashboard'
    : user?.user_type === 'dealer' ? '/dealer/dashboard' : '/profile';
  return <Navigate to={home} replace />;
}

const buyerOnly = (page) => <ProtectedRoute roles={BUYER_ROLES}>{page}</ProtectedRoute>;
const dealerOnly = (page) => <ProtectedRoute roles={['dealer']}><DealerGate>{page}</DealerGate></ProtectedRoute>;

function App() {
  return (
    <Router>
      <ScrollManager />
      <AuthProvider>
        <SavedCarsProvider>
          <ToastProvider>
            <div className="App">
              <Navbar />
              <main style={{ flex: 1 }}>
                <Routes>
                  <Route path="/"                  element={<LandingPage />} />
                  <Route path="/signup"            element={<Signup />} />
                  <Route path="/login"             element={<Login />} />
                  <Route path="/cars"              element={<CarsPage />} />
                  <Route path="/cars/:slug"        element={<VariantDetail />} />
                  <Route path="/listings/:id"      element={<CarDetail />} />
                  <Route path="/dashboard"         element={<ProtectedRoute><DashboardRedirect /></ProtectedRoute>} />
                  <Route path="/buyer"             element={<Navigate to="/buyer/dashboard" replace />} />
                  <Route path="/buyer/dashboard"   element={buyerOnly(<BuyerDashboard />)} />
                  <Route path="/buyer/saved-cars"  element={buyerOnly(<SavedCars />)} />
                  <Route path="/buyer/enquiries"   element={buyerOnly(<Enquiries />)} />
                  <Route path="/buyer/profile"     element={buyerOnly(<BuyerProfile />)} />
                  <Route path="/dealer"            element={<Navigate to="/dealer/dashboard" replace />} />
                  <Route path="/dealer/onboarding" element={<Navigate to="/dealer/dashboard" replace />} />
                  <Route path="/dealer/dashboard"  element={dealerOnly(<DealerDashboard />)} />
                  <Route path="/dealer/inventory"  element={dealerOnly(<DealerInventory />)} />
                  <Route path="/dealer/offers"     element={dealerOnly(<DealerOffers />)} />
                  <Route path="/dealer/leads"      element={dealerOnly(<DealerLeads />)} />
                  <Route path="/dealer/analytics"  element={dealerOnly(<DealerAnalytics />)} />
                  <Route path="/dealer/profile"    element={dealerOnly(<DealerProfile />)} />
                  <Route path="/sell"              element={<ProtectedRoute><SellCar /></ProtectedRoute>} />
                  <Route path="/my-listings"       element={<ProtectedRoute><MyListings /></ProtectedRoute>} />
                  <Route path="/profile"           element={<ProtectedRoute><Profile /></ProtectedRoute>} />
                  <Route path="/favorites"         element={<ProtectedRoute><Favorites /></ProtectedRoute>} />
                  <Route path="*"                  element={<NotFound />} />
                </Routes>
              </main>
              <Footer />
            </div>
          </ToastProvider>
        </SavedCarsProvider>
      </AuthProvider>
    </Router>
  );
}

export default App;
