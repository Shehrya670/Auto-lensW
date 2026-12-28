import React, { useState } from 'react';
import { FaCopy, FaCheck, FaDownload, FaWhatsapp, FaCode, FaQrcode } from 'react-icons/fa';
import api from '../../api';
import Modal from '../ui/Modal';

function ShareKitModal({ open, onClose, share, vehicleTitle, vehicleSlug }) {
    const [copiedKey, setCopiedKey] = useState('');
    const [pdfBusy, setPdfBusy] = useState(false);
    const [pdfError, setPdfError] = useState('');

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

    const downloadWindshieldQrPdf = async () => {
        const target = share.windshield_qr_pdf_url || (vehicleSlug ? `/showroom/${vehicleSlug}/windshield-qr.pdf` : '');
        if (!target) return;
        setPdfBusy(true);
        setPdfError('');
        try {
            const res = await api.get(target, { responseType: 'blob' });
            const blobUrl = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = `AutoLens-Windshield-QR-${vehicleSlug || 'showroom'}.pdf`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
        } catch (err) {
            setPdfError(err.response?.data?.error || 'Could not download windshield QR PDF.');
        } finally {
            setPdfBusy(false);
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
                    {share.qr_data_url ? (
                        <img
                            src={share.qr_data_url}
                            alt={`Scannable QR code for ${vehicleTitle}`}
                            width="110"
                            height="110"
                            style={{ borderRadius: '8px', border: '1px solid #183D35', flexShrink: 0 }}
                        />
                    ) : (
                        <div style={{ width: 100, height: 100, display: 'grid', placeItems: 'center', borderRadius: 8, background: '#F7F8F4', border: '1px solid #183D35', flexShrink: 0 }}>
                            <FaQrcode size={42} color="#183D35" aria-hidden="true" />
                        </div>
                    )}
                    <div>
                        <div className="share-qr-title"><FaQrcode aria-hidden="true" /> Scannable Windshield / Showroom QR</div>
                        <p className="share-qr-desc">
                            Walk-in showroom buyers scan this ISO-compliant QR code to open the 360° showroom straight in their mobile camera.
                        </p>
                        <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            style={{ marginTop: '0.45rem' }}
                            onClick={downloadWindshieldQrPdf}
                            disabled={pdfBusy}
                        >
                            <FaDownload aria-hidden="true" /> {pdfBusy ? 'Generating PDF…' : 'Print Windshield QR PDF'}
                        </button>
                        {pdfError && <p className="error-text" role="alert" style={{ marginTop: '0.35rem' }}>{pdfError}</p>}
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
