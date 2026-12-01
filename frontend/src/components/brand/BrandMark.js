import React from 'react';

/** DriveDeal mark: a road converging on a check — "the right deal". Forest + Pistachio only. */
export function BrandMark({ size = 30 }) {
    return (
        <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#183D35" />
            <path d="M9 25 13.5 7M23 25 18.5 7" stroke="#C5E8B7" strokeWidth="2.2" strokeLinecap="round" opacity="0.55" />
            <path d="m11.5 17.5 3.4 3.4 6.6-7.4" fill="none" stroke="#C5E8B7" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

export function BrandWordmark({ size = 30 }) {
    return (
        <>
            <BrandMark size={size} />
            <span>DriveDeal</span>
        </>
    );
}
