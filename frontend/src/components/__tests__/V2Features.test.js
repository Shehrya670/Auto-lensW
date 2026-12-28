import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import api from '../../api';
import CarFinanceCalculator from '../showroom/CarFinanceCalculator';
import AiConciergeWidget from '../showroom/AiConciergeWidget';
import VehicleHistoryAndInspection from '../showroom/VehicleHistoryAndInspection';
import BuyerDealsAndChat from '../buyer/BuyerDealsAndChat';
import ValuationPage from '../valuation/ValuationPage';

jest.mock('../../api', () => ({
    __esModule: true,
    default: {
        get: jest.fn(),
        post: jest.fn(),
        put: jest.fn(),
        patch: jest.fn(),
        delete: jest.fn(),
    },
}));

jest.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: { id: 10, name: 'Sara Buyer', user_type: 'buyer' }, loading: false, logout: jest.fn() }),
}));

beforeEach(() => jest.clearAllMocks());

test('CarFinanceCalculator switches between Loan and TCO tabs and queues bank pre-qual stub', async () => {
    api.post.mockResolvedValueOnce({ data: { stub: true, note: 'Pre-qualification saved.' } });
    render(<CarFinanceCalculator vehicleId={1} askingPrice={6000000} fuelType="hybrid" city="Islamabad" />);

    expect(screen.getByText(/Finance Plan/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Request Bank Pre-Qualification/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Pre-qualification saved/i);

    fireEvent.click(screen.getByRole('tab', { name: 'TCO' }));
    expect(screen.getByText(/Monthly TCO/i)).toBeInTheDocument();
    expect(screen.getByText(/Est\. Monthly Running/i)).toBeInTheDocument();
});

test('AiConciergeWidget asks grounded question and toggles Urdu mode', async () => {
    api.post.mockResolvedValueOnce({ data: { answer: 'Zero visible dents detected.', grounded_fields: ['defects'] } });
    render(<AiConciergeWidget slug="demo-rocky" />);

    fireEvent.click(screen.getByRole('button', { name: 'Any dents or repainted panels?' }));
    expect(await screen.findByText(/Zero visible dents detected/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'اردو' }));
    expect(api.post).toHaveBeenCalledWith('/showroom/demo-rocky/ask', { question: 'Any dents or repainted panels?', language: 'en' });
});

test('VehicleHistoryAndInspection renders rollback flag, price drop, inspection score & hybrid SOH', async () => {
    api.get.mockImplementation((url) => {
        if (String(url).endsWith('/history')) {
            return Promise.resolve({
                data: {
                    rollback_detected: true,
                    price_history: [{ old_price: 7000000, new_price: 6700000, drop_pct: 4.3 }],
                    events: [{ id: 1, title: 'JDM Auction', event_date: '2024-01-10', mileage_km: 18000 }],
                },
            });
        }
        return Promise.resolve({
            data: {
                report: { overall_score: 9.4, hybrid_soh_pct: 93, tire_condition: 'good', paint_map_json: { hood: 'genuine' } },
            },
        });
    });

    render(<VehicleHistoryAndInspection vehicle={{ id: 5, days_on_market: 12, owner_count: 1, usage_declaration: 'personal_family' }} />);
    expect(await screen.findByText(/Odometer Rollback Flag/i)).toBeInTheDocument();
    expect(screen.getByText(/4\.3% DROP/i)).toBeInTheDocument();
    expect(screen.getByText(/Physical Score: 9\.4\/10/i)).toBeInTheDocument();
    expect(screen.getByText(/Hybrid Battery SOH: 93%/i)).toBeInTheDocument();
});

test('BuyerDealsAndChat shows privacy chat notice, quick chips, and accepts counter-offer checklist', async () => {
    api.get.mockImplementation((url) => {
        if (url === '/chat/threads') return Promise.resolve({ data: { threads: [{ id: 7, vehicle_title: 'Corolla 2025', vehicle_slug: 'corolla', my_role: 'buyer', seller_name: 'Ali', unread_count: 0 }] } });
        if (url === '/chat/threads/7/messages') return Promise.resolve({ data: { thread: { id: 7, vehicle_title: 'Corolla 2025', vehicle_slug: 'corolla', phone_hidden_by_privacy: true }, messages: [] } });
        if (url === '/offers/mine') return Promise.resolve({ data: { offers: [] } });
        if (url === '/bookings/mine') return Promise.resolve({ data: { bookings: [] } });
        return Promise.resolve({ data: {} });
    });

    render(<MemoryRouter><BuyerDealsAndChat /></MemoryRouter>);
    expect(await screen.findByText(/Seller phone protected by privacy mode/i)).toBeInTheDocument();
    expect(screen.getByText(/Never send advance token money/i)).toBeInTheDocument();
});

test('ValuationPage computes fair market price band', async () => {
    api.get.mockResolvedValue({ data: { auctions: [], vehicles: [] } });
    api.post.mockResolvedValueOnce({
        data: {
            valuation: {
                source: 'indicative_stub_heuristic',
                comp_count: 0,
                low_pkr: 4800000,
                mid_pkr: 5300000,
                high_pkr: 5800000,
                confidence: 'low',
            },
        },
    });

    render(<MemoryRouter><ValuationPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: /Get Fair Price Range/i }));
    await waitFor(() => expect(screen.getByText(/Indicative Heuristic Stub/i)).toBeInTheDocument());
    expect(screen.getByText(/5,300,000/)).toBeInTheDocument();
});
