import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import Navbar from '../Navbar';
import { MemoryRouter } from 'react-router-dom';

let mockUser = null;
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, loading: false, logout: () => {} }),
}));

afterEach(() => { mockUser = null; });

test('shows the AutoLens v2.0 brand, main links and auth buttons when logged out', () => {
  render(<MemoryRouter><Navbar /></MemoryRouter>);

  const nav = screen.getByRole('navigation', { name: 'Main' });
  expect(within(nav).getByLabelText('AutoLens home')).toHaveTextContent('AutoLens');
  expect(nav.querySelector(".nav-menu a.nav-link[href='/cars']")).toHaveTextContent('Browse 3D Cars');
  expect(nav.querySelector(".nav-menu a.nav-link[href='/verify-chassis']")).toHaveTextContent('Verify Chassis');
  expect(nav.querySelector(".nav-menu a.nav-link[href='/valuation']")).toHaveTextContent('Car Valuation');
  expect(nav.querySelector(".nav-menu a[href='/#dealers']")).toBeInTheDocument();
  expect(nav.querySelector('.nav-auth')).toHaveTextContent(/Login/);
  expect(nav.querySelector('.nav-auth')).toHaveTextContent(/Sign Up/);
});

test('shows the user menu with Messages & Deals and logout when signed in', () => {
  mockUser = { name: 'Alice Khan', user_type: 'buyer' };
  const { container } = render(<MemoryRouter><Navbar /></MemoryRouter>);

  const dropdown = container.querySelector('.user-dropdown');
  expect(dropdown.className).not.toContain('show');
  fireEvent.click(within(container.querySelector('.nav-auth')).getByText('Alice'));
  expect(dropdown.className).toContain('show');
  expect(within(dropdown).getByText(/Messages & Deals/i)).toBeInTheDocument();
  expect(within(dropdown).getByText(/Logout/)).toBeInTheDocument();
});

test('mobile menu toggles when the hamburger is clicked', () => {
  const { container } = render(<MemoryRouter><Navbar /></MemoryRouter>);
  const mobileMenu = container.querySelector('.mobile-menu');
  expect(mobileMenu.className).not.toContain('open');
  fireEvent.click(screen.getByLabelText('Toggle menu'));
  expect(mobileMenu.className).toContain('open');
});
