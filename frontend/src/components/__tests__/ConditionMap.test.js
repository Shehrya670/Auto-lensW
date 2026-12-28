import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ConditionMapPanel from '../showroom/ConditionMapPanel';

test('renders explicit clean exterior message and AI Trim Confirmed badge when defects are empty', () => {
    render(
        <ConditionMapPanel
            condition={{
                defects: [],
                trim_verification: { status: 'confirmed', predicted_variant: 'Toyota Corolla Altis X' },
                disclaimer: 'Visual exterior surfaces inspected via AI only.',
            }}
            showConditionPins={false}
            onTogglePins={() => {}}
            activeDefect={null}
            onSelectDefect={() => {}}
        />
    );

    expect(screen.getByText(/No Visible Exterior Defects Detected by AI/i)).toBeInTheDocument();
    expect(screen.getByText(/AI Trim Confirmed/i)).toBeInTheDocument();
    expect(screen.getByText(/Visual exterior surfaces inspected via AI only/i)).toBeInTheDocument();
});

test('renders severity-coded defects, Seller Note, and invokes pin toggle & defect jump callback', () => {
    const onTogglePins = jest.fn();
    const onSelectDefect = jest.fn();
    const defect = {
        id: 12,
        panel_zone: 'front_bumper',
        defect_type: 'scuff',
        severity: 'minor',
        frame_index: 1,
        frame_angle: 30,
        confidence: 0.87,
        seller_note: 'Light curb rub touched up.',
    };

    render(
        <ConditionMapPanel
            condition={{
                defects: [defect],
                trim_verification: { status: 'mismatch', predicted_variant: 'Toyota Yaris GLI' },
                disclaimer: 'Visual inspection only.',
            }}
            showConditionPins={false}
            onTogglePins={onTogglePins}
            activeDefect={null}
            onSelectDefect={onSelectDefect}
        />
    );

    expect(screen.getByText(/Trim Mismatch Flagged/i)).toBeInTheDocument();
    expect(screen.getByText(/Light curb rub touched up/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Show Condition Map Pins/i }));
    expect(onTogglePins).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Front Bumper/i }));
    expect(onSelectDefect).toHaveBeenCalledWith(defect);
});
