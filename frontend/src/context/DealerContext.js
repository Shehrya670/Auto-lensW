import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import api from '../api';
import DealerOnboarding from '../components/dealer/DealerOnboarding';

const DealerContext = createContext(null);
export const useDealer = () => useContext(DealerContext);

/**
 * Loads the signed-in dealer's dealership once for all /dealer pages.
 * With no dealership yet, it shows onboarding instead of the requested page.
 */
export function DealerGate({ children }) {
    const [dealer, setDealer] = useState(undefined); // undefined = loading, null = onboarding needed
    const [error, setError] = useState(false);

    const refresh = useCallback(async () => {
        try {
            const r = await api.get('/dealer/me');
            setDealer(r.data.dealer);
            setError(false);
        } catch {
            setError(true);
        }
    }, []);

    useEffect(() => { refresh(); }, [refresh]);

    if (error) {
        return (
            <div className="detail-page">
                <div className="empty-state" role="alert">
                    <h3>The dealer portal couldn’t be loaded</h3>
                    <p>Please check your connection and try again.</p>
                    <button type="button" className="btn btn-primary" onClick={refresh}>Retry</button>
                </div>
            </div>
        );
    }
    if (dealer === undefined) return <div className="loading-center" style={{ minHeight: '60vh' }}><div className="spinner" role="status" aria-label="Loading" /></div>;
    if (dealer === null) return <DealerOnboarding onDone={setDealer} />;
    return <DealerContext.Provider value={{ dealer, setDealer, refresh }}>{children}</DealerContext.Provider>;
}
