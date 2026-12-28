import axios from 'axios';

const isProduction = process.env.NODE_ENV === 'production';
const configuredApiUrl = process.env.REACT_APP_API_URL?.trim();
const defaultDevApiUrl = 'http://localhost:5000/api';
const apiUrl = configuredApiUrl || (isProduction ? '/api' : defaultDevApiUrl);

const api = axios.create({
    baseURL: apiUrl,
    withCredentials: true,
    timeout: 15000,
});

const BASE_URL = configuredApiUrl
    ? configuredApiUrl.replace(/\/api$/, '')
    : (isProduction ? window.location.origin : 'http://localhost:5000');

if (isProduction && !configuredApiUrl) {
    // This supports same-origin proxy deployments and avoids localhost fallback in production.
    // For split frontend/backend domains, set REACT_APP_API_URL in hosting provider settings.
    // eslint-disable-next-line no-console
    console.warn('REACT_APP_API_URL is not set; frontend will call same-origin /api');
}

const AUTH_PAGES = ['/login', '/admin/login', '/signup', '/forgot-password', '/reset-password'];
const AUTH_API_PREFIXES = ['/auth/login', '/auth/admin/login', '/auth/signup', '/auth/forgot-password', '/auth/reset-password', '/auth/me'];

// Helper: only use localStorage token if rememberMe was checked
const getToken = () => {
    const sessionTok = sessionStorage.getItem('token');
    if (sessionTok) return sessionTok;
    if (localStorage.getItem('rememberMe') === 'true') return localStorage.getItem('token');
    return null;
};
const clearToken = () => {
    sessionStorage.removeItem('token');
    localStorage.removeItem('token');
    localStorage.removeItem('rememberMe');
};

// Attach JWT token on every request
api.interceptors.request.use((config) => {
    const token = getToken();
    if (token) {
        config.headers = config.headers || {};
        config.headers['x-auth-token'] = token;
    }
    return config;
});

// On 401 from protected app endpoints, clear stored token and send user to /login.
// Never redirect during explicit auth calls or while already on an auth page.
api.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response?.status === 401) {
            const reqUrl = String(error.config?.url || '');
            const isAuthRequest = AUTH_API_PREFIXES.some((p) => reqUrl.includes(p));
            const currentPath = window.location.pathname || '';
            const isOnAuthPage = AUTH_PAGES.some((p) => currentPath === p || currentPath.startsWith(`${p}/`));

            if (!isAuthRequest) {
                clearToken();
                if (!isOnAuthPage) {
                    const next = encodeURIComponent(currentPath + (window.location.search || ''));
                    const loginBase = currentPath.startsWith('/admin') ? '/admin/login' : '/login';
                    window.location.href = `${loginBase}?redirect=${next}`;
                }
            }
        }
        return Promise.reject(error);
    }
);

export const setAuthToken = (token) => {
    if (token) api.defaults.headers.common['x-auth-token'] = token;
    else delete api.defaults.headers.common['x-auth-token'];
};

export { BASE_URL };
export default api;
