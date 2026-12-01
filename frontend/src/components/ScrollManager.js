import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/** Scrolls to #hash targets after navigation (e.g. "/#deal-score"), otherwise to the top on route change. */
export default function ScrollManager() {
    const { pathname, hash } = useLocation();
    useEffect(() => {
        if (!hash) {
            window.scrollTo(0, 0);
            return undefined;
        }
        // Wait a frame so the target section has rendered.
        const id = requestAnimationFrame(() => {
            const el = document.getElementById(decodeURIComponent(hash.slice(1)));
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        return () => cancelAnimationFrame(id);
    }, [pathname, hash]);
    return null;
}
