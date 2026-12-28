import React, { useEffect, useRef } from 'react';
import { FaTimes } from 'react-icons/fa';

/** Accessible modal: Escape and backdrop close it, focus moves inside, body scroll is locked. */
function Modal({ open = true, title, onClose, children, wide = false, role = 'dialog' }) {
    const ref = useRef(null);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;

    useEffect(() => {
        if (!open) return undefined;
        const prev = document.activeElement;
        const focusable = ref.current?.querySelector('[autofocus], input, select, textarea, button:not(.icon-btn)');
        (focusable || ref.current)?.focus();
        const onKey = (e) => { if (e.key === 'Escape') closeRef.current(); };
        document.addEventListener('keydown', onKey);
        document.body.style.overflow = 'hidden';
        return () => {
            document.removeEventListener('keydown', onKey);
            document.body.style.overflow = '';
            if (prev && prev.focus) prev.focus();
        };
    }, [open]);

    if (!open) return null;

    return (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className={`modal${wide ? ' modal-wide' : ''}`} role={role} aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
                <header className="modal-head">
                    <h3>{title}</h3>
                    <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><FaTimes aria-hidden="true" /></button>
                </header>
                {children}
            </div>
        </div>
    );
}

export default Modal;
