import React from 'react';
import { FaThLarge, FaHeart, FaComments, FaUser } from 'react-icons/fa';
import AccountLayout from '../account/AccountLayout';

const LINKS = [
    ['/buyer/dashboard', 'Overview', FaThLarge],
    ['/buyer/saved-cars', 'Saved cars', FaHeart],
    ['/buyer/enquiries', 'Enquiries', FaComments],
    ['/buyer/profile', 'Profile', FaUser],
];

function BuyerLayout(props) {
    return <AccountLayout links={LINKS} roleLabel="Buyer account" {...props} />;
}

export default BuyerLayout;
