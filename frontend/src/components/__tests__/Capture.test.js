import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CaptureWizard from '../capture/CaptureWizard';
import api from '../../api';

jest.mock('../../api', () => ({
    __esModule: true,
    default: {
        get: jest.fn(),
        post: jest.fn(),
        put: jest.fn(),
    },
}));

jest.mock('../../context/AuthContext', () => ({
    useAuth: () => ({
        user: { id: 20, name: 'Tariq Seller', user_type: 'seller', whatsapp_number: '+923001234567' },
        loading: false,
    }),
}));

beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    api.get.mockResolvedValue({ data: { brands: [{ id: 1, name: 'Toyota' }, { id: 2, name: 'Honda' }] } });
});

test('walks through Guided Capture Studio steps and completes resumable chunked upload', async () => {
    api.post.mockImplementation(async (url) => {
        if (url === '/vehicles') {
            return { data: { vehicle: { id: 501, slug: 'toyota-corolla-altis-x-2024' } } };
        }
        if (url === '/uploads/sessions') {
            return { data: { session: { id: 'cap_test_session_123', total_chunks: 13 } } };
        }
        if (url === '/uploads/sessions/cap_test_session_123/complete') {
            return {
                data: {
                    success: true,
                    vehicle_slug: 'toyota-corolla-altis-x-2024',
                    status: 'processing',
                    liveness: { status: 'passed' },
                    saved: { exterior_frames: 12, has_interior: false, proof_shots: 1, documents: 0 },
                },
            };
        }
        return { data: {} };
    });
    api.put.mockResolvedValue({ data: { success: true } });

    render(
        <MemoryRouter>
            <CaptureWizard />
        </MemoryRouter>
    );

    // Step 1: validate missing price
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/asking price/i);

    fireEvent.change(screen.getByPlaceholderText(/6850000/i), { target: { value: '6850000' } });
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));

    // Step 2: AR Exterior 360°
    expect(await screen.findByText(/AR-Guided 360° Exterior Walkaround/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Auto-Capture Full 12-Angle Sweep/i }));
    expect(screen.getByText(/360° Ring: 100% \(12\/12\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));

    // Step 3: Interior (skip)
    expect(await screen.findByText(/Interior 360° Cabin Panorama/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));

    // Step 4: Proof Shots (capture odometer)
    expect(await screen.findByText(/30-Second Guided Key Proof Shots/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Capture Proof Shot/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));

    // Step 5: Documents (mark Local PKDM)
    expect(await screen.findByText(/Guided Document Scanner/i)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Local PKDM Car/i));
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));

    // Step 6: Review
    expect(await screen.findByText(/Review & Selective Retake/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));

    // Step 7: Resumable Upload Queue
    expect(await screen.findByText(/Offline-First Resumable Upload Queue/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Start Resumable Upload/i }));

    await waitFor(() => {
        expect(screen.getByText(/Capture Uploaded & Queued for AI Processing/i)).toBeInTheDocument();
    });
    expect(api.get).toHaveBeenCalledWith('/taxonomy/brands');
    expect(api.put).toHaveBeenCalledTimes(13); // 12 exterior + 1 proof shot
    expect(screen.getByRole('link', { name: /Open 3D Showroom/i })).toHaveAttribute('href', '/car/toyota-corolla-altis-x-2024');
}, 15000);
