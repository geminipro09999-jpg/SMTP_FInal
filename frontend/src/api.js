// Central API base URL — reads from env at build time, falls back to localhost for local dev
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export default API_BASE;
