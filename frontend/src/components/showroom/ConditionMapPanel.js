import React from 'react';
import { FaCheckCircle, FaExclamationTriangle, FaInfoCircle, FaShieldAlt } from 'react-icons/fa';

const SEVERITY_LABEL = {
    minor: 'Minor',
    moderate: 'Moderate',
    major: 'Major',
};

const PANEL_LABELS = {
    front_bumper: 'Front Bumper',
    rear_bumper: 'Rear Bumper',
    hood: 'Bonnet / Hood',
    roof: 'Roof Panel',
    left_fender: 'Left Fender',
    right_fender: 'Right Fender',
    front_left_door: 'Front Left Door',
    front_right_door: 'Front Right Door',
    rear_left_door: 'Rear Left Door',
    rear_right_door: 'Rear Right Door',
    trunk_lid: 'Trunk / Boot Lid',
    windshield: 'Windshield',
    headlamp: 'Headlamp',
    taillamp: 'Taillamp',
};

/**
 * Interactive AI Condition Map Panel (Module C: FR-CV-02, FR-CV-03, FR-CV-04)
 * Displays toggleable severity-coded exterior defects, AI Trim Verification badge,
 * attributed Seller Notes, magnified crop / macro photo, and visible-surfaces disclaimer.
 */
function ConditionMapPanel({
    condition,
    showConditionPins,
    onTogglePins,
    activeDefect,
    onSelectDefect,
}) {
    if (!condition) return null;
    const defects = condition.defects || [];
    const trim = condition.trim_verification || {};

    return (
        <section className="condition-panel" aria-label="AI Exterior Condition Map">
            <div className="condition-panel-head">
                <div>
                    <h3><FaShieldAlt aria-hidden="true" /> AI Exterior Condition Map</h3>
                    <div className="condition-badges-row">
                        {trim.status === 'confirmed' && (
                            <span className="badge badge-pistachio">
                                <FaCheckCircle aria-hidden="true" /> AI Trim Confirmed
                                {trim.predicted_variant ? `: ${trim.predicted_variant}` : ''}
                            </span>
                        )}
                        {trim.status === 'mismatch' && (
                            <span className="badge badge-danger">
                                <FaExclamationTriangle aria-hidden="true" /> Trim Mismatch Flagged (Predicted: {trim.predicted_variant})
                            </span>
                        )}
                        <span className="badge badge-tint">
                            {defects.length} exterior finding{defects.length === 1 ? '' : 's'}
                        </span>
                    </div>
                </div>

                <button
                    type="button"
                    className={`btn btn-sm ${showConditionPins ? 'btn-primary' : 'btn-outline'}`}
                    onClick={onTogglePins}
                    aria-pressed={showConditionPins}
                >
                    {showConditionPins ? 'Hide Condition Pins' : 'Show Condition Map Pins'}
                </button>
            </div>

            {defects.length === 0 ? (
                <div className="condition-clean-box" role="status">
                    <FaCheckCircle aria-hidden="true" />
                    <div>
                        <strong>No Visible Exterior Defects Detected by AI</strong>
                        <p>All captured 360° exterior panels passed automated visual screening with zero flagged dents, deep scratches, or cracked lenses.</p>
                    </div>
                </div>
            ) : (
                <div className="condition-defect-list">
                    {defects.map((d) => {
                        const isSelected = activeDefect?.id === d.id;
                        const panelLabel = PANEL_LABELS[d.panel_zone] || d.panel_zone.replace(/_/g, ' ');
                        return (
                            <div
                                key={d.id}
                                className={`defect-item severity-${d.severity}${isSelected ? ' active' : ''}`}
                            >
                                <div className="defect-item-head">
                                    <button
                                        type="button"
                                        className="defect-jump-btn"
                                        onClick={() => onSelectDefect(isSelected ? null : d)}
                                    >
                                        <span className={`severity-pill severity-${d.severity}`}>
                                            {SEVERITY_LABEL[d.severity] || d.severity}
                                        </span>
                                        <strong>{panelLabel}</strong>
                                        <span className="defect-type-tag">{d.defect_type.replace(/_/g, ' ')}</span>
                                        <span className="defect-angle-tag">{d.frame_angle}°</span>
                                    </button>
                                    <span className="defect-conf">{Math.round((d.confidence || 0) * 100)}% AI conf.</span>
                                </div>

                                {(d.crop_url || d.macro_photo_url) && isSelected && (
                                    <div className="defect-photos-row">
                                        {d.crop_url && <img src={d.crop_url} alt={`${panelLabel} AI crop`} className="defect-thumb" />}
                                        {d.macro_photo_url && <img src={d.macro_photo_url} alt={`${panelLabel} macro close-up`} className="defect-thumb" />}
                                    </div>
                                )}

                                {d.repair_cost_estimate && (
                                    <p className="defect-seller-note" style={{ color: '#4d6058' }}>
                                        <strong>Illustrative Repair Estimate:</strong> PKR {Number(d.repair_cost_estimate.min_pkr).toLocaleString('en-US')} – {Number(d.repair_cost_estimate.max_pkr).toLocaleString('en-US')} (indicative PK workshop range)
                                    </p>
                                )}

                                {d.seller_note && (
                                    <p className="defect-seller-note">
                                        <strong>Seller Note:</strong> {d.seller_note}
                                    </p>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            <p className="condition-disclaimer">
                <FaInfoCircle aria-hidden="true" /> {condition.disclaimer}
            </p>
        </section>
    );
}

export default ConditionMapPanel;
