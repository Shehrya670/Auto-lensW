import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import api from '../../api';
import ShowroomPlayer from '../showroom/ShowroomPlayer';

jest.mock('../../api', () => ({
    __esModule: true,
    default: {
        get: jest.fn(),
        post: jest.fn(() => Promise.resolve({ data: { success: true } })),
    },
    BASE_URL: '',
}));

jest.mock('../../context/AuthContext', () => ({
    useAuth: () => ({ user: null, loading: false }),
}));

jest.mock('../../context/SavedCarsContext', () => ({
    useSavedCars: () => ({ ids: new Set(), ready: true, toggle: jest.fn(), canSave: false }),
}));

const buildPayload = (overrides = {}) => ({
    success: true,
    vehicle: {
        id: 42,
        slug: 'demo-toyota-corolla-altis-2025',
        title: '2025 Toyota Corolla Altis 1.6 X CVT',
        make: 'Toyota',
        model: 'Corolla',
        variant_name: 'Altis 1.6 X CVT',
        model_year: 2025,
        body_type: 'sedan',
        city: 'Islamabad',
        registration_city: 'Islamabad',
        registration_status: 'registered',
        asking_price: 6700000,
        mileage_km: 11200,
        transmission: 'cvt',
        fuel_type: 'petrol',
        exterior_color: 'Super White',
        engine_cc: 1598,
        description: 'Clean single-owner sedan.',
        auction_grade: '4.5',
        status: 'published',
        verification_status: 'verified',
        verification_summary: { live_capture: true, chassis_match: true, excise_status: 'mtmis_confirmed' },
        is_demo: false,
        view_count: 14,
        ...(overrides.vehicle || {}),
    },
    availability: {
        is_available: true,
        status: 'published',
        banner_title: null,
        banner_message: null,
        ...(overrides.availability || {}),
    },
    media: {
        frame_count: 3,
        frames: [
            { id: 1, frame_index: 0, angle_deg: 0, display_url: '/img/0.jpg', preview_url: '/img/0.jpg', high_res_url: '/img/0-hd.jpg', has_plate_mask: true, has_studio_bg: false },
            { id: 2, frame_index: 1, angle_deg: 30, display_url: '/img/30.jpg', preview_url: '/img/30.jpg', high_res_url: '/img/30-hd.jpg', has_plate_mask: true, has_studio_bg: false },
            { id: 3, frame_index: 2, angle_deg: 60, display_url: '/img/60.jpg', preview_url: '/img/60.jpg', high_res_url: '/img/60-hd.jpg', has_plate_mask: true, has_studio_bg: false },
        ],
        interior: {
            panorama_url: '/img/interior.jpg',
            preview_url: '/img/interior.jpg',
            default_yaw: 0,
            default_pitch: 0,
        },
        ...(overrides.media || {}),
    },
    hotspots: {
        features: [
            { id: 10, hotspot_type: 'feature', view_mode: 'exterior', title: 'LED Headlamps', description: 'Factory LEDs', frame_index: 0, x_pct: 70, y_pct: 55, closeup_url: null },
        ],
        proof_shots: [
            { id: 11, hotspot_type: 'proof_shot', view_mode: 'exterior', title: 'Ignition-ON Odometer', description: 'Zero warning lights', frame_index: 2, x_pct: 48, y_pct: 42, closeup_url: '/img/odo.jpg' },
        ],
        all: [
            { id: 10, hotspot_type: 'feature', view_mode: 'exterior', title: 'LED Headlamps', description: 'Factory LEDs', frame_index: 0, x_pct: 70, y_pct: 55, closeup_url: null },
            { id: 11, hotspot_type: 'proof_shot', view_mode: 'exterior', title: 'Ignition-ON Odometer', description: 'Zero warning lights', frame_index: 2, x_pct: 48, y_pct: 42, closeup_url: '/img/odo.jpg' },
        ],
        ...(overrides.hotspots || {}),
    },
    seller: {
        type: 'dealer',
        name: 'Margalla Auto Hub',
        city: 'Islamabad',
        verification_status: 'verified',
        is_demo: false,
    },
    contact: {
        can_whatsapp: true,
        whatsapp_url: 'https://wa.me/923001234567?text=Hello',
        phone: '+92 300 1234567',
        demo_contact_hidden: false,
        ...(overrides.contact || {}),
    },
    share: {
        showroom_url: 'http://localhost:3000/car/demo-toyota-corolla-altis-2025',
        embed_iframe: '<iframe src="http://localhost:3000/embed/car/demo-toyota-corolla-altis-2025"></iframe>',
        whatsapp_share_url: 'https://wa.me/?text=Share',
        whatsapp_share_text: 'Check this car',
    },
    similar: [
        { id: 99, slug: 'similar-sedan', title: '2024 Honda City Aspire', asking_price: 5600000, city: 'Islamabad', auction_grade: null, hero_image: '/img/city.jpg' },
    ],
});

function renderShowroom(path = '/car/demo-toyota-corolla-altis-2025?src=whatsapp', embedMode = false) {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/car/:slug" element={<ShowroomPlayer embedMode={embedMode} />} />
                <Route path="/embed/car/:slug" element={<ShowroomPlayer embedMode />} />
            </Routes>
        </MemoryRouter>
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    api.post.mockResolvedValue({ data: { success: true } });
});

describe('Zero-App 3D Showroom Web Player (Phase 1 — Module B)', () => {
    test('loads 3D showroom, rotates angles, zooms, explores hotspots/proof shots, and switches to interior 360°', async () => {
        api.get.mockImplementation((url) => {
            if (String(url).includes('/v2/vehicles/')) return Promise.resolve({ data: { events: [], price_history: [], report: null } });
            return Promise.resolve({ data: buildPayload() });
        });
        renderShowroom();

        expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('2025 Toyota Corolla Altis 1.6 X CVT');
        expect(screen.getByText(/360° Exterior · 0°/)).toBeInTheDocument();
        expect(screen.getByText('Plate Masked')).toBeInTheDocument();
        expect(screen.getByText('JDM Grade 4.5')).toBeInTheDocument();
        expect(api.post).toHaveBeenCalledWith('/showroom/demo-toyota-corolla-altis-2025/telemetry', {
            event_type: 'view',
            source: 'whatsapp',
        });

        // Rotate right advances angle from 0° -> 30°
        fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }));
        expect(screen.getByText(/360° Exterior · 30°/)).toBeInTheDocument();

        // Zoom in switches image to high_res_url
        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
        expect(screen.getByAltText(/exterior at 30°/i)).toHaveAttribute('src', '/img/30-hd.jpg');
        expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeInTheDocument();

        // Click Proof Shot chip jumps to angle 60° and opens detail popover
        fireEvent.click(screen.getByRole('button', { name: 'Ignition-ON Odometer' }));
        expect(screen.getByText(/360° Exterior · 60°/)).toBeInTheDocument();
        expect(screen.getByRole('dialog', { name: 'Ignition-ON Odometer' })).toHaveTextContent('Zero warning lights');
        expect(api.post).toHaveBeenCalledWith('/showroom/demo-toyota-corolla-altis-2025/telemetry', {
            event_type: 'hotspot_click',
            source: 'whatsapp',
            hotspot_id: 11,
        });

        // Toggle Interior 360° cabin panorama and back
        fireEvent.click(screen.getByRole('tab', { name: /Interior 360° Cabin/i }));
        expect(screen.getByRole('region', { name: /interior cabin panorama/i })).toBeInTheDocument();
        expect(api.post).toHaveBeenCalledWith('/showroom/demo-toyota-corolla-altis-2025/telemetry', {
            event_type: 'interior_toggle',
            source: 'whatsapp',
        });

        fireEvent.click(screen.getByRole('button', { name: /Exterior 360°/i }));
        expect(screen.getByRole('region', { name: /exterior viewer/i })).toBeInTheDocument();
    });

    test('triggers WhatsApp conversion telemetry, opens Share Kit modal, and opens Verification Summary modal', async () => {
        api.get.mockImplementation((url) => {
            if (String(url).includes('/v2/vehicles/')) return Promise.resolve({ data: { events: [], price_history: [], report: null } });
            if (String(url).includes('/certificate')) return Promise.resolve({ data: { certificate: { certificate_code: 'AL-00042-TEST', checks_breakdown: { excise_status: 'mtmis_confirmed' } } } });
            return Promise.resolve({ data: buildPayload() });
        });
        renderShowroom();

        const waLink = await screen.findByRole('link', { name: /chat on whatsapp/i });
        expect(waLink).toHaveAttribute('href', 'https://wa.me/923001234567?text=Hello');
        fireEvent.click(waLink);
        expect(api.post).toHaveBeenCalledWith('/showroom/demo-toyota-corolla-altis-2025/telemetry', {
            event_type: 'whatsapp_click',
            source: 'whatsapp',
        });

        // Share Kit Modal
        fireEvent.click(screen.getByRole('button', { name: /share \/ embed/i }));
        expect(await screen.findByLabelText(/AutoLens Showroom Link/i)).toHaveValue(
            'http://localhost:3000/car/demo-toyota-corolla-altis-2025'
        );
        expect(screen.getByLabelText(/Website \/ Facebook Embed Code/i)).toHaveValue(
            '<iframe src="http://localhost:3000/embed/car/demo-toyota-corolla-altis-2025"></iframe>'
        );
        fireEvent.keyDown(document, { key: 'Escape' });

        // Verification Summary Modal starts closed, opens on click, and closes on X button
        expect(screen.queryByRole('dialog', { name: 'AutoLens Verification Certificate' })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /AutoLens Verified/i }));
        expect(await screen.findByText(/mtmis confirmed/i)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(screen.queryByRole('dialog', { name: 'AutoLens Verification Certificate' })).not.toBeInTheDocument();
    });

    test('renders Sold/Reserved status banner, disables WhatsApp CTA, hides missing interior toggle, and shows similar 3D cars', async () => {
        api.get.mockImplementation((url) => {
            if (String(url).includes('/v2/vehicles/')) return Promise.resolve({ data: { events: [], price_history: [], report: null } });
            return Promise.resolve({
                data: buildPayload({
                    availability: {
                        is_available: false,
                        status: 'sold',
                        banner_title: 'This vehicle has been sold',
                        banner_message: 'Explore similar available 3D vehicles below.',
                    },
                    media: { interior: null },
                    contact: { can_whatsapp: false, whatsapp_url: null, phone: null, demo_contact_hidden: false },
                }),
            });
        });
        renderShowroom();

        expect(await screen.findByText(/this vehicle has been sold/i)).toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /Interior 360° Cabin/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /chat on whatsapp/i })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /vehicle sold/i })).toBeDisabled();
        expect(screen.getByText('2024 Honda City Aspire')).toBeInTheDocument();
    });

    test('embed mode hides breadcrumb and similar showrooms and tags telemetry as embed', async () => {
        api.get.mockImplementation((url) => {
            if (String(url).includes('/v2/vehicles/')) return Promise.resolve({ data: { events: [], price_history: [], report: null } });
            return Promise.resolve({ data: buildPayload() });
        });
        renderShowroom('/embed/car/demo-toyota-corolla-altis-2025', true);

        expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('2025 Toyota Corolla Altis 1.6 X CVT');
        expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
        expect(screen.queryByText('Similar 3D Showrooms')).not.toBeInTheDocument();
        await waitFor(() =>
            expect(api.post).toHaveBeenCalledWith('/showroom/demo-toyota-corolla-altis-2025/telemetry', {
                event_type: 'view',
                source: 'embed',
            })
        );
    });
});
