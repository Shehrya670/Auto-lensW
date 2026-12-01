import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import api from '../api';
import { useAuth } from './AuthContext';

export const BUYER_ROLES = ['buyer', 'seller'];
export const isBuyer = (user) => !!user && BUYER_ROLES.includes(user.user_type);

const SavedCarsContext = createContext({ ids: new Set(), ready: false, toggle: async () => 'unavailable', canSave: false });
export const useSavedCars = () => useContext(SavedCarsContext);

/** One shared copy of the buyer's saved variant ids, so every heart button stays in sync. */
export function SavedCarsProvider({ children }) {
    const { user } = useAuth();
    const [ids, setIds] = useState(new Set());
    const [ready, setReady] = useState(false);
    const canSave = isBuyer(user);

    useEffect(() => {
        setIds(new Set());
        setReady(false);
        if (!canSave) return undefined;
        let alive = true;
        api.get('/saved-cars/ids')
            .then((r) => { if (alive) { setIds(new Set(r.data.ids || [])); setReady(true); } })
            .catch(() => { if (alive) setReady(true); });
        return () => { alive = false; };
    }, [canSave, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    /** Returns 'saved' | 'removed' | 'login' | 'not_buyer'; throws on API failure (state is rolled back). */
    const toggle = useCallback(async (variantId) => {
        if (!user) return 'login';
        if (!canSave) return 'not_buyer';
        const wasSaved = ids.has(variantId);
        setIds((prev) => { const next = new Set(prev); if (wasSaved) next.delete(variantId); else next.add(variantId); return next; });
        try {
            if (wasSaved) await api.delete(`/saved-cars/${variantId}`);
            else await api.post(`/saved-cars/${variantId}`);
            return wasSaved ? 'removed' : 'saved';
        } catch (err) {
            setIds((prev) => { const next = new Set(prev); if (wasSaved) next.add(variantId); else next.delete(variantId); return next; });
            throw err;
        }
    }, [ids, user, canSave]);

    const value = useMemo(() => ({ ids, ready, toggle, canSave }), [ids, ready, toggle, canSave]);
    return <SavedCarsContext.Provider value={value}>{children}</SavedCarsContext.Provider>;
}
