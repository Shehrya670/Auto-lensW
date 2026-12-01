import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import CarsPage from '../CarsPage';
import VariantDetail from '../VariantDetail';
import { ToastProvider } from '../Toast';

let mockUser = null;
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));

const mockCalls = [];
let mockPostResult;
const factors = (s) => ({
    cost: { score: s, effective_weight: 35, note: null }, availability: { score: 100, effective_weight: 25, note: 'in stock' },
    delivery: { score: 90, effective_weight: 20, note: '2 days' }, reliability: { score: null, effective_weight: 0, note: 'Not enough history yet' },
    flexibility: { score: 60, effective_weight: 10, note: null },
});
const offer = (id, rank, over = {}) => ({
    id, city: 'Islamabad', colour: 'White', availability_status: 'in_stock', delivery_estimate_days: 2,
    booking_amount: 500000, booking_refundable: true, payment_terms: 'Full payment', refund_policy: null,
    offer_expiry: '2027-01-01T00:00:00Z', is_sponsored: false, is_demo: true,
    dealer: { name: `Dealer ${id} (Demo)`, is_demo: true, verification_status: 'verified' },
    cost: { base_price: 6700000, discount_amount: 0, additional_charges: 20000, insurance_cost: 120000, registration_cost: 150000,
        other_costs: 0, other_costs_note: null, disclosed_total: 6990000, estimated_total: 6990000 + rank, is_complete: true, missing_fields: [] },
    score: { total: 95 - rank, rank, factors: factors(100 - rank), explanation: `Ranked #${rank} because it is good.`, missing_data: [], is_estimated: false },
    ...over,
});
const mockDetail = {
    car: {
        slug: 'toyota-corolla-x', brand: { name: 'Toyota', slug: 'toyota' }, model: { name: 'Corolla', slug: 'toyota-corolla', body_type: 'sedan' },
        variant_name: 'Altis 1.6 X CVT', model_year: 2025, engine: '1.6L', transmission: 'cvt', fuel_type: 'petrol', seating_capacity: 5,
        image_url: null, specifications: { features: ['Push start'], safety: ['ABS'] },
        price: { ex_factory: 6700000, effective_date: null, source: 'DEMO — illustrative', is_demo: true },
        offers: { count: 4, lowest_total: 6990000, best_score: 94 },
    },
    offers: [
        offer(1, 1),
        offer(2, 2, { is_sponsored: true }),
        offer(3, 3, { cost: { ...offer(3, 3).cost, registration_cost: null, is_complete: false, missing_fields: ['registration_cost'] } }),
        offer(4, 4),
    ],
    cities: ['Islamabad', 'Rawalpindi'],
    siblings: [{ slug: 'toyota-corolla-grande', variant_name: 'Altis Grande', model_year: 2025, ex_factory_price: 7600000 }],
    scoring: { engine_version: 'v1.0.0', weights_version: 'v1.0.0', calculated_at: '2026-12-01T00:00:00Z', peer_group: 'All cities' },
};

jest.mock('../../api', () => ({
    __esModule: true,
    default: {
        get: (url, opts = {}) => {
            mockCalls.push([url, opts.params]);
            if (url === '/catalog/brands') return Promise.resolve({ data: { brands: [] } }); // forces launch-brand fallback
            if (url === '/catalog/cities') return Promise.resolve({ data: { cities: [{ city: 'Islamabad' }] } });
            if (url === '/catalog/models') return Promise.resolve({ data: { models: [{ name: 'Corolla', slug: 'toyota-corolla' }] } });
            if (url === '/catalog/cars') return Promise.resolve({ data: { total: 0, total_pages: 1, cars: [] } });
            if (url.startsWith('/catalog/cars/')) return Promise.resolve({ data: mockDetail });
            return Promise.resolve({ data: {} });
        },
        post: (url, body) => { mockCalls.push([url, body]); return mockPostResult(); },
    },
}));

function LocationProbe() {
    const loc = useLocation();
    return <div data-testid="location">{loc.pathname + loc.search}</div>;
}
const renderAt = (path, element, routePath) => render(
    <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
            <Routes>
                <Route path={routePath} element={element} />
                <Route path="/login" element={<div>Login page</div>} />
            </Routes>
            <LocationProbe />
        </ToastProvider>
    </MemoryRouter>,
);

beforeEach(() => { mockCalls.length = 0; mockUser = null; mockPostResult = () => Promise.resolve({ data: { success: true } }); });

describe('CarsPage', () => {
    test('passes URL filters from the hero search to the catalogue API', async () => {
        renderAt('/cars?brand=toyota&city=Islamabad&max_price=5000000&q=altis', <CarsPage />, '/cars');
        await screen.findByText('No cars match these filters');
        const [, params] = mockCalls.find(([u]) => u === '/catalog/cars');
        expect(params).toMatchObject({ brand: 'toyota', city: 'Islamabad', max_price: '5000000', q: 'altis', sort: 'highest_score', page: 1 });
        expect(screen.getByRole('button', { name: /Remove filter Up to PKR 50 lakh/ })).toBeInTheDocument();
    });

    test('keeps the Selenium hooks: search box, make filter with > 5 options, sort select', async () => {
        const { container } = renderAt('/cars', <CarsPage />, '/cars');
        await screen.findByText('No cars match these filters');
        expect(container.querySelector(".search-box input[type='text']")).toBeInTheDocument();
        expect(container.querySelectorAll("select.filter-select[name='make'] option").length).toBeGreaterThan(5);
        expect(container.querySelector('select.sort-select')).toBeInTheDocument();
    });

    test('changing the sort updates the URL and refetches', async () => {
        const { container } = renderAt('/cars', <CarsPage />, '/cars');
        await screen.findByText('No cars match these filters');
        fireEvent.change(container.querySelector('select.sort-select'), { target: { value: 'lowest_total' } });
        await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('sort=lowest_total'));
        expect(mockCalls.filter(([u]) => u === '/catalog/cars').pop()[1].sort).toBe('lowest_total');
    });
});

describe('VariantDetail', () => {
    test('shows ranked offers, labels sponsored and demo, and never shows missing costs as zero', async () => {
        renderAt('/cars/toyota-corolla-x', <VariantDetail />, '/cars/:slug');
        expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Altis 1.6 X CVT');
        const cards = screen.getAllByRole('article');
        expect(cards[0]).toHaveAccessibleName(/rank 1/);
        expect(within(cards[1]).getByText('Sponsored')).toBeInTheDocument();
        expect(within(cards[0]).getByText('Demo dealer')).toBeInTheDocument();
        expect(within(cards[2]).getByText(/1 cost not provided/)).toBeInTheDocument();
        fireEvent.click(within(cards[2]).getByRole('button', { name: /cost breakdown/ }));
        expect(within(cards[2]).getByText('Not provided')).toBeInTheDocument();
        expect(screen.getByText(/Source: DEMO/)).toBeInTheDocument();
    });

    test('compare allows at most 3 offers and opens a side-by-side table', async () => {
        renderAt('/cars/toyota-corolla-x', <VariantDetail />, '/cars/:slug');
        await screen.findByRole('heading', { level: 1 });
        const boxes = screen.getAllByRole('checkbox', { name: 'Compare' });
        boxes.slice(0, 3).forEach((b) => fireEvent.click(b));
        expect(boxes[3]).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Compare side by side' }));
        const panel = screen.getByRole('region', { name: 'Offer comparison' });
        expect(within(panel).getAllByRole('columnheader')).toHaveLength(4); // label column + 3 offers
        expect(within(panel).getByText('Incomplete')).toBeInTheDocument();
    });

    test('requesting a quotation while logged out goes to login and returns here', async () => {
        renderAt('/cars/toyota-corolla-x', <VariantDetail />, '/cars/:slug');
        await screen.findByRole('heading', { level: 1 });
        fireEvent.click(screen.getAllByRole('button', { name: 'Request quotation' })[0]);
        expect(await screen.findByText('Login page')).toBeInTheDocument();
        expect(screen.getByTestId('location')).toHaveTextContent('/login?redirect=%2Fcars%2Ftoyota-corolla-x');
    });

    test('dealer accounts are told they cannot request quotations', async () => {
        mockUser = { id: 9, user_type: 'dealer' };
        renderAt('/cars/toyota-corolla-x', <VariantDetail />, '/cars/:slug');
        await screen.findByRole('heading', { level: 1 });
        fireEvent.click(screen.getAllByRole('button', { name: 'Request quotation' })[0]);
        expect(await screen.findByText(/Only buyer accounts/)).toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    test('a buyer can send a quotation request for the chosen offer', async () => {
        mockUser = { id: 7, user_type: 'buyer' };
        renderAt('/cars/toyota-corolla-x', <VariantDetail />, '/cars/:slug');
        await screen.findByRole('heading', { level: 1 });
        fireEvent.click(screen.getAllByRole('button', { name: 'Request quotation' })[1]);
        const dialog = screen.getByRole('dialog');
        fireEvent.change(within(dialog).getByLabelText(/Message/), { target: { value: 'Final price?' } });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
        expect(await within(dialog).findByText('Request sent')).toBeInTheDocument();
        expect(mockCalls.find(([u]) => u === '/enquiries')[1]).toEqual({ offer_id: 2, enquiry_type: 'quotation', message: 'Final price?' });
    });

    test('a duplicate request shows a clear message', async () => {
        mockUser = { id: 7, user_type: 'buyer' };
        mockPostResult = () => Promise.reject({ response: { status: 409, data: {} } });
        renderAt('/cars/toyota-corolla-x', <VariantDetail />, '/cars/:slug');
        await screen.findByRole('heading', { level: 1 });
        fireEvent.click(screen.getAllByRole('button', { name: 'Request quotation' })[0]);
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send request' }));
        expect(await screen.findByText(/already have an open request/)).toBeInTheDocument();
    });
});
