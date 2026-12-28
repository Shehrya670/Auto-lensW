import React from 'react';
import api from '../../api';
import { useDealer } from '../../context/DealerContext';
import { useToast } from '../Toast';
import DealerLayout from './DealerLayout';
import DealerProfileForm from './DealerProfileForm';
const formatDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

const STATUS_TEXT = { verified: 'Verified', pending: 'Awaiting verification', rejected: 'Not approved', suspended: 'Suspended' };

function DealerProfile() {
    const { dealer, setDealer } = useDealer();
    const toast = useToast();

    const submit = async (payload) => {
        try {
            const r = await api.put('/dealer/me', payload);
            setDealer(r.data.dealer);
            toast.success('Dealership details saved');
            return null;
        } catch (err) {
            return err.response?.data || { error: 'Your details could not be saved.' };
        }
    };

    return (
        <DealerLayout title="Dealership" subtitle="These details appear on your offers and 3D showroom. Verification is managed by AutoLens.">
            <dl className="status-strip">
                <div><dt>Verification</dt><dd>{STATUS_TEXT[dealer.verification_status] || dealer.verification_status}</dd></div>
                <div><dt>Verified on</dt><dd>{dealer.verified_at ? formatDate(dealer.verified_at) : '—'}</dd></div>
                <div><dt>Public URL name</dt><dd>{dealer.slug}</dd></div>
                {dealer.is_demo && <div><dt>Data</dt><dd>Demo dealership</dd></div>}
            </dl>
            <DealerProfileForm initial={dealer} submitLabel="Save changes" onSubmit={submit} />
        </DealerLayout>
    );
}

export default DealerProfile;
