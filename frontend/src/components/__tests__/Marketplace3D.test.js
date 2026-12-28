import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import OnRoadCostEstimator from '../showroom/OnRoadCostEstimator';
import ShowroomMarketplacePage from '../showroom/ShowroomMarketplacePage';
import api from '../../api';

jest.mock('../../api', () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
}));

jest.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: { id: 80, name: 'Ayesha Buyer', user_type: 'buyer' }, loading: false }),
}));

beforeEach(() => jest.clearAllMocks());

test('OnRoadCostEstimator toggles Filer vs Non-Filer and updates estimated total', async () => {
    api.get.mockImplementation(async (_url, { params }) => ({
        data: {
            estimate: {
                status: 'estimated',
                asking_price: 5000000,
                effective_date: '2025-07-01',
                disclaimer: 'Indicative only.',
                filer_savings: 37500,
                breakdown: {
                    registration_or_transfer_fee: 12000,
                    withholding_tax: params.is_filer ? 18750 : 56250,
                    token_tax_annual: 9000,
                    total_taxes_and_fees: params.is_filer ? 39750 : 77250,
                },
                estimated_on_road_total: params.is_filer ? 5039750 : 5077250,
            },
        },
    }));

    render(<OnRoadCostEstimator askingPrice={5000000} engineCc={1598} defaultCity="Islamabad" />);
    expect(await screen.findByText(/5,039,750/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Non-Filer' }));
    await waitFor(() => {
        expect(screen.getByText(/5,077,250/)).toBeInTheDocument();
    });
    expect(screen.getByText(/Active tax filers save/i)).toBeInTheDocument();
});

test('ShowroomMarketplacePage displays verified 3D cars and supports 3-car comparison drawer', async () => {
    api.get.mockResolvedValue({
        data: {
            vehicles: [
                { id: 1, slug: 'car-1', title: 'Toyota Corolla 2025', asking_price: 7100000, city: 'Islamabad', mileage_km: 8000, auction_grade: '4.5', verification_status: 'verified' },
                { id: 2, slug: 'car-2', title: 'Honda Civic 2024', asking_price: 8900000, city: 'Lahore', mileage_km: 14000, auction_grade: null, verification_status: 'verified' },
            ],
        },
    });

    render(
        <MemoryRouter>
            <ShowroomMarketplacePage />
        </MemoryRouter>
    );

    expect(await screen.findByText('Toyota Corolla 2025')).toBeInTheDocument();
    const compareBtns = screen.getAllByRole('button', { name: /^Compare$/i });
    fireEvent.click(compareBtns[0]);
    fireEvent.click(compareBtns[1]);

    fireEvent.click(screen.getByRole('button', { name: /Compare \(2\/3\)/i }));
    expect(screen.getByText(/Side-by-Side 3D Comparison \(2\/3\)/i)).toBeInTheDocument();
});
