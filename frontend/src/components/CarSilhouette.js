import React from 'react';

// Simple line silhouettes so cars without photos get a neutral, honest placeholder.
const PATHS = {
    sedan: 'M6 40h6a6 6 0 0 1 12 0h52a6 6 0 0 1 12 0h6v-8l-6-4-14-3-12-9H38l-12 9-14 2-6 5z',
    hatchback: 'M8 40h6a6 6 0 0 1 12 0h44a6 6 0 0 1 12 0h6v-9l-4-5-10-2-10-10H40l-12 10-14 3-6 5z',
    suv: 'M6 40h6a6 6 0 0 1 12 0h52a6 6 0 0 1 12 0h6v-12l-4-4-12-1-10-11H34l-10 11-12 2-6 5z',
};

export default function CarSilhouette({ bodyType = 'sedan', className = 'car-silhouette' }) {
    const d = PATHS[bodyType] || (bodyType === 'crossover' || bodyType === 'pickup' || bodyType === 'van' ? PATHS.suv : PATHS.sedan);
    return (
        <svg className={className} viewBox="0 0 100 50" fill="currentColor" aria-hidden="true">
            <path d={d} />
            <circle cx="18" cy="40" r="4.5" />
            <circle cx="82" cy="40" r="4.5" />
        </svg>
    );
}
