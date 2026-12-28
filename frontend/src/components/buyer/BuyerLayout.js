import React from 'react';
import { FaCar, FaHeart, FaComments, FaUser, FaBell } from 'react-icons/fa';
import AccountLayout from '../account/AccountLayout';

const LINKS = [
    ['/cars', 'Marketplace', FaCar],
    ['/buyer/saved-cars', 'Saved cars', FaHeart],
    ['/buyer/alerts', 'Saved alerts', FaBell],
    ['/buyer/enquiries', 'Enquiries', FaComments],
    ['/buyer/profile', 'Profile', FaUser],
];

function BuyerLayout(props) {
    return <AccountLayout links={LINKS} roleLabel="Buyer account" {...props} />;
}

export default BuyerLayout;
