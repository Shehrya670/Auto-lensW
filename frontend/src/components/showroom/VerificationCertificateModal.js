import React, { useEffect, useState } from 'react';
import { FaCheckCircle, FaDownload, FaExclamationTriangle, FaQrcode, FaShieldAlt } from 'react-icons/fa';
import api from '../../api';
import Modal from '../ui/Modal';

const MTMIS_LABELS = {
    mtmis_confirmed: 'MTMIS Confirmed',
    ocr_only: 'OCR Parsed (MTMIS Check Pending CAPTCHA)',
    pending_check: 'Registration Date Needed for MTMIS',
    mismatch: 'Chassis / Document Mismatch Flagged',
};

/**
 * Tamper-Proof Verification Certificate Modal (Module E: FR-DOC-05, FR-DOC-07, FR-DOC-08)
 * Fetches PII-redacted certificate details, displays translated Japanese auction marks
 * (English & Urdu), honest provincial MTMIS status, and offers Printable PDF / QR download.
 */
function VerificationCertificateModal({ open, onClose, slug, fallbackVehicle, verifyLabel }) {
    const [cert, setCert] = useState(null);
    const [loading, setLoading] = useState(false);
    const [pdfBusy, setPdfBusy] = useState(false);
    const [pdfError, setPdfError] = useState('');

    useEffect(() => {
        if (!open || !slug) return undefined;
        let alive = true;
        setLoading(true);
        Promise.resolve(api.get(`/showroom/${slug}/certificate`))
            .then((res) => {
                if (alive && res?.data?.certificate) setCert(res.data.certificate);
            })
            .catch(() => {})
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, [open, slug]);

    if (!open) return null;

    const handleDownloadPdf = async () => {
        setPdfBusy(true);
        setPdfError('');
        try {
            const res = await api.get(`/showroom/${slug}/certificate.pdf`, { responseType: 'blob' });
            const blobUrl = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = `AutoLens-Certificate-${cert?.certificate_code || slug}.pdf`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
        } catch (err) {
            setPdfError(err.response?.data?.error || 'Could not download certificate PDF.');
        } finally {
            setPdfBusy(false);
        }
    };

    const summaryEntries = Object.entries(cert?.checks_breakdown || fallbackVehicle?.verification_summary || {});
    const flags = cert?.flags || [];
    const jdm = cert?.jdm || null;
    const excise = cert?.excise || null;

    return (
        <Modal open={open} onClose={onClose} title="AutoLens Verification Certificate">
            <div className="verify-summary-body">
                <div className="cert-header-strip">
                    <div>
                        <span className="eyebrow"><FaShieldAlt aria-hidden="true" /> Tamper-Proof Digital Record</span>
                        <p>Status: <strong>{verifyLabel}</strong></p>
                        {cert?.certificate_code && (
                            <p className="cert-code">Certificate ID: <code>{cert.certificate_code}</code></p>
                        )}
                    </div>
                    <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleDownloadPdf}
                        disabled={pdfBusy}
                    >
                        <FaDownload aria-hidden="true" /> {pdfBusy ? 'Downloading…' : 'Printable PDF / QR'}
                    </button>
                </div>
                {pdfError && <div className="alert alert-error" role="alert">{pdfError}</div>}

                {loading && <p className="capture-hint">Loading full verification breakdown…</p>}

                {flags.length > 0 && (
                    <div className="alert alert-error" role="alert">
                        <FaExclamationTriangle aria-hidden="true" />
                        <div>
                            <strong>Verification Alerts ({flags.length}):</strong>
                            <ul>
                                {flags.map((f, i) => (
                                    <li key={`${f.code}-${i}`}>{f.message_en || f.message}</li>
                                ))}
                            </ul>
                        </div>
                    </div>
                )}

                {jdm && (
                    <div className="cert-section-box">
                        <h4>JDM Auction Verification ({jdm.auction_house})</h4>
                        <p>
                            Chassis: <code>{jdm.chassis_number}</code> · Grade <strong>{jdm.overall_grade}</strong>
                            {jdm.interior_grade ? ` (Interior ${jdm.interior_grade})` : ''} · Auction Mileage: <strong>{Number(jdm.auction_mileage_km || 0).toLocaleString('en-US')} km</strong>
                        </p>
                        {jdm.remarks_en && <p className="cert-remark">{jdm.remarks_en}</p>}
                        {jdm.remarks_ur && <p className="cert-remark rtl" dir="rtl">{jdm.remarks_ur}</p>}
                        {Array.isArray(jdm.decoded_symbols) && jdm.decoded_symbols.length > 0 && (
                            <ul className="jdm-symbol-list">
                                {jdm.decoded_symbols.map((s, idx) => (
                                    <li key={`${s.code}-${idx}`}>
                                        <span className={`severity-pill severity-${s.severity || 'minor'}`}>{s.code}</span>
                                        <span>
                                            {s.panel ? <strong>{s.panel.replace(/_/g, ' ')}: </strong> : null}
                                            {s.en} — <span dir="rtl">{s.ur}</span>
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}

                {excise && (
                    <div className="cert-section-box">
                        <h4>Pakistani Excise & Registration ({excise.province.toUpperCase()})</h4>
                        <p>
                            Reg #: <strong>{excise.registration_number}</strong> · Token Tax: <strong>{excise.token_tax_status}</strong>
                        </p>
                        <p className="cert-mtmis-pill">
                            <strong>Status:</strong> {MTMIS_LABELS[excise.mtmis_status] || excise.mtmis_status}
                        </p>
                        {excise.mtmis_notes && <p className="capture-hint">{excise.mtmis_notes}</p>}
                    </div>
                )}

                {summaryEntries.length > 0 ? (
                    <ul className="verify-check-list">
                        {summaryEntries.map(([k, v]) => (
                            <li key={k}>
                                <FaCheckCircle aria-hidden="true" />
                                <span><strong>{k.replace(/_/g, ' ')}:</strong> {String(v).replace(/_/g, ' ')}</span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p>No verification checks have been recorded for this vehicle yet.</p>
                )}

                <p className="condition-disclaimer">
                    <FaQrcode aria-hidden="true" /> Privacy Shield Active: Owner CNIC numbers and residential addresses are strictly redacted from public certificates.
                </p>
            </div>
        </Modal>
    );
}

export default VerificationCertificateModal;
