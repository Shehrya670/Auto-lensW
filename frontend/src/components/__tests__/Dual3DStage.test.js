import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Dual3DStage from '../showroom/Dual3DStage';
import { detect3DCapability } from '../showroom/detect3DCapability';

jest.mock('../showroom/detect3DCapability', () => ({
    detect3DCapability: jest.fn(),
}));

jest.mock('../showroom/GaussianSplatViewer', () => ({
    __esModule: true,
    default: ({ vehicleTitle, onReady, onFallback }) => (
        <div data-testid="mock-splat-viewer">
            <span>Free-Orbit 3D Mock: {vehicleTitle}</span>
            <button type="button" onClick={() => onReady && onReady({ lod: 'full' })}>Trigger 3D Ready</button>
            <button type="button" onClick={() => onFallback && onFallback('low_fps')}>Trigger Low FPS Fallback</button>
        </div>
    ),
}));

const SAMPLE_FRAMES = [
    { id: 1, frame_index: 0, angle_deg: 0, display_url: '/img/0.jpg', high_res_url: '/img/0-hd.jpg' },
    { id: 2, frame_index: 1, angle_deg: 90, display_url: '/img/90.jpg', high_res_url: '/img/90-hd.jpg' },
];

beforeEach(() => {
    jest.clearAllMocks();
});

describe('Dual3DStage & Upgraded ExteriorSpinner (Phase 10C)', () => {
    test('uses Fast 360° Spin directly when no 3D Gaussian Splat model is available', () => {
        detect3DCapability.mockReturnValue({ supported: true, reason: 'ok' });
        render(
            <Dual3DStage
                model3d={{ available: false }}
                frames={SAMPLE_FRAMES}
                vehicleTitle="Honda Civic RS"
            />
        );
        expect(screen.getByRole('region', { name: /360 degree exterior viewer/i })).toBeInTheDocument();
        expect(screen.queryByRole('group', { name: /3D rendering engine/i })).not.toBeInTheDocument();
    });

    test('launches Front-Line 3D when WebGL2 supported, toggles to 360° Spin, and logs telemetry', () => {
        detect3DCapability.mockReturnValue({ supported: true, reason: 'ok' });
        const onTelemetry = jest.fn();
        render(
            <Dual3DStage
                model3d={{ available: true, splat_url: 'https://cdn.autolens.pk/car/model.spz' }}
                frames={SAMPLE_FRAMES}
                onTelemetry={onTelemetry}
                vehicleTitle="Honda Civic RS"
            />
        );

        expect(screen.getByTestId('mock-splat-viewer')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Trigger 3D Ready' }));
        expect(onTelemetry).toHaveBeenCalledWith('mode_3d_loaded');

        // Manual switch to Fast 360° Spin fallback mode
        fireEvent.click(screen.getByRole('button', { name: /Fast 360° Spin/i }));
        expect(screen.getByRole('region', { name: /360 degree exterior viewer/i })).toBeInTheDocument();
        expect(onTelemetry).toHaveBeenCalledWith('mode_3d_toggle');
    });

    test('auto-falls back to Fast 360° Spin on low FPS and notifies buyer smoothly', () => {
        detect3DCapability.mockReturnValue({ supported: true, reason: 'ok' });
        const onTelemetry = jest.fn();
        render(
            <Dual3DStage
                model3d={{ available: true, splat_url: 'https://cdn.autolens.pk/car/model.spz' }}
                frames={SAMPLE_FRAMES}
                onTelemetry={onTelemetry}
                vehicleTitle="Toyota Yaris ATIV X"
            />
        );

        fireEvent.click(screen.getByRole('button', { name: 'Trigger Low FPS Fallback' }));
        expect(screen.getByRole('region', { name: /360 degree exterior viewer/i })).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent(/smoother playback/i);
        expect(onTelemetry).toHaveBeenCalledWith('mode_3d_fallback');
    });

    test('supports mouse wheel zoom in/out on ExteriorSpinner fallback', () => {
        detect3DCapability.mockReturnValue({ supported: false, reason: 'webgl2_unavailable' });
        render(
            <Dual3DStage
                model3d={{ available: true, splat_url: 'https://cdn.autolens.pk/car/model.spz' }}
                frames={SAMPLE_FRAMES}
                vehicleTitle="Suzuki Alto VXL"
            />
        );

        const viewport = screen.getByRole('region', { name: /360 degree exterior viewer/i });
        fireEvent.wheel(viewport, { deltaY: -120 });
        expect(screen.getByAltText(/exterior at 0°/i)).toHaveAttribute('src', '/img/0-hd.jpg');
        expect(screen.getByRole('button', { name: 'Reset zoom' })).toBeInTheDocument();
    });
});
