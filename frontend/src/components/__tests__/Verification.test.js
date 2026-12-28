import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ChassisLookupPage from '../verify/ChassisLookupPage';
import api from '../../api';

jest.mock('../../api', () => ({
    __esModule: true,
    default: {
        post: jest.fn(),
        get: jest.fn(),
        defaults: { baseURL: '/api' },
    },
}));

test('runs standalone JDM chassis lookup and displays fraud flags plus Urdu/English symbols', async () => {
    api.post.mockResolvedValueOnce({
        data: {
            success: true,
            report: {
                chassis_number: 'NZE161-999999',
                auction_house: 'USS Tokyo',
                lot_number: '50812',
                auction_date: '2024-06-14',
                overall_grade: 'R',
                interior_grade: 'C',
                auction_mileage_km: 128400,
                is_flagged: true,
                remarks_en: 'Core support replaced.',
                remarks_ur: 'کور سپورٹ تبدیل شدہ۔',
                tampering_flags: [
                    { code: 'ODOMETER_ROLLBACK', message_en: 'Auction mileage 128,400 km exceeds listed 35,000 km.' },
                ],
                decoded_symbols: [
                    { code: 'XX', panel: 'hood', severity: 'major', en: 'Panel has been replaced', ur: 'پینل تبدیل کیا جا چکا ہے' },
                ],
            },
        },
    });

    render(<ChassisLookupPage />);
    fireEvent.change(screen.getByPlaceholderText(/NZE161-7123456/i), { target: { value: 'NZE161-999999' } });
    fireEvent.change(screen.getByPlaceholderText(/45000/i), { target: { value: '35000' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify Chassis Record/i }));

    await waitFor(() => {
        expect(screen.getByText(/Tampering \/ Discrepancy Flagged/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/ODOMETER_ROLLBACK/i)).toBeInTheDocument();
    expect(screen.getByText(/Panel has been replaced/i)).toBeInTheDocument();
    expect(screen.getByText(/پینل تبدیل کیا جا چکا ہے/i)).toBeInTheDocument();
});
