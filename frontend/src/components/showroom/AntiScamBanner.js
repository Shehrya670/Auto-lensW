import React from 'react';
import { FaShieldAlt } from 'react-icons/fa';

/**
 * Contextual Anti-Token-Scam Safety Banner (OLX Motors benchmark — FR-TRUST-01).
 */
function AntiScamBanner({ compact = false }) {
    return (
        <div className={`alert alert-info anti-scam-banner${compact ? ' compact' : ''}`} role="note" aria-label="Buyer safety notice">
            <FaShieldAlt aria-hidden="true" style={{ flexShrink: 0, marginTop: '0.15rem' }} />
            <span>
                <strong>Safety First:</strong> Never send advance token money via JazzCash, EasyPaisa, or bank transfer before physically inspecting the car and verifying original registration documents &amp; biometric transfer.
            </span>
        </div>
    );
}

export default AntiScamBanner;
