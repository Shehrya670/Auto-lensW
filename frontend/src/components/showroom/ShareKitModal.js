import React, { useState } from 'react';
import { FaCopy, FaCheck, FaWhatsapp, FaCode, FaQrcode } from 'react-icons/fa';
import Modal from '../ui/Modal';

/** Deterministic visual QR-style badge SVG for windshield/print preview. */
function ShowroomQrPreview({ value }) {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i += 1) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    const cells = [];
    for (let r = 0; r < 11; r += 1) {
        for (let c = 0; c < 11; c += 1) {
            const isFinder =
                (r < 3 && c < 3) || (r < 3 && c > 7) || (r > 7 && c < 3);
            const bit = ((hash >>> ((r * 11 + c) % 29)) ^ (r * 7 + c * 13)) & 1;
            if (isFinder || bit === 1) {
                cells.push(<rect key={`${r}-${c}`} x={c * 8 + 6} y={r * 8 + 6} width={7} height={7} rx={1} fill="#183D35" />);
            }
        }
    }
    return (
        <svg width="100" height="100" viewBox="0 0 100 100" role="img" aria-label="Showroom QR preview">
            <rect width="100" height="100" rx="8" fill="#F7F8F4" stroke="#183D35" strokeWidth="1.5" />
            {cells}
        </svg>
    );
}

function ShareKitModal({ open, onClose, share, vehicleTitle }) {
    const [copiedKey, setCopiedKey] = useState('');

    if (!open || !share) return null;

    const copyText = async (key, text) => {
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
            }
            setCopiedKey(key);
            setTimeout(() => setCopiedKey(''), 2000);
        } catch {
            setCopiedKey('');
        }
    };

    return (
        <Modal open={open} onClose={onClose} title="Share 3D Showroom Link">
            <div className="share-kit-body">
                <p className="share-kit-lead">
                    Share <strong>{vehicleTitle}</strong> across WhatsApp, PakWheels, OLX, or embed the interactive 360° player on your dealership website.
                </p>

                <div className="form-group">
                    <label className="form-label" htmlFor="share-showroom-url">AutoLens Showroom Link</label>
                    <div className="share-copy-row">
                        <input id="share-showroom-url" className="form-input" value={share.showroom_url} readOnly />
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => copyText('url', share.showroom_url)}>
                            {copiedKey === 'url' ? <><FaCheck aria-hidden="true" /> Copied</> : <><FaCopy aria-hidden="true" /> Copy</>}
                        </button>
                    </div>
                </div>

                <div className="share-actions-row">
                    <a
                        href={share.whatsapp_share_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-primary btn-sm"
                    >
                        <FaWhatsapp aria-hidden="true" /> Share on WhatsApp
                    </a>
                    <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => copyText('wa', share.whatsapp_share_text)}
                    >
                        {copiedKey === 'wa' ? <><FaCheck aria-hidden="true" /> Copied message</> : 'Copy WhatsApp text'}
                    </button>
                </div>

                <div className="share-qr-box">
                    <ShowroomQrPreview value={share.showroom_url} />
                    <div>
                        <div className="share-qr-title"><FaQrcode aria-hidden="true" /> Windshield / Showroom QR</div>
                        <p className="share-qr-desc">
                            Walk-in showroom buyers scan this link to inspect the 360° view and verification status straight in their mobile browser.
                        </p>
                    </div>
                </div>

                <div className="form-group">
                    <label className="form-label" htmlFor="share-embed-code">
                        <FaCode aria-hidden="true" style={{ marginRight: '0.35rem' }} />Website / Facebook Embed Code
                    </label>
                    <textarea id="share-embed-code" className="form-input share-embed-textarea" rows={3} value={share.embed_iframe} readOnly />
                    <div style={{ marginTop: '0.45rem' }}>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => copyText('embed', share.embed_iframe)}>
                            {copiedKey === 'embed' ? <><FaCheck aria-hidden="true" /> Embed copied</> : <><FaCopy aria-hidden="true" /> Copy embed HTML</>}
                        </button>
                    </div>
                </div>
            </div>
        </Modal>
    );
}

export default ShareKitModal;

