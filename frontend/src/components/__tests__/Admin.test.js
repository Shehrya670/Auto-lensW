import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AdminConsole from '../admin/AdminConsole';
import AdminLogin from '../admin/AdminLogin';
import api from '../../api';

let mockAuthState = {
    user: { id: 1, name: 'Platform Admin', email: 'admin@autolens.com', user_type: 'admin' },
    loading: false,
    logout: jest.fn(),
    adminLogin: jest.fn(),
};

jest.mock('../../api', () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

jest.mock('../Toast', () => ({
    useToast: () => ({ success: jest.fn(), error: jest.fn() }),
}));

jest.mock('../../context/AuthContext', () => ({
    useAuth: () => mockAuthState,
}));

beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState = {
        user: { id: 1, name: 'Platform Admin', email: 'admin@autolens.com', user_type: 'admin' },
        loading: false,
        logout: jest.fn(),
        adminLogin: jest.fn(),
    };
});

test('renders standalone Admin Console shell and approves pending dealership', async () => {
    api.get.mockResolvedValue({
        data: {
            counts: { pending_dealers: 1, flagged_vehicles: 2, open_disputes: 1, open_reports: 3 },
            queue: {
                pending_dealers: [
                    { id: 15, business_name: 'Margalla Motors', city: 'Islamabad', dealership_type: 'independent' },
                ],
                open_disputes: [],
                open_reports: [],
                flagged_vehicles: [],
            },
        },
    });
    api.post.mockResolvedValue({ data: { success: true } });

    render(
        <MemoryRouter initialEntries={['/admin/dashboard']}>
            <AdminConsole section="dashboard" />
        </MemoryRouter>
    );

    expect(screen.getByText(/Admin Console/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Admin Sign Out/i })).toBeInTheDocument();
    expect(await screen.findByText('Margalla Motors')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Approve$/i }));

    await waitFor(() => {
        expect(api.post).toHaveBeenCalledWith('/admin/dealers/15/moderate', { action: 'approve', notes: undefined });
    });
});

test('renders dedicated /admin/login portal separately from normal signup and calls adminLogin', async () => {
    mockAuthState.user = null;
    mockAuthState.adminLogin.mockResolvedValueOnce({
        success: true,
        user: { id: 1, email: 'admin@autolens.com', user_type: 'admin' },
    });

    render(
        <MemoryRouter initialEntries={['/admin/login']}>
            <Routes>
                <Route path="/admin/login" element={<AdminLogin />} />
                <Route path="/admin/dashboard" element={<div>Admin Dashboard Landed</div>} />
            </Routes>
        </MemoryRouter>
    );

    expect(screen.getByText(/Restricted Access • Platform Administration/i)).toBeInTheDocument();
    expect(screen.queryByText(/Create one/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Administrator Email/i), { target: { value: 'admin@autolens.com' } });
    fireEvent.change(screen.getByLabelText(/Administrator Password/i), { target: { value: 'admin1234' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In to Admin Console/i }));

    await waitFor(() => {
        expect(mockAuthState.adminLogin).toHaveBeenCalledWith('admin@autolens.com', 'admin1234', false);
    });
    expect(await screen.findByText('Admin Dashboard Landed')).toBeInTheDocument();
});
