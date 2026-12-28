import React from 'react';

/** AutoLens mark: a 360-degree camera aperture ring around a lens focal dot. Forest + Pistachio only. */
export function BrandMark({ size = 30 }) {
    return (
        <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#183D35" />
            <circle cx="16" cy="16" r="8.5" fill="none" stroke="#C5E8B7" strokeWidth="2.2" strokeDasharray="38 8" strokeLinecap="round" />
            <circle cx="16" cy="16" r="3.2" fill="#C5E8B7" />
            <path d="M22.2 10.2 25 12.6 21.8 13.6" fill="none" stroke="#C5E8B7" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

export function BrandWordmark({ size = 30 }) {
    return (
        <>
            <BrandMark size={size} />
            <span>AutoLens</span>
        </>
    );
}
