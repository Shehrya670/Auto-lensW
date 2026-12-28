import React from 'react';
import { FaThLarge, FaWarehouse, FaTags, FaInbox, FaChartBar, FaStore, FaUsers } from 'react-icons/fa';
import AccountLayout from '../account/AccountLayout';
import { useDealer } from '../../context/DealerContext';

const LINKS = [
    ['/dealer/dashboard', 'Overview', FaThLarge],
    ['/dealer/inventory', 'Inventory', FaWarehouse],
    ['/dealer/offers', 'Offers', FaTags],
    ['/dealer/leads', 'Leads', FaInbox],
    ['/dealer/analytics', 'Analytics', FaChartBar],
    ['/dealer/team', 'Team & Branding', FaUsers],
    ['/dealer/profile', 'Dealership', FaStore],
];

const BANNERS = {
    pending: ['Awaiting verification', 'AutoLens is reviewing your dealership. You can add inventory and prepare offers as drafts; publishing unlocks once you are verified.'],
    rejected: ['Verification declined', 'Your dealership was not approved. Review the note below, update your details and contact AutoLens support.'],
    suspended: ['Dealership suspended', 'Your offers are hidden from buyers and your account is read-only. Contact AutoLens support.'],
};

export function VerificationBanner({ dealer }) {
    const b = BANNERS[dealer.verification_status];
    if (!b) return null;
    return (
        <div className={`notice notice-${dealer.verification_status}`} role="status">
            <strong>{b[0]}.</strong> {b[1]}
            {dealer.verification_notes && dealer.verification_status !== 'pending' && <p className="notice-note">Note from AutoLens: {dealer.verification_notes}</p>}
        </div>
    );
}

function DealerLayout(props) {
    const { dealer } = useDealer();
    const label = dealer.is_demo ? 'Demo dealership' : dealer.verification_status === 'verified' ? 'Verified dealer' : 'Dealer account';
    return (
        <AccountLayout links={LINKS} roleLabel={label} displayName={dealer.business_name}
            banner={<VerificationBanner dealer={dealer} />} {...props} />
    );
}

export default DealerLayout;
