import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from '../Toast';
import { SavedCarsProvider } from '../../context/SavedCarsContext';
import SaveCarButton from '../SaveCarButton';
import ProtectedRoute from '../ProtectedRoute';
import Enquiries from '../buyer/Enquiries';
import BuyerProfile from '../buyer/BuyerProfile';

let mockUser = null;
const mockUpdateProfile = { fn: () => Promise.resolve({ success: true }) };
jest.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: mockUser, loading: false, updateProfile: (p) => mockUpdateProfile.fn(p) }),
}));

const mockCalls = [];
const mockResponses = {};
jest.mock('../../api', () => {
    const respond = (method, url, body) => {
        mockCalls.push([method, url, body]);
        const r = mockResponses[`${method} ${url}`];
        if (typeof r === 'function') return r(body);
        return r ? Promise.resolve({ data: r }) : Promise.resolve({ data: {} });
    };
    return {
        __esModule: true,
        default: {
            get: (url) => respond('GET', url),
            post: (url, body) => respond('POST', url, body),
            delete: (url) => respond('DELETE', url),
            patch: (url, body) => respond('PATCH', url, body),
        },
    };
});

function Probe() { const l = useLocation(); return <div data-testid="loc">{l.pathname + l.search}</div>; }
const renderWith = (ui, path = '/') => render(
    <MemoryRouter initialEntries={[path]}>
        <SavedCarsProvider>
            <ToastProvider>
                <Routes>
                    <Route path="*" element={ui} />
                    <Route path="/login" element={<div>Login page</div>} />
                    <Route path="/dealer/dashboard" element={<div>Dealer dashboard</div>} />
                    <Route path="/dashboard" element={<div>Dashboard redirect</div>} />
                </Routes>
                <Probe />
            </ToastProvider>
        </SavedCarsProvider>
    </MemoryRouter>,
);

const enquiry = (id, status, extra = {}) => ({
    id, status, enquiry_type: 'quotation', message: 'Final price?', created_at: '2026-11-20T00:00:00Z',
    responded_at: status === 'new' ? null : '2026-11-21T00:00:00Z',
    dealer_response: status === 'new' ? null : 'DEMO reply: available now.',
    dealer: { name: `Dealer ${id} (Demo)`, is_demo: true },
    car: { slug: `car-${id}`, brand: 'Toyota', model: 'Corolla', variant_name: 'Altis', model_year: 2025 },
    quotation: null, ...extra,
});

beforeEach(() => {
    mockCalls.length = 0;
    Object.keys(mockResponses).forEach((k) => delete mockResponses[k]);
    mockUser = null;
    mockUpdateProfile.fn = () => Promise.resolve({ success: true });
});

describe('SaveCarButton', () => {
    test('logged-out users are sent to login and back', async () => {
        renderWith(<SaveCarButton carId={3} carName="Corolla Altis" />, '/cars/x');
        fireEvent.click(screen.getByRole('button', { name: 'Save Corolla Altis' }));
        expect(await screen.findByText('Login page')).toBeInTheDocument();
        expect(screen.getByTestId('loc')).toHaveTextContent('redirect=%2Fcars%2Fx');
    });

    test('dealer accounts get an explanation instead of an API call', async () => {
        mockUser = { id: 1, user_type: 'dealer' };
        renderWith(<SaveCarButton carId={3} carName="Corolla Altis" />);
        fireEvent.click(screen.getByRole('button', { name: 'Save Corolla Altis' }));
        expect(await screen.findByText(/available for buyer accounts/)).toBeInTheDocument();
        expect(mockCalls.some(([m]) => m === 'POST')).toBe(false);
    });

    test('buyers can save and unsave; the button reflects the shared state', async () => {
        mockUser = { id: 7, user_type: 'buyer' };
        mockResponses['GET /saved-cars/ids'] = { ids: [] };
        renderWith(<SaveCarButton carId={3} carName="Corolla Altis" />);
        await waitFor(() => expect(mockCalls.some(([, u]) => u === '/saved-cars/ids')).toBe(true));
        fireEvent.click(screen.getByRole('button', { name: 'Save Corolla Altis' }));
        const btn = await screen.findByRole('button', { name: 'Remove Corolla Altis from saved cars' });
        expect(btn).toHaveAttribute('aria-pressed', 'true');
        expect(mockCalls).toContainEqual(['POST', '/saved-cars/3', undefined]);
        await waitFor(() => expect(btn).not.toBeDisabled()); // optimistic flip; re-enabled once the request settles
        fireEvent.click(btn);
        await screen.findByRole('button', { name: 'Save Corolla Altis' });
        expect(mockCalls).toContainEqual(['DELETE', '/saved-cars/3', undefined]);
    });

    test('a failed save is rolled back and reported', async () => {
        mockUser = { id: 7, user_type: 'buyer' };
        mockResponses['GET /saved-cars/ids'] = { ids: [] };
        mockResponses['POST /saved-cars/3'] = () => Promise.reject({ response: { data: { error: 'You can save up to 50 cars.' } } });
        renderWith(<SaveCarButton carId={3} carName="Corolla Altis" />);
        await waitFor(() => expect(mockCalls.length).toBeGreaterThan(0));
        fireEvent.click(screen.getByRole('button', { name: 'Save Corolla Altis' }));
        expect(await screen.findByText('You can save up to 50 cars.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save Corolla Altis' })).toHaveAttribute('aria-pressed', 'false');
    });
});

describe('ProtectedRoute roles', () => {
    test('a dealer opening a buyer page is redirected directly to /dealer/dashboard', () => {
        mockUser = { id: 1, user_type: 'dealer' };
        renderWith(<ProtectedRoute roles={['buyer', 'seller']}><div>Buyer page</div></ProtectedRoute>, '/buyer/enquiries');
        expect(screen.getByText('Dealer dashboard')).toBeInTheDocument();
    });
});

describe('Enquiries page', () => {
    beforeEach(() => {
        mockUser = { id: 7, user_type: 'buyer', name: 'Ali Raza' };
        mockResponses['GET /enquiries/mine'] = {
            enquiries: [
                enquiry(1, 'new'),
                enquiry(2, 'quoted', { quotation: { number: 'DEMO-Q-0001', total_cost: 6990000, valid_until: '2027-01-01', is_expired: false, breakdown: { vehicle_price: 6990000 }, terms: 'DEMO terms' } }),
                enquiry(3, 'cancelled'),
            ],
        };
    });

    test('tabs filter by status and show counts; dealer replies and quotations are shown', async () => {
        renderWith(<Enquiries />, '/buyer/enquiries');
        expect(await screen.findAllByRole('article')).toHaveLength(3);
        fireEvent.click(screen.getByRole('tab', { name: /Open/ }));
        expect(screen.getAllByRole('article')).toHaveLength(2);
        fireEvent.click(screen.getByRole('tab', { name: /Quotations/ }));
        const [card] = screen.getAllByRole('article');
        expect(within(card).getByText(/DEMO-Q-0001/)).toBeInTheDocument();
        expect(within(card).getByText('DEMO reply: available now.')).toBeInTheDocument();
        fireEvent.click(within(card).getByRole('button', { name: 'View details' }));
        expect(within(card).getByText('DEMO terms')).toBeInTheDocument();
    });

    test('withdrawing asks for confirmation, then updates the status', async () => {
        mockResponses['PATCH /enquiries/1/cancel'] = { enquiry: { id: 1, status: 'cancelled', cancelled_at: 'now' } };
        renderWith(<Enquiries />, '/buyer/enquiries');
        const first = (await screen.findAllByRole('article'))[0];
        fireEvent.click(within(first).getByRole('button', { name: 'Withdraw enquiry' }));
        const dialog = screen.getByRole('alertdialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
        expect(await screen.findByText(/Enquiry withdrawn/)).toBeInTheDocument();
        expect(within(screen.getAllByRole('article')[0]).getByText('Withdrawn')).toBeInTheDocument();
        expect(within(screen.getAllByRole('article')[0]).queryByRole('button', { name: 'Withdraw enquiry' })).not.toBeInTheDocument();
    });
});

describe('BuyerProfile', () => {
    beforeEach(() => {
        mockUser = { id: 7, user_type: 'buyer', name: 'Ali Raza', email: 'ali@example.com', phone: '', city: null, budget_max: null, preferred_brands: [] };
        mockResponses['GET /catalog/brands'] = { brands: [{ name: 'Toyota', slug: 'toyota' }, { name: 'Honda', slug: 'honda' }] };
        mockResponses['GET /catalog/cities'] = { cities: [{ city: 'Islamabad' }, { city: 'Rawalpindi' }] };
    });

    test('validates before saving', async () => {
        let sent = null;
        mockUpdateProfile.fn = (p) => { sent = p; return Promise.resolve({ success: true }); };
        renderWith(<BuyerProfile />);
        fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'A' } });
        fireEvent.change(screen.getByLabelText('Phone'), { target: { value: 'abc' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
        expect(await screen.findByText(/at least 2 characters/)).toBeInTheDocument();
        expect(screen.getByText(/valid phone number/)).toBeInTheDocument();
        expect(sent).toBeNull();
    });

    test('saves city, budget and brand preferences', async () => {
        let sent = null;
        mockUpdateProfile.fn = (p) => { sent = p; return Promise.resolve({ success: true }); };
        renderWith(<BuyerProfile />);
        await screen.findByRole('button', { name: 'Toyota' });
        fireEvent.change(screen.getByLabelText('Preferred city'), { target: { value: 'Rawalpindi' } });
        fireEvent.change(screen.getByLabelText('Maximum budget (PKR)'), { target: { value: '6,000,000' } });
        expect(screen.getByText('≈ 60 lakh')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Toyota' }));
        fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
        expect(await screen.findByText('Profile saved')).toBeInTheDocument();
        expect(sent).toEqual({ name: 'Ali Raza', phone: undefined, city: 'Rawalpindi', budget_max: 6000000, preferred_brands: ['toyota'] });
    });
});
