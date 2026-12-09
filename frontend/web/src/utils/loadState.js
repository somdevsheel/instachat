// A failed detail-page load: the thing is gone or hidden ('missing', show
// "not available") versus a network/server problem ('error', offer retry).
export const failureState = (err) =>
  [400, 403, 404, 410].includes(err?.response?.status) ? 'missing' : 'error';
