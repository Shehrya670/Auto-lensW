import { render, screen } from '@testing-library/react';
import App from './App';

jest.mock('./api', () => {
  const get = () => Promise.resolve({ data: {} });
  return { __esModule: true, default: { get, post: () => Promise.resolve({ data: {} }) }, BASE_URL: '' };
});

beforeAll(() => { window.scrollTo = jest.fn(); });

test('renders the AutoLens v2.0 landing page for Used & JDM 3D Verified Cars', async () => {
  render(<App />);
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(/Inspect every car in true 3D/i);
  expect(screen.getAllByRole('link', { name: /Browse 3D Cars/i })[0]).toHaveAttribute('href', '/cars');
  expect(screen.getAllByRole('link', { name: /Verify JDM Chassis/i })[0]).toHaveAttribute('href', '/verify-chassis');
  expect(screen.getAllByRole('link', { name: /Value My Car/i })[0]).toHaveAttribute('href', '/valuation');
  expect(screen.getByText(/© \d{4} AutoLens v2\.0/)).toBeInTheDocument();
});
