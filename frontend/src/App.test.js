import { render, screen } from '@testing-library/react';
import App from './App';

jest.mock('./api', () => {
  const get = (url) => {
    if (url === '/catalog/stats') return Promise.resolve({ data: { stats: { brands: 7, variants: 20, verified_dealers: 5, demo_dealers: 5, live_offers: 59, cities: 2 } } });
    if (url === '/catalog/cars') return Promise.resolve({ data: { cars: [] } });
    if (url === '/v1/deal-score/config') return Promise.resolve({ data: { weights: { cost: 35, availability: 25, delivery: 20, reliability: 10, flexibility: 10 }, scoring_version: 'v1.0.0' } });
    return Promise.resolve({ data: {} });
  };
  return { __esModule: true, default: { get, post: () => Promise.resolve({ data: {} }) }, BASE_URL: '' };
});

beforeAll(() => { window.scrollTo = jest.fn(); });

test('renders the DriveDeal landing page with live stats and the demo-data notice', async () => {
  render(<App />);
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(/Find your best new.car deal/i);
  expect(await screen.findByText('live dealer offers')).toBeInTheDocument();
  expect(screen.getByText(/demo data for this MVP/i)).toBeInTheDocument();
  expect(await screen.findByText('No cars listed yet')).toBeInTheDocument();
  expect(screen.getByText(/© \d{4} DriveDeal/)).toBeInTheDocument();
});
