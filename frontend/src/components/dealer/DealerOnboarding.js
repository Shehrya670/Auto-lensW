import React from 'react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import DealerProfileForm from './DealerProfileForm';

/** First-time setup for dealer accounts. The dealership starts as "pending" until an administrator verifies it. */
function DealerOnboarding({ onDone }) {
    const { user } = useAuth();
    const submit = async (payload) => {
        try {
            const r = await api.post('/dealer/onboarding', payload);
            const me = await api.get('/dealer/me');
            onDone(me.data.dealer || r.data.dealer);
            return null;
        } catch (err) {
            return err.response?.data || { error: 'Your dealership could not be registered. Please try again.' };
        }
    };

    return (
        <div className="onboarding-page">
            <header className="onboarding-head">
                <span className="eyebrow">Dealer onboarding</span>
                <h1 className="page-title">Register your dealership</h1>
                <p className="section-subtitle">
                    DriveDeal verifies every dealership before its offers go live. Until then you can add stock and prepare offers as drafts.
                </p>
                <ol className="onboarding-steps">
                    <li className="done">Account created</li>
                    <li className="current">Dealership details</li>
                    <li>Verification by DriveDeal</li>
                    <li>Publish offers</li>
                </ol>
            </header>
            <DealerProfileForm initial={{ owner_name: user?.name || '', email: user?.email || '' }} submitLabel="Submit for verification" onSubmit={submit} />
        </div>
    );
}

export default DealerOnboarding;
