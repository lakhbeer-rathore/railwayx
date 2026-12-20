import axios from 'axios';

const env = import.meta.env ?? process.env;
export const socketOrigin = env.VITE_SOCKET_ORIGIN || undefined;
const api = axios.create({ baseURL: env.VITE_API_BASE_URL || '/api', timeout: 10000 });

api.interceptors.response.use(response => response.data, error => {
  if (axios.isCancel(error)) return Promise.reject(error);
  if (error.response?.status === 401 && error.config?.headers?.Authorization) {
    globalThis.dispatchEvent?.(new CustomEvent('railwayx:unauthorized', {
      detail: error.config.headers.Authorization,
    }));
  }
  const data = error.response?.data;
  const unavailable = !error.response ||
    (error.response.status >= 500 && !data?.message);
  const failure = new Error(data?.message || (unavailable
    ? 'RailwayX is unreachable. Check the backend connection and try again.'
    : 'The server could not complete this request.'));
  failure.status = error.response?.status;
  failure.code = data?.code;
  return Promise.reject(failure);
});

function config({ token, ...options } = {}) {
  return { ...options, ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}) };
}

export const get = (path, options) => api.get(path, config(options));
export const post = (path, body, options) => api.post(path, body, config(options));
export const patch = (path, options) => api.patch(path, undefined, config(options));

export async function listStations(signal) {
  const stations = [];
  let page = 1;
  while (page !== null) {
    const result = await get('/stations', { params: { page, limit: 100 }, signal });
    stations.push(...result.data);
    page = result.nextPage;
  }
  return stations;
}
