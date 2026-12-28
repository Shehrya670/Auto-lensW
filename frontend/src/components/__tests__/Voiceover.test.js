import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import VoiceoverPlayer from '../showroom/VoiceoverPlayer';

const mockVoiceovers = {
    en: {
        language: 'en',
        duration_sec: 36,
        camera_cues: [
            { section: 'exterior', start_sec: 0, end_sec: 8, view_mode: 'exterior', frame_index: 0, caption: 'Welcome to the AutoLens 360 tour.' },
            { section: 'interior', start_sec: 8, end_sec: 16, view_mode: 'interior', frame_index: 4, caption: 'Stepping inside the 360 cabin.' },
        ],
    },
    ur: {
        language: 'ur',
        duration_sec: 36,
        camera_cues: [
            { section: 'exterior', start_sec: 0, end_sec: 8, view_mode: 'exterior', frame_index: 0, caption: 'آٹولینز 360 ٹور میں خوش آمدید۔' },
        ],
    },
};

test('plays bilingual tour, switches English to Urdu mid-playback, and displays Resume Auto-Tour when yielded', () => {
    const onCameraCue = jest.fn();
    const onResumeAutoTour = jest.fn();
    const onPlayStart = jest.fn();

    const { rerender } = render(
        <VoiceoverPlayer
            voiceovers={mockVoiceovers}
            cameraYielded={false}
            onCameraCue={onCameraCue}
            onResumeAutoTour={onResumeAutoTour}
            onPlayStart={onPlayStart}
        />
    );

    expect(screen.getByText(/Welcome to the AutoLens 360 tour/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Play AI voiceover$/i }));
    expect(onPlayStart).toHaveBeenCalledWith('en');
    expect(onCameraCue).toHaveBeenCalledWith(expect.objectContaining({ frame_index: 0, view_mode: 'exterior' }));

    // Switch to Urdu mid-playback
    fireEvent.click(screen.getByRole('button', { name: /اردو/i }));
    expect(screen.getByText(/آٹولینز 360 ٹور میں خوش آمدید/i)).toBeInTheDocument();

    // Simulate manual buyer drag yielding camera control
    rerender(
        <VoiceoverPlayer
            voiceovers={mockVoiceovers}
            cameraYielded
            onCameraCue={onCameraCue}
            onResumeAutoTour={onResumeAutoTour}
            onPlayStart={onPlayStart}
        />
    );

    const resumeBtn = screen.getByRole('button', { name: /Resume Auto-Tour/i });
    expect(resumeBtn).toBeInTheDocument();
    fireEvent.click(resumeBtn);
    expect(onResumeAutoTour).toHaveBeenCalledTimes(1);
});
