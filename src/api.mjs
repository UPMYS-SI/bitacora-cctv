export function createApi(fetcher = (...args) => fetch(...args)) {
  async function request(path, method = 'GET', body) {
    const response = await fetcher(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.error || `Error del servidor (${response.status}). Intenta de nuevo.`);
      error.status = response.status;
      throw error;
    }
    if (data === null) throw new Error('Respuesta no válida del servidor.');
    return data;
  }
  return {
    me: () => request('/auth/me'),
    inventory: () => request('/inventory'),
    saveInventory: tree => request('/inventory', 'PUT', tree),
    reviews: () => request('/reviews'),
    review: id => request(`/reviews/${encodeURIComponent(id)}`),
    saveReview: payload => request('/reviews', 'POST', payload),
  };
}
export const api = createApi();
