import React from 'react';
import { FaCar, FaHeart, FaComments, FaUser, FaBell } from 'react-icons/fa';
import AccountLayout from '../account/AccountLayout';

const LINKS = [
    ['/cars', '3D Marketplace', FaCar],
    ['/buyer/saved-cars', 'Saved 3D Cars', FaHeart],
    ['/buyer/alerts', 'Saved Alerts', FaBell],
    ['/buyer/messages', 'Messages & Deals', FaComments],
    ['/buyer/profile', 'Profile & Security', FaUser],
];

function BuyerLayout(props) {
    return <AccountLayout links={LINKS} roleLabel="Buyer account" {...props} />;
}

export default BuyerLayout;
