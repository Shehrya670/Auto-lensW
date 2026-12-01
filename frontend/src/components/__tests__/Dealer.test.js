import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '../Toast';
import { DealerGate } from '../../context/DealerContext';
import DealerOffers from '../dealer/DealerOffers';
import DealerLeads from '../dealer/DealerLeads';
import DealerAnalytics from '../dealer/DealerAnalytics';

const mockUser = { id: 20, user_type: 'dealer', name: 'Sara Khan', email: 'sara@example.com' };
jest.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser, loading: false }) }));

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
            get: (url) => respond('GET', url), post: (url, body) => respond('POST', url, body),
            put: (url, body) => respond('PUT', url, body), delete: (url) => respond('DELETE', url),
        },
    };
});

const DEALER = (status = 'verified') => ({ id: 5, business_name: 'Test Motors', slug: 'test-motors', city: 'Islamabad', verification_status: status, is_demo: false });
const renderPage = (page, path = '/') => render(
    <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
            <Routes><Route path="*" element={<DealerGate>{page}</DealerGate>} /></Routes>
        </ToastProvider>
    </MemoryRouter>,
);

beforeEach(() => {
    mockCalls.length = 0;
    Object.keys(mockResponses).forEach((k) => delete mockResponses[k]);
    mockResponses['GET /dealer/inventory'] = { inventory: [] };
    mockResponses['GET /catalog/brands'] = { brands: [] };
});

describe('DealerGate & onboarding', () => {
    test('a dealer without a dealership sees onboarding, and submitting registers it', async () => {
        let registered = false;
        mockResponses['GET /dealer/me'] = () => Promise.resolve({ data: { dealer: registered ? DEALER('pending') : null } });
        mockResponses['POST /dealer/onboarding'] = () => { registered = true; return Promise.resolve({ data: { dealer: DEALER('pending') } }); };
        mockResponses['GET /dealer/offers'] = { offers: [], can_publish: false, publish_block_reason: 'Awaiting verification' };
        renderPage(<DealerOffers />);

        expect(await screen.findByRole('heading', { name: 'Register your dealership' })).toBeInTheDocument();
        expect(screen.getByLabelText('Owner name')).toHaveValue('Sara Khan');
        fireEvent.click(screen.getByRole('button', { name: 'Submit for verification' }));
        expect(await screen.findByText('Enter your business name.')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText('Business name'), { target: { value: 'Test Motors' } });
        fireEvent.change(screen.getByLabelText('Business phone'), { target: { value: '+92 51 1234567' } });
        fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Islamabad' } });
        fireEvent.change(screen.getByLabelText('Showroom address'), { target: { value: 'Plot 1, I-8 Markaz' } });
        fireEvent.click(screen.getByRole('button', { name: 'Submit for verification' }));

        expect(await screen.findByRole('heading', { name: 'Offers' })).toBeInTheDocument();
        expect(screen.getByText(/Awaiting verification\./)).toBeInTheDocument();
        const sent = mockCalls.find(([m, u]) => m === 'POST' && u === '/dealer/onboarding')[2];
        expect(sent).toMatchObject({ business_name: 'Test Motors', phone: '+92511234567', email: 'sara@example.com', dealership_type: 'independent' });
    });
});

describe('DealerOffers', () => {
    const offer = {
        id: 3, variant_id: 1, variant_slug: 'toyota-corolla-x', brand_name: 'Toyota', model_name: 'Corolla', variant_name: 'Altis', model_year: 2025,
        city: 'Islamabad', status: 'draft', is_live: false, verification_status: 'unverified', base_price: 6700000, discount_amount: 0,
        additional_charges: null, insurance_cost: 120000, registration_cost: null, other_costs: 0, booking_amount: null, booking_refundable: null,
        availability_status: 'in_stock', delivery_estimate_days: 2, offer_expiry: '2027-01-01T00:00:00Z', view_count: 4, enquiry_count: 1,
        payment_terms: null, refund_policy: null, colour: null, inventory_id: null, other_costs_note: null,
    };

    test('pending dealers see why Publish is disabled', async () => {
        mockResponses['GET /dealer/me'] = { dealer: DEALER('pending') };
        mockResponses['GET /dealer/offers'] = { offers: [offer], can_publish: false, publish_block_reason: 'Your dealership is awaiting verification.' };
        renderPage(<DealerOffers />);
        const card = await screen.findByRole('article', { name: /Corolla Altis offer/ });
        const publish = within(card).getByRole('button', { name: 'Publish' });
        expect(publish).toBeDisabled();
        expect(publish).toHaveAttribute('title', 'Your dealership is awaiting verification.');
        expect(within(card).getByText('2 costs not provided')).toBeInTheDocument();
    });

    test('editing sends empty cost fields as null ("not provided") and warns about them', async () => {
        mockResponses['GET /dealer/me'] = { dealer: DEALER() };
        mockResponses['GET /dealer/offers'] = { offers: [offer], can_publish: true };
        mockResponses['PUT /dealer/offers/3'] = { offer: { ...offer } };
        renderPage(<DealerOffers />);
        fireEvent.click(within(await screen.findByRole('article', { name: /Corolla Altis offer/ })).getByRole('button', { name: 'Edit' }));
        const dialog = screen.getByRole('dialog', { name: 'Edit offer' });
        expect(within(dialog).getByText(/Not provided: Additional charges, Registration & token tax/)).toBeInTheDocument();
        fireEvent.change(within(dialog).getByLabelText('Insurance (first year)'), { target: { value: '' } });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(mockCalls.some(([m]) => m === 'PUT')).toBe(true));
        const body = mockCalls.find(([m]) => m === 'PUT')[2];
        expect(body).toMatchObject({ base_price: 6700000, discount_amount: 0, insurance_cost: null, additional_charges: null, registration_cost: null, booking_refundable: null });
    });

    test('ending an offer asks for confirmation first', async () => {
        mockResponses['GET /dealer/me'] = { dealer: DEALER() };
        mockResponses['GET /dealer/offers'] = { offers: [{ ...offer, status: 'published', is_live: true }], can_publish: true };
        mockResponses['POST /dealer/offers/3/status'] = { offer: {} };
        renderPage(<DealerOffers />);
        fireEvent.click(within(await screen.findByRole('article', { name: /Corolla Altis offer/ })).getByRole('button', { name: 'End offer' }));
        expect(mockCalls.some(([m]) => m === 'POST')).toBe(false);
        fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'End offer' }));
        await waitFor(() => expect(mockCalls).toContainEqual(['POST', '/dealer/offers/3/status', { status: 'expired' }]));
    });
});

describe('DealerLeads', () => {
    const lead = {
        id: 11, enquiry_type: 'quotation', message: 'Final price?', status: 'new', created_at: '2026-11-30T00:00:00Z',
        responded_at: null, dealer_response: null, offer: { id: 3, base_price: 6700000, status: 'published' },
        buyer: { name: 'Ali Raza', email: 'ali@example.com', phone: '+923001234567', city: 'Rawalpindi' },
        car: { slug: 'toyota-corolla-x', brand: 'Toyota', model: 'Corolla', variant_name: 'Altis', model_year: 2025 }, quotation: null,
    };

    test('shows buyer contact details and sends a reply', async () => {
        mockResponses['GET /dealer/me'] = { dealer: DEALER() };
        mockResponses['GET /dealer/leads'] = { leads: [lead] };
        mockResponses['POST /dealer/leads/11/respond'] = { lead: { ...lead, status: 'responded', dealer_response: 'Available now', responded_at: '2026-12-01T00:00:00Z' } };
        renderPage(<DealerLeads />);
        const card = await screen.findByRole('article', { name: 'Lead from Ali Raza' });
        expect(within(card).getByRole('link', { name: /ali@example.com/ })).toHaveAttribute('href', 'mailto:ali@example.com');
        fireEvent.change(within(card).getByLabelText('Reply to Ali Raza'), { target: { value: 'Available now' } });
        fireEvent.click(within(card).getByRole('button', { name: 'Send reply' }));
        expect(await within(card).findByText('Replied')).toBeInTheDocument();
        expect(mockCalls).toContainEqual(['POST', '/dealer/leads/11/respond', { message: 'Available now' }]);
    });

    test('quotation form previews the total and sends only the itemised amounts', async () => {
        mockResponses['GET /dealer/me'] = { dealer: DEALER() };
        mockResponses['GET /dealer/leads'] = { leads: [lead] };
        mockResponses['POST /dealer/leads/11/quotation'] = { lead: { ...lead, status: 'quoted' } };
        renderPage(<DealerLeads />);
        fireEvent.click(within(await screen.findByRole('article', { name: 'Lead from Ali Raza' })).getByRole('button', { name: 'Send quotation' }));
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByLabelText('Vehicle price')).toHaveValue('6700000');
        fireEvent.change(within(dialog).getByLabelText('Discount (optional)'), { target: { value: '50000' } });
        fireEvent.change(within(dialog).getByLabelText('Registration (optional)'), { target: { value: '150000' } });
        expect(within(dialog).getByText('PKR 6,800,000')).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole('button', { name: 'Send quotation' }));
        await waitFor(() => expect(mockCalls.some(([, u]) => u === '/dealer/leads/11/quotation')).toBe(true));
        const body = mockCalls.find(([, u]) => u === '/dealer/leads/11/quotation')[2];
        expect(body.breakdown).toEqual({ base_price: 6700000, discount: 50000, registration: 150000 });
        expect(body.total_cost).toBeUndefined();
    });
});

describe('DealerAnalytics', () => {
    // Eight consecutive Mondays from 5 Oct 2026 (UTC date math, so no month overflow).
    const weeks = (counts) => counts.map((n, i) => ({
        week_start: new Date(Date.UTC(2026, 9, 5 + i * 7)).toISOString().slice(0, 10), enquiries: n, responded: n,
    }));
    beforeEach(() => {
        mockResponses['GET /dealer/me'] = { dealer: DEALER() };
        mockResponses['GET /dealer/stats'] = { stats: { offer_views: 120, total_enquiries: 7, response_rate: 86 } };
    });

    test('no chart without data — an explanatory empty state instead', async () => {
        mockResponses['GET /dealer/analytics'] = { weekly_enquiries: weeks([0, 0, 0, 0, 0, 0, 0, 0]), top_vehicles: [], median_response_hours: null };
        renderPage(<DealerAnalytics />);
        expect(await screen.findByText('No enquiries in the last 8 weeks')).toBeInTheDocument();
        expect(screen.queryByRole('group', { name: /column chart/ })).not.toBeInTheDocument();
    });

    test('chart bars have accessible labels, a tooltip on focus, and a table view', async () => {
        mockResponses['GET /dealer/analytics'] = {
            weekly_enquiries: weeks([0, 0, 1, 0, 2, 0, 5, 1]),
            top_vehicles: [{ slug: 'a', brand: 'Toyota', model: 'Corolla', variant_name: 'Altis', views: 8, enquiries: 2, offers: 1 }],
            median_response_hours: 3.5,
        };
        renderPage(<DealerAnalytics />);
        const bar = await screen.findByRole('button', { name: /Week of 16 Nov: 5 enquiries, 5 answered/ });
        fireEvent.focus(bar);
        expect(screen.getByRole('tooltip')).toHaveTextContent('5 enquiries');
        expect(screen.getByText('3.5 h')).toBeInTheDocument();
        expect(screen.getByText('Too few views')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Show as table' }));
        expect(screen.getByRole('columnheader', { name: 'Week starting' })).toBeInTheDocument();
    });
});
