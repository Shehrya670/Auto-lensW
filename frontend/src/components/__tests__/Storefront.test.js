import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import PublicDealerStorefront from '../dealer/PublicDealerStorefront';
import api from '../../api';

jest.mock('../../api', () => ({
    __esModule: true,
    default: { get: jest.fn() },
}));

test('renders verified dealership virtual showroom microsite with live 3D stock & WhatsApp CTA', async () => {
    api.get.mockImplementation((url) => {
        if (String(url).includes('/reviews')) {
            return Promise.resolve({ data: { avg_rating: 4.5, count: 1, reviews: [{ id: 1, buyer_name: 'Bilal', rating: 5, review: 'Great showroom!', purchase_verified: true }] } });
        }
        return Promise.resolve({
            data: {
                success: true,
                dealer: {
                    id: 11,
                    business_name: 'Capital Motors Islamabad',
                    slug: 'capital-motors',
                    city: 'Islamabad',
                    address: 'G-8 Markaz',
                    business_hours: 'Mon-Sat 10am-8pm',
                    whatsapp_url: 'https://wa.me/923001234567',
                    map_url: 'https://www.google.com/maps?q=33.68,73.04',
                    branding: { white_label_active: true, logo_url: null, banner_url: null, studio_theme: 'autolens_forest' },
                },
                inventory: [
                    {
                        id: 1,
                        slug: 'toyota-corolla-2025',
                        title: 'Toyota Corolla Altis 2025',
                        asking_price: 7150000,
                        mileage_km: 8500,
                        auction_grade: '4.5',
                        hero_image: '/img/car.jpg',
                    },
                ],
            },
        });
    });

    render(
        <MemoryRouter initialEntries={['/dealer/capital-motors']}>
            <Routes>
                <Route path="/dealer/:slug" element={<PublicDealerStorefront />} />
            </Routes>
        </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Capital Motors Islamabad');
    expect(screen.getByText(/Verified Dealership/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /WhatsApp Showroom/i })).toHaveAttribute('href', 'https://wa.me/923001234567');
    expect(screen.getByText(/Toyota Corolla Altis 2025/i)).toBeInTheDocument();
});

test('shows unavailable state when dealership is unverified (404)', async () => {
    api.get.mockImplementation((url) => {
        if (String(url).includes('/reviews')) return Promise.resolve({ data: { reviews: [] } });
        return Promise.reject({ response: { status: 404 } });
    });

    render(
        <MemoryRouter initialEntries={['/dealer/pending-motors']}>
            <Routes>
                <Route path="/dealer/:slug" element={<PublicDealerStorefront />} />
            </Routes>
        </MemoryRouter>
    );

    await waitFor(() => {
        expect(screen.getByText(/Dealership Showroom Unavailable/i)).toBeInTheDocument();
    });
});
